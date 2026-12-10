package chatagent

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"ata-energo/docs"
	"ata-energo/middleware"
	"ata-energo/services"
	"ata-energo/types"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
)

type agent struct {
	auth  *services.AuthService
	pool  *pgxpool.Pool
	cache *redis.Client
}
type session struct {
	token, key string
	id         int64
}

func identity(c *fiber.Ctx) session {
	token := strings.Clone(strings.TrimSpace(c.Get("Authorization")[7:]))
	return session{token, fmt.Sprintf("ai:session:%x", sha256.Sum256([]byte(token))), middleware.GetUser(c).ID}
}
func setting(name string, fallback int) int {
	n, e := strconv.Atoi(os.Getenv(name))
	if e != nil || n <= 0 {
		return fallback
	}
	return n
}
func Register(r fiber.Router, auth *services.AuthService, p *pgxpool.Pool, cache *redis.Client) {
	a := agent{auth, p, cache}
	limit := func(c *fiber.Ctx) error {
		if cache == nil {
			return fiber.ErrServiceUnavailable
		}
		id := middleware.GetUser(c).ID
		ok, e := a.reserve(c.UserContext(), fmt.Sprintf("ai:rate:%d:%d", id, time.Now().Unix()/60), 1, setting("AGENT_RPM", 12), 120)
		if e != nil {
			return fiber.ErrServiceUnavailable
		}
		if !ok {
			return fiber.ErrTooManyRequests
		}
		return c.Next()
	}
	r.Post("/chat", limit, a.chat)
	r.Post("/transcribe", limit, a.transcribe)
	r.Post("/confirm", limit, a.confirm)
	r.Post("/admin", limit, a.admin)
	r.Post("/exit", a.exit)
}

// @Summary Подтвердить пароль супер-админа
// @Tags AI
// @Security BearerAuth
// @Success 200
// @Router /agent/admin [post]
func (a agent) admin(c *fiber.Ctx) error {
	s := identity(c)
	var in struct{ Password string }
	var hash string
	err := a.pool.QueryRow(c.UserContext(), "SELECT password_hash FROM agent_roles WHERE user_id=$1 AND role='super_admin'", s.id).Scan(&hash)
	if err != nil || c.BodyParser(&in) != nil {
		return fiber.ErrForbidden
	}
	if in.Password == "" {
		return c.JSON(fiber.Map{"requires_password": true})
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) != nil {
		return fiber.ErrForbidden
	}
	ttl := time.Duration(setting("AGENT_ADMIN_MINUTES", 15)) * time.Minute
	if err := a.cache.Set(c.UserContext(), s.key, rand.Text(), ttl).Err(); err != nil {
		return fiber.ErrServiceUnavailable
	}
	return c.JSON(fiber.Map{"expires": time.Now().Add(ttl).UnixMilli()})
}

// @Summary Завершить временный допуск
// @Tags AI
// @Security BearerAuth
// @Success 204
// @Router /agent/exit [post]
func (a agent) exit(c *fiber.Ctx) error {
	if a.cache == nil || a.cache.Del(c.UserContext(), identity(c).key).Err() != nil {
		return fiber.ErrServiceUnavailable
	}
	return c.SendStatus(204)
}
func (a agent) reserve(ctx context.Context, key string, n, max, ttl int) (bool, error) {
	v, e := a.cache.Eval(ctx, `local v=tonumber(redis.call('GET',KEYS[1]) or 0); if v+tonumber(ARGV[1])>tonumber(ARGV[2]) then return 0 end; redis.call('INCRBY',KEYS[1],ARGV[1]); redis.call('EXPIRE',KEYS[1],ARGV[3]); return 1`, []string{key}, n, max, ttl).Int()
	return v == 1, e
}
func (a agent) hasRole(ctx context.Context, id int64) bool {
	var ok bool
	return a.pool.QueryRow(ctx, "SELECT EXISTS(SELECT FROM agent_roles WHERE user_id=$1 AND role='super_admin')", id).Scan(&ok) == nil && ok
}
func (a agent) elevation(ctx context.Context, s session) string {
	v, e := a.cache.Get(ctx, s.key).Result()
	if e != nil || !a.hasRole(ctx, s.id) {
		return ""
	}
	return v
}

type tool struct {
	Name, Description, Role, Field string
	Confirm                        bool
}

var registry = []tool{
	{"reply", "Respond without retrieving any data", "user", "", false},
	{"list_modems", "List accessible modem IDs, status and device counts", "user", "", false},
	{"read_all_alerts", "Mark all CRM alerts as read after UI confirmation", "user", "", true},
	{"project_guide", "Project structure and data model", "user", "", false},
	{"list_alerts", "Recent accessible alarms", "user", "", false},
	{"read_alert", "Mark one alert as read", "user", "id", true},
	{"database_status", "Run SELECT current_database() with diagnostic database login", "super_admin", "", false},
	{"execute_sql", "Execute one configured maintenance statement after showing its exact SQL for confirmation", "super_admin", "statement", true},
	{"read_file", "Read an approved project document", "super_admin", "filename", false},
	{"write_file", "Replace an approved project document after backup", "super_admin", "filename note", true},
	{"disk_usage", "Execute df -h on the application directory", "super_admin", "", false},
	{"server_time", "Execute date -u", "super_admin", "", false},
	{"read_note", "Read the project operator note", "super_admin", "", false},
	{"write_note", "Replace the project operator note after backup", "super_admin", "note", true},
}

// Statements are configured by the operator and matched byte for byte at execution.
func statements() []string {
	var list []string
	if json.Unmarshal([]byte(os.Getenv("AGENT_SQL_STATEMENTS")), &list) != nil {
		return nil
	}
	clean := list[:0]
	for _, sql := range list {
		if strings.TrimSpace(sql) != "" && masked(sql) == sql {
			clean = append(clean, sql)
		}
	}
	return clean
}
func approvedSQL(value string) bool {
	for _, sql := range statements() {
		if sql != "" && value == sql {
			return true
		}
	}
	return false
}

var documentName = regexp.MustCompile(`^[[:alnum:]][[:alnum:]_.-]{0,80}\.(md|txt)$`)

func documents() []string {
	var names []string
	for _, name := range strings.Split(os.Getenv("AGENT_DOCUMENTS"), ",") {
		name = strings.TrimSpace(name)
		if documentName.MatchString(name) {
			names = append(names, name)
		}
	}
	return names
}

type call struct {
	Name  string
	Args  json.RawMessage
	Epoch string
}

func validate(name string, raw json.RawMessage, admin bool) (tool, map[string]any, error) {
	for _, t := range registry {
		if name != t.Name {
			continue
		}
		if t.Role == "super_admin" && !admin {
			return t, nil, fiber.ErrForbidden
		}
		var args map[string]any
		if json.Unmarshal(raw, &args) != nil || args == nil {
			return t, nil, fiber.ErrBadRequest
		}
		fields := strings.Fields(t.Field)
		if len(args) != len(fields) {
			return t, nil, fiber.ErrBadRequest
		}
		for _, key := range fields {
			if !validField(key, args[key]) {
				return t, nil, fiber.ErrBadRequest
			}
		}
		return t, args, nil
	}
	return tool{}, nil, fiber.ErrForbidden
}

func validField(key string, value any) bool {
	switch key {
	case "id":
		n, ok := value.(float64)
		return ok && n >= 1 && n <= 2147483647 && float64(int64(n)) == n
	case "note":
		s, ok := value.(string)
		return ok && len(s) <= 4096
	case "statement":
		s, ok := value.(string)
		return ok && approvedSQL(s)
	case "filename":
		s, ok := value.(string)
		return ok && slices.Contains(documents(), s)
	}
	return false
}

const guide = "AtaEnergo monitors solar stations. React in web/src calls Go Fiber handlers, services and db/repositories. PostgreSQL users belong to CRM roles, clients own devices, alerts reference devices and clients. Redis holds agent limits and temporary grants."

var secret = regexp.MustCompile(`(?i)(?:bearer\s+\S+|(?:password|пароль|secret|token|токен|api[_ -]?key|ключ)\s*["']?\s*[:= ]\s*["']?[^\s,;}]+|(?:sk-|eyJ|ghp_|github_pat_)[A-Za-z0-9_.-]+|\w+://[^/@\s]+:[^/@\s]+@)`)

var sensitiveName = regexp.MustCompile(`(?i)password|token|secret|_key|_dsn|database_url`)

func masked(v string) string {
	for _, entry := range os.Environ() {
		key, value, _ := strings.Cut(entry, "=")
		if len(value) >= 4 && sensitiveName.MatchString(key) {
			v = strings.ReplaceAll(v, value, "[REDACTED]")
		}
	}
	return secret.ReplaceAllString(v, "[REDACTED]")
}

var client = &http.Client{Timeout: 60 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func auditArgs(args map[string]any) any {
	if _, ok := args["note"]; ok {
		return object{"note": "[redacted]", "filename": args["filename"]}
	}
	if stmt, ok := args["statement"].(string); ok {
		return object{"statement": masked(stmt)}
	}
	return args
}
func (a agent) dispatch(ctx context.Context, s session, c call, confirmed bool) (result string, err error) {
	mode := "normal"
	auditName := "unknown"
	var safeArgs any
	defer func() {
		slog.Info("chat tool", "user", s.id, "mode", mode, "tool", auditName, "parameters", safeArgs, "success", err == nil, "confirmed", confirmed)
	}()
	u, e := a.auth.UserFromAccess(ctx, s.token)
	if e != nil || u == nil || u.ID != s.id {
		return "", fiber.ErrForbidden
	}
	epoch := a.elevation(ctx, s)
	if epoch != "" {
		mode = "super_admin"
	}
	t, args, e := validate(c.Name, c.Args, epoch != "" && epoch == c.Epoch)
	if e != nil {
		return "", e
	}
	auditName = t.Name
	safeArgs = auditArgs(args)
	if t.Confirm && !confirmed {
		return "", fiber.ErrForbidden
	}
	switch t.Name {
	case "reply":
		return "Answer the current request.", nil
	case "project_guide":
		return docs.AgentArchitecture, nil
	case "database_status", "execute_sql":
		ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		dsn := os.Getenv("AGENT_SQL_DSN")
		cfg, e := pgx.ParseConfig(dsn)
		if dsn == "" || e != nil || cfg.User != "ata_agent_reader" {
			return "", fiber.ErrServiceUnavailable
		}
		conn, e := pgx.ConnectConfig(ctx, cfg)
		if e != nil {
			return "", e
		}
		defer conn.Close(ctx)
		var login string
		var elevated bool
		e = conn.QueryRow(ctx, "SELECT rolname, rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls FROM pg_roles WHERE rolname=current_user").Scan(&login, &elevated)
		if e != nil || elevated || login != "ata_agent_reader" {
			return "", fiber.ErrForbidden
		}
		if t.Name == "execute_sql" {
			tag, err := conn.Exec(ctx, args["statement"].(string), pgx.QueryExecModeExec)
			return tag.String(), err
		}
		var db string
		e = conn.QueryRow(ctx, "SELECT current_database()").Scan(&db)
		return masked(db), e
	case "server_time":
		out, e := exec.CommandContext(ctx, "/bin/date", "-u").Output()
		return string(out), e
	case "disk_usage":
		out, e := exec.CommandContext(ctx, "/bin/df", "-h", ".").Output()
		return string(out), e
	case "read_note", "write_note", "read_file", "write_file":
		return operatorNote(t.Name, args)
	}
	method, path := "GET", "/api/alerts"
	if t.Name == "read_all_alerts" {
		method, path = "POST", "/api/alerts/read_all"
	}
	if t.Name == "list_modems" {
		path = "/api/modems"
	}
	if t.Name == "read_alert" {
		method = "POST"
		path = fmt.Sprintf("/api/alerts/%d/read", int64(args["id"].(float64)))
	}
	req, e := http.NewRequestWithContext(ctx, method, fmt.Sprintf("http://127.0.0.1:%d", setting("SERVER_PORT", 8000))+path, nil)
	if e != nil {
		return "", e
	}
	req.Header.Set("Authorization", "Bearer "+s.token)
	resp, e := client.Do(req)
	if e != nil {
		return "", e
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", errors.New("CRM denied request")
	}
	if method == "POST" {
		return "OK", nil
	}
	if t.Name == "list_modems" {
		var modems []struct {
			ID      int64  `json:"id"`
			Status  string `json:"status"`
			Devices int    `json:"devices_count"`
		}
		if e = json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&modems); e != nil {
			return "", e
		}
		if len(modems) > 50 {
			modems = modems[:50]
		}
		data, e := json.Marshal(modems)
		return string(data), e
	}
	var alerts []types.Alert
	if e = json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&alerts); e != nil {
		return "", e
	}
	var summary []map[string]any
	for i, v := range alerts {
		if i == 20 {
			break
		}
		summary = append(summary, map[string]any{"id": v.ID, "kind": masked(v.Kind), "read": v.IsRead, "time": v.CreatedAt})
	}
	data, e := json.Marshal(summary)
	return string(data), e
}

var noteLock sync.Mutex

func operatorNote(name string, args map[string]any) (string, error) {
	dir := os.Getenv("AGENT_NOTE_DIR")
	if !filepath.IsAbs(dir) {
		return "", fiber.ErrServiceUnavailable
	}
	filename := "operator-note.txt"
	if name == "read_file" || name == "write_file" {
		var ok bool
		filename, ok = args["filename"].(string)
		if !ok || !slices.Contains(documents(), filename) {
			return "", fiber.ErrForbidden
		}
	}
	path := filepath.Join(dir, filename)
	noteLock.Lock()
	defer noteLock.Unlock()
	if info, err := os.Lstat(path); err == nil && (!info.Mode().IsRegular() || info.Size() > 4096) {
		return "", fiber.ErrForbidden
	}
	b, e := os.ReadFile(path)
	if e != nil && !os.IsNotExist(e) {
		return "", e
	}
	if len(b) > 4096 {
		return "", fiber.ErrBadRequest
	}
	if name == "read_note" || name == "read_file" {
		return masked(string(b)), nil
	}
	if e == nil {
		if e = os.WriteFile(path+"."+rand.Text()+".bak", b, 0600); e != nil {
			return "", e
		}
	}
	f, e := os.CreateTemp(dir, ".note-")
	if e != nil {
		return "", e
	}
	defer os.Remove(f.Name())
	_, e = f.WriteString(args["note"].(string))
	ce := f.Close()
	if e != nil {
		return "", e
	}
	if ce != nil {
		return "", ce
	}
	return "OK", os.Rename(f.Name(), path)
}

// @Summary Применить одно подтверждённое действие
// @Tags AI
// @Security BearerAuth
// @Success 204
// @Router /agent/confirm [post]
func (a agent) confirm(c *fiber.Ctx) error {
	s := identity(c)
	var in struct{ ID string }
	if c.BodyParser(&in) != nil || len(in.ID) != 26 {
		return fiber.ErrBadRequest
	}
	data, e := a.cache.GetDel(c.UserContext(), s.key+":confirm:"+in.ID).Bytes()
	if e != nil {
		return fiber.ErrForbidden
	}
	var pending call
	if json.Unmarshal(data, &pending) != nil {
		return fiber.ErrBadRequest
	}
	_, e = a.dispatch(c.UserContext(), s, pending, true)
	if e != nil {
		return fiber.ErrForbidden
	}
	return c.SendStatus(204)
}
func encodeID() string { var b [13]byte; rand.Read(b[:]); return hex.EncodeToString(b[:]) }
