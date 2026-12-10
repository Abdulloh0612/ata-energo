package services

// Чат клиента с поддержкой (сайт мониторинга /monitoring ↔ раздел «Чаты» CRM).
//
// Сообщения хранятся в chat_messages и сразу уходят открытым страницам через WebSocket
// (тот же канал, что и телеметрия), поэтому опрашивать сервер по таймеру не нужно.
// Сообщение клиента также встаёт в общую очередь уведомлений Telegram (категория chat) —
// сотрудникам с доступом к клиентам, которые привязали Telegram в профиле. Ответ сотрудника
// через «Ответить» (Reply) на это уведомление попадает клиенту (см. Telegram.handleChatReply).

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"ata-energo/pkg/hub"
	"ata-energo/types"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const ChatMaxLength = 4000

type ChatMessage struct {
	ID         int64      `json:"id"`
	ClientID   int64      `json:"client_id"`
	FromClient bool       `json:"from_client"`
	AuthorName string     `json:"author_name"`
	Body       string     `json:"body"`
	Via        string     `json:"via"`
	CreatedAt  time.Time  `json:"created_at"`
	ReadAt     *time.Time `json:"read_at"`
}

type ChatConversation struct {
	ClientID    int64        `json:"client_id"`
	ClientName  string       `json:"client_name"`
	ClientPhone string       `json:"client_phone"`
	Unread      int          `json:"unread"`
	Last        *ChatMessage `json:"last"`
}

type ChatService struct {
	pool *pgxpool.Pool
	hub  *hub.Hub
}

func NewChatService(pool *pgxpool.Pool, h *hub.Hub) *ChatService {
	return &ChatService{pool: pool, hub: h}
}

const chatColumns = `id,client_id,from_client,author_name,body,via,created_at,read_at`

func scanChat(row pgx.Row, m *ChatMessage) error {
	return row.Scan(&m.ID, &m.ClientID, &m.FromClient, &m.AuthorName, &m.Body, &m.Via, &m.CreatedAt, &m.ReadAt)
}

// History — сообщения клиента: последние limit штук до before (0 — с конца) или новые после after.
func (s *ChatService) History(ctx context.Context, clientID, before, after int64, limit int) ([]ChatMessage, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.pool.Query(ctx, `SELECT * FROM (SELECT `+chatColumns+` FROM chat_messages
		WHERE client_id=$1 AND ($2::bigint=0 OR id<$2) AND id>$3 ORDER BY id DESC LIMIT $4) m ORDER BY id`, clientID, before, after, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ChatMessage{}
	for rows.Next() {
		var m ChatMessage
		if err := scanChat(rows, &m); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func chatAuthor(u *types.User) string {
	name := strings.TrimSpace(u.FirstName + " " + u.LastName)
	if name == "" {
		name = u.Username
	}
	return name
}

func chatBody(body string) (string, error) {
	body = strings.TrimSpace(strings.ToValidUTF8(body, ""))
	if body == "" {
		return "", Detail(400, "Напишите сообщение")
	}
	if utf8.RuneCountInString(body) > ChatMaxLength {
		return "", Detail(400, fmt.Sprintf("Сообщение длиннее %d символов", ChatMaxLength))
	}
	return body, nil
}

func chatShort(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n]) + "…"
}

// Post сохраняет сообщение клиента (fromClient) или сотрудника и рассылает его.
func (s *ChatService) Post(ctx context.Context, clientID int64, author *types.User, fromClient bool, body string) (*ChatMessage, error) {
	return s.post(ctx, clientID, &author.ID, chatAuthor(author), fromClient, body, "web")
}

func (s *ChatService) post(ctx context.Context, clientID int64, authorID *int64, name string, fromClient bool, body, via string) (*ChatMessage, error) {
	body, err := chatBody(body)
	if err != nil {
		return nil, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var client string
	if err := tx.QueryRow(ctx, `SELECT name FROM clients WHERE id=$1`, clientID).Scan(&client); err != nil {
		if err == pgx.ErrNoRows {
			return nil, Detail(404, "Клиент не найден")
		}
		return nil, err
	}
	// новое сообщение означает, что отправитель прочитал всё, что ему написали раньше
	if _, err := tx.Exec(ctx, `UPDATE chat_messages SET read_at=now() WHERE client_id=$1 AND from_client<>$2 AND read_at IS NULL`, clientID, fromClient); err != nil {
		return nil, err
	}
	var m ChatMessage
	if err := scanChat(tx.QueryRow(ctx, `INSERT INTO chat_messages(client_id,author_id,from_client,author_name,body,via)
		VALUES($1,$2,$3,$4,$5,$6) RETURNING `+chatColumns, clientID, authorID, fromClient, name, body, via), &m); err != nil {
		return nil, err
	}
	if fromClient {
		// Уведомление сотрудникам: те, кто видит клиентов, привязал Telegram и не выключил «Чаты».
		title := fmt.Sprintf("💬 %s:\n%s\n\nЧтобы ответить клиенту, нажмите «Ответить» на этом сообщении.", client, chatShort(body, 3000))
		if _, err := tx.Exec(ctx, `INSERT INTO telegram_deliveries (user_id,chat_id,category,title,path,priority,chat_client_id)
			SELECT u.id,u.telegram_id,'chat',$2,'/chats?client='||$1::text,5,$1
			FROM users u LEFT JOIN crm_roles r ON r.code=u.role
			WHERE u.is_active AND u.telegram_id IS NOT NULL AND u.notifications_enabled
			  AND u.notification_preferences->'chat'='true'::jsonb
			  AND (u.role IN ('admin','it_head','dispatcher','manager')
			    OR (u.role LIKE 'crm\_%' AND coalesce((r.data_grants->'clients'->>'view')::boolean,false)))`, clientID, title); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	s.hub.Broadcast(clientID, map[string]any{"type": "chat", "message": m})
	return &m, nil
}

// ReplyFromTelegram — ответ сотрудника из Telegram на уведомление о сообщении клиента.
func (s *ChatService) ReplyFromTelegram(ctx context.Context, userID, clientID int64, body string) error {
	var name string
	err := s.pool.QueryRow(ctx, `SELECT coalesce(nullif(trim(concat_ws(' ',first_name,last_name)),''),username)
		FROM users WHERE id=$1 AND is_active`, userID).Scan(&name)
	if err != nil {
		return err
	}
	_, err = s.post(ctx, clientID, &userID, name, false, body, "telegram")
	return err
}

// MarkRead — сторона прочитала сообщения другой стороны.
func (s *ChatService) MarkRead(ctx context.Context, clientID int64, byClient bool) error {
	tag, err := s.pool.Exec(ctx, `UPDATE chat_messages SET read_at=now() WHERE client_id=$1 AND from_client<>$2 AND read_at IS NULL`, clientID, byClient)
	if err == nil && tag.RowsAffected() > 0 {
		s.hub.Broadcast(clientID, map[string]any{"type": "chat_read", "client_id": clientID, "by_client": byClient})
	}
	return err
}

// Unread — сколько сообщений поддержки клиент ещё не прочитал.
func (s *ChatService) Unread(ctx context.Context, clientID int64) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx, `SELECT count(*) FROM chat_messages WHERE client_id=$1 AND NOT from_client AND read_at IS NULL`, clientID).Scan(&n)
	return n, err
}

// Conversations — переписки для сотрудников: сначала с непрочитанными, затем по свежести.
func (s *ChatService) Conversations(ctx context.Context) ([]ChatConversation, error) {
	rows, err := s.pool.Query(ctx, `SELECT c.id,c.name,coalesce(c.phone,''),
			(SELECT count(*) FROM chat_messages u WHERE u.client_id=c.id AND u.from_client AND u.read_at IS NULL) unread,
			l.id,l.client_id,l.from_client,l.author_name,l.body,l.via,l.created_at,l.read_at
		FROM clients c
		JOIN LATERAL (SELECT `+chatColumns+` FROM chat_messages m WHERE m.client_id=c.id ORDER BY id DESC LIMIT 1) l ON true
		ORDER BY unread DESC, l.id DESC LIMIT 500`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ChatConversation{}
	for rows.Next() {
		var c ChatConversation
		var m ChatMessage
		if err := rows.Scan(&c.ClientID, &c.ClientName, &c.ClientPhone, &c.Unread,
			&m.ID, &m.ClientID, &m.FromClient, &m.AuthorName, &m.Body, &m.Via, &m.CreatedAt, &m.ReadAt); err != nil {
			return nil, err
		}
		c.Last = &m
		out = append(out, c)
	}
	return out, rows.Err()
}

// UnreadTotal — для значка в меню CRM: сколько клиентов ждут ответа.
func (s *ChatService) UnreadTotal(ctx context.Context) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx, `SELECT count(DISTINCT client_id) FROM chat_messages WHERE from_client AND read_at IS NULL`).Scan(&n)
	return n, err
}
