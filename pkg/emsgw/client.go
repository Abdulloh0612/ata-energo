// Package emsgw — клиент веб-API EMS-шлюза (GateWay-Tool / Energy Internet Platform, EMU-1000/2000).
//
// Шлюз доступен через туннель FRP (адрес вида http://172.17.0.1:20001). API шлюза не требует
// входа, поэтому адрес туннеля никогда не публикуется наружу без защиты.
//
// Чтение: play/getVersion, play/getCpu, play/getDeviceNet, play/getProcessNo, play/getProcessInfo,
// file/downloadFile (Project.cfg), hisgoose/getRealGooseLimit, hisgoose/getHisGooseOneDay.
// Команды: play/setPlay (param=reboot), play/restartFert, play/checkTheTime.
package emsgw

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

type Client struct {
	base string
	http *http.Client
}

func New(baseURL string) *Client {
	return &Client{base: strings.TrimRight(baseURL, "/"), http: &http.Client{Timeout: 20 * time.Second}}
}

// ValidBaseURL — адрес шлюза: только http(s) с хостом.
func ValidBaseURL(raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

func (c *Client) post(ctx context.Context, path string, form url.Values) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/"+path, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%s: HTTP %d", path, resp.StatusCode)
	}
	return body, nil
}

// envelope — общий ответ шлюза.
type envelope struct {
	Success      string          `json:"success"`
	ErrString    *string         `json:"errString"`
	List         json.RawMessage `json:"list"`
	List1        json.RawMessage `json:"list1"`
	ResultObject map[string]any  `json:"resultObject"`
}

// Process — ключевой процесс шлюза.
type Process struct {
	Name    string `json:"name"`
	Running bool   `json:"running"`
	CPU     string `json:"cpu,omitempty"`
	Mem     string `json:"mem,omitempty"`
}

// Status — состояние шлюза.
type Status struct {
	Version    string    `json:"version"`
	Project    string    `json:"project"`
	DeviceID   string    `json:"device_id"`
	DeviceName string    `json:"device_name"`
	DeviceType string    `json:"device_type"`
	CPU        string    `json:"cpu"`
	CPUTemp    string    `json:"cpu_temp"`
	MemUsed    string    `json:"mem_used"`
	MemTotal   string    `json:"mem_total"`
	Disk       string    `json:"disk"`
	RX         string    `json:"rx"`
	TX         string    `json:"tx"`
	Processes  []Process `json:"processes"`
	CheckedAt  time.Time `json:"checked_at"`
	Live       *Live     `json:"live,omitempty"` // текущие мощности и SOC (если шлюз ответил)
}

func str(m map[string]any, k string) string {
	if v, ok := m[k]; ok && v != nil {
		return strings.TrimSpace(strings.TrimRight(fmt.Sprint(v), "\x00"))
	}
	return ""
}

// Status собирает состояние шлюза. Ошибка — только если шлюз не ответил совсем.
func (c *Client) Status(ctx context.Context) (*Status, error) {
	st := &Status{CheckedAt: time.Now().UTC()}
	var firstErr error
	note := func(err error) {
		if err != nil && firstErr == nil {
			firstErr = err
		}
	}
	answered := false

	if b, err := c.post(ctx, "play/getVersion", nil); err == nil {
		st.Version, answered = strings.Trim(strings.TrimSpace(string(b)), `"`), true
	} else {
		note(err)
	}
	if b, err := c.post(ctx, "play/getCpu", nil); err == nil {
		var e envelope
		if json.Unmarshal(b, &e) == nil && e.ResultObject != nil {
			answered = true
			o := e.ResultObject
			st.CPU, st.CPUTemp, st.MemUsed, st.MemTotal = str(o, "cpuOccupy"), str(o, "cpuTemp"), str(o, "MemUsed"), str(o, "MemTotal")
			st.Disk, st.RX, st.TX = str(o, "diskPercentage"), str(o, "RXkB"), str(o, "TXkB")
		}
	} else {
		note(err)
	}
	if !answered {
		if firstErr == nil {
			firstErr = errors.New("шлюз не ответил")
		}
		return nil, firstErr
	}
	if b, err := c.post(ctx, "play/getDeviceNet", nil); err == nil {
		var e envelope
		if json.Unmarshal(b, &e) == nil && e.ResultObject != nil {
			st.DeviceName = str(e.ResultObject, "deviceName")
			st.DeviceType = strings.SplitN(str(e.ResultObject, "deviceType"), "\x00", 2)[0]
		}
	}
	if b, err := c.post(ctx, "file/downloadFile", url.Values{"tableName": {"Project.cfg"}}); err == nil {
		st.Project, st.DeviceID = parseProject(string(b))
	}
	st.Processes = c.processes(ctx)
	return st, nil
}

// parseProject — имя проекта и уникальный код из Project.cfg (строка после заголовка --DATAFMT).
func parseProject(text string) (name, id string) {
	for _, line := range strings.Split(strings.ReplaceAll(text, "\r", ""), "\n") {
		if line == "" || strings.HasPrefix(line, "--") {
			continue
		}
		f := strings.Split(line, ",")
		if len(f) > 1 {
			return strings.TrimSpace(f[0]), strings.TrimSpace(f[1])
		}
		return strings.TrimSpace(f[0]), ""
	}
	return "", ""
}

// processes — ожидаемые процессы (getProcessNo) и запущенные (getProcessInfo, вывод top через «!»).
func (c *Client) processes(ctx context.Context) []Process {
	b, err := c.post(ctx, "play/getProcessNo", nil)
	if err != nil {
		return nil
	}
	var names []string
	if json.Unmarshal(b, &names) != nil || len(names) < 2 {
		return nil
	}
	names = names[1:] // первый элемент — заголовок «进程»
	running := map[string]Process{}
	if b, err := c.post(ctx, "play/getProcessInfo", nil); err == nil {
		running = ParseProcessInfo(string(b))
	}
	out := make([]Process, 0, len(names))
	for _, n := range names {
		p := Process{Name: n}
		for short, r := range running {
			if short == n || (strings.HasSuffix(short, "+") && strings.HasPrefix(n, strings.TrimSuffix(short, "+"))) {
				p.Running, p.CPU, p.Mem = true, r.CPU, r.Mem
				break
			}
		}
		out = append(out, p)
	}
	return out
}

// ParseProcessInfo разбирает вывод шлюза: «!PID USER PR NI VIRT RES SHR S %CPU %MEM TIME+ COMMAND!...».
func ParseProcessInfo(raw string) map[string]Process {
	raw = strings.TrimSpace(raw)
	if strings.HasPrefix(raw, `"`) {
		var s string
		if json.Unmarshal([]byte(raw), &s) == nil {
			raw = s
		}
	}
	out := map[string]Process{}
	for _, part := range strings.FieldsFunc(raw, func(r rune) bool { return r == '!' || r == '\n' }) {
		f := strings.Fields(part)
		if len(f) < 12 {
			continue
		}
		out[f[11]] = Process{Name: f[11], Running: true, CPU: f[8], Mem: f[9]}
	}
	return out
}

// Alarm — событие или авария шлюза. Time — время по часам шлюза.
type Alarm struct {
	Time     string  `json:"time"`
	TS       int64   `json:"ts"`
	Type     int     `json:"type"`
	TypeName string  `json:"type_name"`
	Group    string  `json:"group"`
	Object   string  `json:"object"`
	Text     string  `json:"text"`
	Value    float64 `json:"value"`
}

type rawAlarm struct {
	TS         json.Number `json:"ts"`
	Type       json.Number `json:"type"`
	GroupName  string      `json:"groupname"`
	ObjectName string      `json:"objectname"`
	Content    string      `json:"content"`
	Data       json.Number `json:"data"`
}

type alarmType struct {
	ID   json.Number `json:"id"`
	Desc string      `json:"desc"`
}

func clock(ms int64) string {
	s := ms / 1000
	return fmt.Sprintf("%02d:%02d:%02d", s/3600, s%3600/60, s%60)
}

func decodeAlarms(b []byte, names map[string]string) ([]Alarm, error) {
	var e envelope
	dec := json.NewDecoder(strings.NewReader(string(b)))
	dec.UseNumber()
	if err := dec.Decode(&e); err != nil {
		return nil, fmt.Errorf("ответ шлюза не разобран: %w", err)
	}
	if names == nil {
		names = map[string]string{}
	}
	if len(e.List1) > 0 {
		var types []alarmType
		d := json.NewDecoder(strings.NewReader(string(e.List1)))
		d.UseNumber()
		if d.Decode(&types) == nil {
			for _, t := range types {
				names[t.ID.String()] = t.Desc
			}
		}
	}
	var list []rawAlarm
	if len(e.List) > 0 && string(e.List) != "null" {
		d := json.NewDecoder(strings.NewReader(string(e.List)))
		d.UseNumber()
		if err := d.Decode(&list); err != nil {
			return nil, err
		}
	}
	out := make([]Alarm, 0, len(list))
	for _, r := range list {
		ts, _ := r.TS.Int64()
		typ, _ := r.Type.Int64()
		val, _ := strconv.ParseFloat(r.Data.String(), 64)
		out = append(out, Alarm{Time: clock(ts), TS: ts, Type: int(typ), TypeName: names[r.Type.String()],
			Group: r.GroupName, Object: r.ObjectName, Text: r.Content, Value: val})
	}
	return out, nil
}

// AlarmTypes — справочник типов событий.
func (c *Client) AlarmTypes(ctx context.Context) (map[string]string, error) {
	b, err := c.post(ctx, "hisgoose/getHisGooseType", nil)
	if err != nil {
		return nil, err
	}
	names := map[string]string{}
	_, err = decodeAlarms(b, names)
	return names, err
}

// ActiveAlarms — текущие (не снятые) аварии на дату day (YYYY-MM-DD).
func (c *Client) ActiveAlarms(ctx context.Context, day string) ([]Alarm, error) {
	b, err := c.post(ctx, "hisgoose/getRealGooseLimit", url.Values{"beginTime": {day}})
	if err != nil {
		return nil, err
	}
	return decodeAlarms(b, nil)
}

// DayAlarms — журнал событий и аварий за сутки day (YYYY-MM-DD), новые сверху, не больше limit.
func (c *Client) DayAlarms(ctx context.Context, day string, limit int) ([]Alarm, error) {
	names, _ := c.AlarmTypes(ctx)
	var all []Alarm
	for offset := 0; offset < limit; offset += 500 {
		page := min(500, limit-offset)
		b, err := c.post(ctx, "hisgoose/getHisGooseOneDay", url.Values{
			"beginTime": {day + " 00:00:00.000"}, "endTime": {day + " 23:59:59.999"},
			"alarmType": {" and ts>=0 and ts<=86399999"}, "limitStr": {fmt.Sprintf("%d|%d", offset, page)},
		})
		if err != nil {
			return nil, err
		}
		list, err := decodeAlarms(b, names)
		if err != nil {
			return nil, err
		}
		all = append(all, list...)
		if len(list) < page {
			break
		}
	}
	sort.SliceStable(all, func(i, j int) bool { return all[i].TS > all[j].TS })
	return all, nil
}

// Команды шлюзу.
const (
	ActionReboot      = "reboot"
	ActionRestartFert = "restart_fert"
	ActionSyncTime    = "sync_time"
)

// Do выполняет команду и возвращает ответ шлюза (обрезанный).
func (c *Client) Do(ctx context.Context, action string) (string, error) {
	var (
		b   []byte
		err error
	)
	switch action {
	case ActionReboot:
		b, err = c.post(ctx, "play/setPlay", url.Values{"param": {"reboot"}})
	case ActionRestartFert:
		b, err = c.post(ctx, "play/restartFert", nil)
	case ActionSyncTime:
		b, err = c.post(ctx, "play/checkTheTime", nil)
	default:
		return "", fmt.Errorf("неизвестная команда %q", action)
	}
	text := strings.TrimSpace(string(b))
	if len(text) > 500 {
		text = text[:500]
	}
	// перезагрузка часто обрывает соединение до ответа — это нормальный исход
	if err != nil && action == ActionReboot && !strings.Contains(err.Error(), "HTTP") {
		return "Команда отправлена, шлюз перезагружается", nil
	}
	return text, err
}

// DayEnergy — энергия за сутки (кВт·ч) по истории мощности точки (например yc-61-13 — солнце, кВт):
// /hisdata/getHisDataOneDay отдаёт кадры {devid,id,ts — секунды от полуночи шлюза, data}.
// Интегрируем прямоугольниками; разрывы дольше 15 минут не заполняем.
func (c *Client) DayEnergy(ctx context.Context, day, code string) (kwh float64, points int, err error) {
	parts := strings.Split(code, "-")
	if len(parts) != 3 {
		return 0, 0, fmt.Errorf("код точки %q", code)
	}
	body, err := c.post(ctx, "hisdata/getHisDataOneDay", url.Values{"beginTime": {day}, "codes": {code}})
	if err != nil {
		return 0, 0, err
	}
	var r struct {
		List []struct {
			DevID int     `json:"devid"`
			ID    int     `json:"id"`
			TS    int     `json:"ts"`
			Data  float64 `json:"data"`
		} `json:"list"`
	}
	if err := json.Unmarshal(body, &r); err != nil {
		return 0, 0, err
	}
	dev, _ := strconv.Atoi(parts[1])
	id, _ := strconv.Atoi(parts[2])
	type pt struct {
		ts int
		v  float64
	}
	var pts []pt
	for _, p := range r.List {
		if p.DevID == dev && p.ID == id {
			pts = append(pts, pt{p.TS, p.Data})
		}
	}
	sort.Slice(pts, func(i, j int) bool { return pts[i].ts < pts[j].ts })
	for i := 1; i < len(pts); i++ {
		if dt := pts[i].ts - pts[i-1].ts; dt > 0 && dt <= 900 && pts[i-1].v > 0 {
			kwh += pts[i-1].v * float64(dt) / 3600
		}
	}
	return kwh, len(pts), nil
}
