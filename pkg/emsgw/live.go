package emsgw

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

// Live — текущие показатели станции из логики шлюза (устройство System_Get, 61).
// Мощности в кВт: PV — солнце, Load — нагрузка, Grid — сеть (только в режиме «с сетью»),
// PCS — инвертор (+ разряд / − заряд), OBC — заряд от сети зарядными модулями.
type Live struct {
	PVkW   *float64  `json:"pv_kw"`
	LoadkW *float64  `json:"load_kw"`
	GridkW *float64  `json:"grid_kw"`
	PCSkW  *float64  `json:"pcs_kw"`
	OBCkW  *float64  `json:"obc_kw"`
	SOC    *float64  `json:"soc"`
	State  *float64  `json:"state"` // 0 выкл, 1 разряд, 2 заряд, 3 полный, 4 ожидание
	At     time.Time `json:"at"`
}

var liveCodes = map[string]func(*Live, float64){
	"yc-61-13": func(l *Live, v float64) { l.PVkW = &v },
	"yc-61-2":  func(l *Live, v float64) { l.LoadkW = &v },
	"yc-61-1":  func(l *Live, v float64) { l.GridkW = &v },
	"yc-61-23": func(l *Live, v float64) { l.PCSkW = &v },
	"yc-61-80": func(l *Live, v float64) { l.OBCkW = &v },
	"yc-61-10": func(l *Live, v float64) { l.SOC = &v },
	"yc-61-0":  func(l *Live, v float64) { l.State = &v },
}

// Live читает текущие значения через WebSocket шлюза /customRealdata (тот же канал, что у его веб-интерфейса;
// входа не требует). Берётся первое сообщение со значениями.
func (c *Client) Live(ctx context.Context) (*Live, error) {
	u := strings.Replace(strings.Replace(c.base, "https://", "wss://", 1), "http://", "ws://", 1) + "/customRealdata/ata-crm"
	d := websocket.Dialer{HandshakeTimeout: 10 * time.Second}
	conn, _, err := d.DialContext(ctx, u, nil)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	type point struct {
		Type int `json:"type"`
		PID  int `json:"pid"`
		ID   int `json:"id"`
	}
	req := struct {
		A int     `json:"a"`
		B []point `json:"b"`
	}{A: 1}
	for code := range liveCodes {
		var pid, id int
		parts := strings.Split(code, "-")
		pid, _ = atoi(parts[1])
		id, _ = atoi(parts[2])
		req.B = append(req.B, point{Type: 4, PID: pid, ID: id})
	}
	if err := conn.WriteJSON(req); err != nil {
		return nil, err
	}
	deadline := time.Now().Add(15 * time.Second)
	if dl, ok := ctx.Deadline(); ok && dl.Before(deadline) {
		deadline = dl
	}
	_ = conn.SetReadDeadline(deadline)
	_, msg, err := conn.ReadMessage()
	if err != nil {
		return nil, err
	}
	var reply struct {
		Yc []struct {
			Code  string          `json:"dataCode"`
			Value json.RawMessage `json:"dataValue"`
		} `json:"realInfoYc"`
	}
	if err := json.Unmarshal(msg, &reply); err != nil {
		return nil, err
	}
	live := &Live{At: time.Now().UTC()}
	n := 0
	for _, p := range reply.Yc {
		set, ok := liveCodes[p.Code]
		if !ok {
			continue
		}
		var v float64
		if json.Unmarshal(p.Value, &v) == nil {
			set(live, v)
			n++
		}
	}
	if n == 0 {
		return nil, errors.New("шлюз не прислал значений")
	}
	return live, nil
}

func atoi(s string) (int, error) {
	n := 0
	for _, r := range s {
		if r < '0' || r > '9' {
			return 0, errors.New("not a number")
		}
		n = n*10 + int(r-'0')
	}
	return n, nil
}
