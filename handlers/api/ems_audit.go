package api

import (
	"bytes"
	"compress/gzip"
	"crypto/subtle"
	"encoding/json"
	"io"
	"mime"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// RegisterEMSAudit — приём журнала действий и записей сессий из nginx ems.ataenergo.kg.
// Без JWT: nginx добавляет заголовок X-Audit-Key (общий секрет EMS_AUDIT_KEY) и данные о пользователе.
//
//	ANY  /api/ems-audit/request  копия каждого запроса к интерфейсу шлюза (nginx mirror)
//	POST /api/ems-audit/rec      пачка событий записи сессии (rrweb) из браузера
func RegisterEMSAudit(router fiber.Router, pool *pgxpool.Pool, key string) {
	if len(key) < 16 {
		return // без секрета приём выключен
	}
	g := router.Group("/ems-audit", func(c *fiber.Ctx) error {
		if subtle.ConstantTimeCompare([]byte(c.Get("X-Audit-Key")), []byte(key)) != 1 {
			return fiber.ErrNotFound
		}
		return c.Next()
	})
	g.All("/request", func(c *fiber.Ctx) error {
		ev := classifyEMSRequest(c.Get("X-Audit-Method"), c.Get("X-Audit-URI"), c.Get(fiber.HeaderContentType), c.Body())
		if ev.kind == "" {
			return c.SendStatus(fiber.StatusNoContent)
		}
		_, err := pool.Exec(c.UserContext(), `INSERT INTO ems_audit_events(gateway_id,username,ip,method,uri,kind,summary,body,ua)
			VALUES((SELECT id FROM ems_gateways WHERE base_url=$1),$2,$3,$4,$5,$6,$7,$8,$9)`,
			c.Get("X-Audit-Gateway"), clip(c.Get("X-Audit-User"), 100), clip(c.Get("X-Audit-IP"), 64),
			clip(c.Get("X-Audit-Method"), 10), clip(c.Get("X-Audit-URI"), 2000), ev.kind, clip(ev.summary, 2000),
			clip(ev.body, 64<<10), clip(c.Get("X-Audit-UA"), 400))
		if err != nil {
			return err
		}
		return c.SendStatus(fiber.StatusNoContent)
	})
	g.Post("/rec", func(c *fiber.Ctx) error {
		sid := c.Query("sid")
		seq, err := strconv.Atoi(c.Query("seq"))
		if !recSessionID.MatchString(sid) || err != nil || seq < 0 || seq > 1_000_000 {
			return fiber.ErrBadRequest
		}
		raw := c.Body()
		var plain []byte
		if c.Query("gz") == "1" {
			zr, err := gzip.NewReader(bytes.NewReader(raw))
			if err != nil {
				return fiber.ErrBadRequest
			}
			plain, err = io.ReadAll(io.LimitReader(zr, 64<<20))
			if err != nil {
				return fiber.ErrBadRequest
			}
		} else {
			plain = raw
			var buf bytes.Buffer
			zw := gzip.NewWriter(&buf)
			_, _ = zw.Write(raw)
			_ = zw.Close()
			raw = buf.Bytes()
		}
		var events []json.RawMessage
		if json.Unmarshal(plain, &events) != nil {
			return fiber.ErrBadRequest
		}
		ctx := c.UserContext()
		_, err = pool.Exec(ctx, `INSERT INTO ems_rec_sessions(id,gateway_id,username,ip,ua)
			VALUES($1,(SELECT id FROM ems_gateways WHERE base_url=$2),$3,$4,$5)
			ON CONFLICT (id) DO UPDATE SET last_at=now()`,
			sid, c.Get("X-Audit-Gateway"), clip(c.Get("X-Audit-User"), 100), clip(c.Get("X-Audit-IP"), 64), clip(c.Get("X-Audit-UA"), 400))
		if err != nil {
			return err
		}
		tag, err := pool.Exec(ctx, `INSERT INTO ems_rec_chunks(session_id,seq,data) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, sid, seq, raw)
		if err != nil {
			return err
		}
		if tag.RowsAffected() > 0 {
			_, err = pool.Exec(ctx, `UPDATE ems_rec_sessions SET last_at=now(), events=events+$2, bytes=bytes+$3 WHERE id=$1`, sid, len(events), len(raw))
		}
		if err != nil {
			return err
		}
		return c.SendStatus(fiber.StatusNoContent)
	})
}

var recSessionID = regexp.MustCompile(`^[A-Za-z0-9-]{8,64}$`)

func clip(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return strings.ToValidUTF8(s[:n], "") + "…" // обрезанный символ UTF-8 отбрасывается
}

type emsAuditEvent struct{ kind, summary, body string }

var emsStaticExt = map[string]bool{".js": true, ".css": true, ".png": true, ".jpg": true, ".jpeg": true, ".gif": true,
	".svg": true, ".ico": true, ".woff": true, ".woff2": true, ".ttf": true, ".eot": true, ".map": true, ".json": true, ".txt": true}

// classifyEMSRequest решает, писать ли запрос в журнал, и делает понятное описание.
// Чтение данных (опрос значений, таблицы, архив) не пишем — его видно в записи сессии.
func classifyEMSRequest(method, uri, ctype string, body []byte) emsAuditEvent {
	u, err := url.Parse(uri)
	if err != nil {
		return emsAuditEvent{}
	}
	p := strings.TrimPrefix(u.Path, "/")
	low := strings.ToLower(p)
	ext := strings.ToLower(path.Ext(low))
	if emsStaticExt[ext] || strings.HasPrefix(low, "~audit") {
		return emsAuditEvent{}
	}
	form, text := decodeEMSBody(ctype, body)
	if q := u.Query(); len(q) > 0 && method == "GET" {
		for k, v := range q {
			if _, ok := form[k]; !ok {
				form[k] = v
			}
		}
	}
	f := func(k string) string { return strings.TrimSpace(strings.Join(form[k], ",")) }
	ev := emsAuditEvent{body: text}
	base := path.Base(low)
	switch {
	case ext == ".html" || low == "":
		if method != "GET" {
			return emsAuditEvent{}
		}
		name := path.Base(p)
		if name == "." || name == "" {
			name = "/"
		}
		ev.kind, ev.summary, ev.body = "view", "Открыта страница "+name, ""
	case low == "webssh" || strings.HasPrefix(low, "webssh/"):
		ev.kind, ev.summary = "command", "Подключение к SSH-терминалу в браузере"
	case base == "executecmd":
		ev.kind, ev.summary = "command", "Консоль: "+f("executeCmd")
	case strings.Contains(low, "login") && method == "POST":
		ev.kind, ev.summary = "login", "Вход в интерфейс шлюза: "+firstNonEmpty(f("userName"), f("username"), f("user"), f("name"))
		ev.body = "" // без пароля
	case base == "ycremotesettingdata":
		ev.kind, ev.summary = "control", "Уставка yc-"+f("pid")+"-"+f("id")+" = "+f("data")
	case base == "yxremotecontroldata":
		ev.kind, ev.summary = "control", "Телеуправление yx-"+f("pid")+"-"+f("id")+" = "+f("data")
	case base == "setyxyckwhdata":
		ev.kind, ev.summary = "control", "Ручная установка значения"
	case low == "play/setplay":
		ev.kind, ev.summary = "control", "Команда шлюзу: "+firstNonEmpty(f("param"), "setPlay")
	case low == "play/restartfert":
		ev.kind, ev.summary = "control", "Перезапуск программы сбора данных"
	case low == "play/checkthetime":
		ev.kind, ev.summary = "control", "Синхронизация времени"
	case strings.Contains(base, "upload") || base == "loadfiletodevice" || base == "createfileconfirm":
		ev.kind, ev.summary = "file", "Загрузка файла на шлюз ("+p+")"
		if fn := multipartFilename(body); fn != "" {
			ev.summary += ": " + fn
		}
	case base == "downloadfile":
		ev.kind, ev.summary = "file", "Скачивание файла: "+firstNonEmpty(f("tableName"), f("fileName"), p)
	case strings.HasPrefix(base, "save") || strings.HasPrefix(base, "update") || strings.HasPrefix(base, "apply") ||
		strings.HasPrefix(base, "delete") || strings.HasPrefix(base, "create") || strings.HasPrefix(base, "generate") ||
		strings.HasPrefix(base, "paste") || strings.HasPrefix(base, "mate") || strings.HasPrefix(base, "analog") ||
		strings.HasPrefix(base, "set"):
		ev.kind, ev.summary = "config", "Изменение настроек ("+p+")"
		if t := firstNonEmpty(f("tableName"), f("fileName"), f("scriptName"), f("name")); t != "" {
			ev.summary += ": " + t
		}
	case strings.HasPrefix(base, "get") || strings.HasPrefix(base, "read") || strings.HasPrefix(base, "query") ||
		strings.HasPrefix(base, "check") || strings.HasPrefix(base, "judge") || strings.HasPrefix(base, "webssh") ||
		strings.HasPrefix(low, "customrealdata") || strings.HasPrefix(low, "realdata/get") || method == "GET":
		return emsAuditEvent{} // чтение
	default:
		ev.kind, ev.summary = "other", method+" "+p
	}
	return ev
}

func decodeEMSBody(ctype string, body []byte) (url.Values, string) {
	mt, _, _ := mime.ParseMediaType(ctype)
	switch {
	case len(body) == 0:
		return url.Values{}, ""
	case mt == "application/x-www-form-urlencoded":
		v, err := url.ParseQuery(string(body))
		if err != nil {
			return url.Values{}, string(body)
		}
		var b strings.Builder
		for k, vs := range v {
			if strings.Contains(strings.ToLower(k), "pass") || strings.Contains(strings.ToLower(k), "pwd") {
				vs = []string{"***"}
			}
			b.WriteString(k + "=" + strings.Join(vs, ",") + "\n")
		}
		return v, b.String()
	case strings.HasPrefix(mt, "multipart/"):
		return url.Values{}, "[файл, " + strconv.Itoa(len(body)) + " байт]"
	default:
		return url.Values{}, string(body)
	}
}

var multipartName = regexp.MustCompile(`filename="([^"]{1,200})"`)

func multipartFilename(body []byte) string {
	if m := multipartName.FindSubmatch(body[:min(len(body), 4096)]); m != nil {
		return string(m[1])
	}
	return ""
}

func firstNonEmpty(v ...string) string {
	for _, s := range v {
		if s != "" {
			return s
		}
	}
	return ""
}

// registerEMSAuditRead — просмотр журнала и записей (внутри группы /crm/ems, только admin).
func registerEMSAuditRead(ems fiber.Router, pool *pgxpool.Pool) {
	// @Summary EMS: журнал действий за сутки
	// @Tags EMS
	// @Security BearerAuth
	// @Param id path int true "ID шлюза"
	// @Param day query string false "YYYY-MM-DD (по умолчанию сегодня)"
	// @Param views query bool false "показывать открытие страниц"
	// @Router /crm/ems/gateways/{id}/audit [get]
	ems.Get("/gateways/:id/audit", func(c *fiber.Ctx) error {
		id, err := strconv.ParseInt(c.Params("id"), 10, 64)
		if err != nil {
			return fiber.ErrBadRequest
		}
		from, to, err := auditDay(c.Query("day"))
		if err != nil {
			return detail(c, fiber.StatusBadRequest, "Дата в формате ГГГГ-ММ-ДД.")
		}
		return crmJSON(c, pool, `SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.at DESC),'[]'::jsonb) FROM (
			SELECT id,at,username,ip,method,uri,kind,summary,body FROM ems_audit_events
			WHERE gateway_id=$1 AND at>=$2 AND at<$3 AND ($4 OR kind<>'view') ORDER BY at DESC LIMIT 2000) r`,
			id, from, to, c.QueryBool("views"))
	})

	// @Summary EMS: записи сессий за сутки
	// @Tags EMS
	// @Security BearerAuth
	// @Param id path int true "ID шлюза"
	// @Param day query string false "YYYY-MM-DD"
	// @Router /crm/ems/gateways/{id}/sessions [get]
	ems.Get("/gateways/:id/sessions", func(c *fiber.Ctx) error {
		id, err := strconv.ParseInt(c.Params("id"), 10, 64)
		if err != nil {
			return fiber.ErrBadRequest
		}
		from, to, err := auditDay(c.Query("day"))
		if err != nil {
			return detail(c, fiber.StatusBadRequest, "Дата в формате ГГГГ-ММ-ДД.")
		}
		return crmJSON(c, pool, `SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.started_at DESC),'[]'::jsonb) FROM (
			SELECT id,username,ip,ua,started_at,last_at,events,bytes FROM ems_rec_sessions
			WHERE gateway_id=$1 AND started_at>=$2 AND started_at<$3 ORDER BY started_at DESC LIMIT 500) r`, id, from, to)
	})

	// @Summary EMS: события записи сессии (JSON-массив rrweb)
	// @Tags EMS
	// @Security BearerAuth
	// @Param sid path string true "ID сессии"
	// @Router /crm/ems/sessions/{sid}/events [get]
	ems.Get("/sessions/:sid/events", func(c *fiber.Ctx) error {
		sid := c.Params("sid")
		if !recSessionID.MatchString(sid) {
			return fiber.ErrBadRequest
		}
		rows, err := pool.Query(c.UserContext(), `SELECT data FROM ems_rec_chunks WHERE session_id=$1 ORDER BY seq`, sid)
		if err != nil {
			return err
		}
		defer rows.Close()
		var out bytes.Buffer
		out.WriteByte('[')
		first := true
		for rows.Next() {
			var gz []byte
			if err := rows.Scan(&gz); err != nil {
				return err
			}
			zr, err := gzip.NewReader(bytes.NewReader(gz))
			if err != nil {
				continue
			}
			plain, err := io.ReadAll(zr)
			if err != nil {
				continue
			}
			plain = bytes.TrimSpace(plain)
			if len(plain) < 2 || plain[0] != '[' {
				continue
			}
			inner := bytes.TrimSpace(plain[1 : len(plain)-1])
			if len(inner) == 0 {
				continue
			}
			if !first {
				out.WriteByte(',')
			}
			out.Write(inner)
			first = false
		}
		if err := rows.Err(); err != nil {
			return err
		}
		out.WriteByte(']')
		return c.Type("json").Send(out.Bytes())
	})
}

func auditDay(s string) (time.Time, time.Time, error) {
	loc, err := time.LoadLocation("Asia/Bishkek")
	if err != nil {
		loc = time.FixedZone("KGT", 6*3600)
	}
	var d time.Time
	if s == "" {
		n := time.Now().In(loc)
		d = time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, loc)
	} else if d, err = time.ParseInLocation("2006-01-02", s, loc); err != nil {
		return d, d, err
	}
	return d, d.AddDate(0, 0, 1), nil
}
