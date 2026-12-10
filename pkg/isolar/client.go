// Package isolar — клиент облака приложения i.Solar (www.tumcapp.com) для инверторов INFINI и др.
//
// API разобран по трафику мобильного приложения (uni-app): POST application/x-www-form-urlencoded,
// ответ {"code":0,"message":"...","data":...}. Вход: user/login (username + MD5 пароля) → token,
// дальше заголовки token и vrt. Подпись vrt (из common/API/ajax_fc.js приложения, сверена с перехватом):
//
//	h   = "k1=v1&k2=v2…"  (параметры в порядке запроса, значения как есть)
//	y   = sha256(строка(сумма кодов символов h))
//	vrt = sha256(vrtKey + y[последние 8] + y[первые 8]),  vrtKey выдаётся при входе.
package isolar

import (
	"context"
	"crypto/md5"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const BaseURL = "https://www.tumcapp.com/app/api/mobile"

// HashPassword — MD5 пароля в нижнем регистре, как его шлёт приложение.
func HashPassword(p string) string {
	sum := md5.Sum([]byte(p))
	return hex.EncodeToString(sum[:])
}

type Client struct {
	base, username, passwordMD5 string
	http                        *http.Client
	mu                          sync.Mutex
	token, vrtKey               string
}

// kv — параметр запроса; порядок важен (по нему считается подпись vrt).
type kv struct{ k, v string }

func sha256hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// sign — подпись vrt для набора параметров (как в приложении).
func sign(params []kv, vrtKey string) string {
	parts := make([]string, len(params))
	for i, p := range params {
		parts[i] = p.k + "=" + p.v
	}
	h := strings.Join(parts, "&")
	sum := 0
	for _, r := range h {
		sum += int(r)
	}
	y := sha256hex(strconv.Itoa(sum))
	return sha256hex(vrtKey + y[len(y)-8:] + y[:8])
}

func encode(params []kv) string {
	parts := make([]string, len(params))
	for i, p := range params {
		parts[i] = url.QueryEscape(p.k) + "=" + url.QueryEscape(p.v)
	}
	return strings.Join(parts, "&")
}

func New(username, passwordMD5 string) *Client {
	return &Client{base: BaseURL, username: username, passwordMD5: strings.ToLower(passwordMD5), http: &http.Client{Timeout: 20 * time.Second}}
}

// APIError — ответ облака с code != 0.
type APIError struct {
	Code    int
	Message string
}

func (e *APIError) Error() string { return fmt.Sprintf("i.Solar: code=%d %s", e.Code, e.Message) }

type envelope struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

func (c *Client) raw(ctx context.Context, method, path string, params []kv, token, vrtKey string) (*envelope, error) {
	var body io.Reader
	if method == http.MethodPost {
		body = strings.NewReader(encode(params))
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "*/*")
	req.Header.Set("Accept-Language", "ru")
	if token != "" {
		req.Header.Set("token", token)
	}
	req.Header.Set("vrt", sign(params, vrtKey))
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("i.Solar: %s: ошибка соединения", path)
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, &APIError{Code: resp.StatusCode, Message: "HTTP " + strconv.Itoa(resp.StatusCode)}
	}
	var env envelope
	if err := json.Unmarshal(b, &env); err != nil {
		return nil, &APIError{Code: -1, Message: "ответ не JSON"}
	}
	if env.Code != 0 {
		return &env, &APIError{Code: env.Code, Message: env.Message}
	}
	return &env, nil
}

// Login — вход; токен хранится в клиенте.
func (c *Client) Login(ctx context.Context) error {
	env, err := c.raw(ctx, http.MethodPost, "/user/login", []kv{{"username", c.username}, {"password", c.passwordMD5}}, "", "")
	if err != nil {
		return err
	}
	var d struct {
		Token  string `json:"token"`
		VrtKey string `json:"vrtKey"`
	}
	if err := json.Unmarshal(env.Data, &d); err != nil || d.Token == "" {
		return &APIError{Code: -1, Message: "вход без токена"}
	}
	c.mu.Lock()
	c.token, c.vrtKey = d.Token, d.VrtKey
	c.mu.Unlock()
	return nil
}

// call — запрос с токеном; при ошибке один раз перелогиниваемся и повторяем.
func (c *Client) call(ctx context.Context, method, path string, params []kv, out any) error {
	c.mu.Lock()
	tok, vk := c.token, c.vrtKey
	c.mu.Unlock()
	if tok == "" {
		if err := c.Login(ctx); err != nil {
			return err
		}
		c.mu.Lock()
		tok, vk = c.token, c.vrtKey
		c.mu.Unlock()
	}
	env, err := c.raw(ctx, method, path, params, tok, vk)
	var apiErr *APIError
	if errors.As(err, &apiErr) && apiErr.Code != -1 {
		if lerr := c.Login(ctx); lerr != nil {
			return lerr
		}
		c.mu.Lock()
		tok, vk = c.token, c.vrtKey
		c.mu.Unlock()
		env, err = c.raw(ctx, method, path, params, tok, vk)
	}
	if err != nil {
		return err
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(env.Data, out)
}

// FlexFloat — число, пришедшее строкой или числом ("0.0", 88, "").
type FlexFloat float64

func (f *FlexFloat) UnmarshalJSON(b []byte) error {
	s := strings.Trim(string(b), `"`)
	if s == "" || s == "null" {
		*f = 0
		return nil
	}
	v, err := strconv.ParseFloat(s, 64)
	if err != nil {
		*f = 0
		return nil
	}
	*f = FlexFloat(v)
	return nil
}

type Group struct {
	ID         int64  `json:"id"`
	GroupName  string `json:"groupName"`
	ModelName  string `json:"modelName"`
	CreateTime string `json:"createTime"`
	List       []struct {
		DeviceSn string `json:"deviceSn"`
	} `json:"list"`
}

// Groups — станции (группы) аккаунта с серийниками инверторов.
func (c *Client) Groups(ctx context.Context) ([]Group, error) {
	var out []Group
	return out, c.call(ctx, http.MethodPost, "/userGroup/pages", nil, &out)
}

type Device struct {
	DeviceSn     string    `json:"deviceSn"`
	GroupID      int64     `json:"groupId"`
	OnlineStatus int       `json:"onlineStatus"`
	ACOutput     FlexFloat `json:"acOutputActivePowerTotal"`
	PVInput      FlexFloat `json:"pvInputPower"`
}

// Devices — все инверторы аккаунта с текущими мощностями.
func (c *Client) Devices(ctx context.Context) ([]Device, error) {
	var out struct {
		List []Device `json:"list"`
	}
	err := c.call(ctx, http.MethodPost, "/deviceUser/getMyDevice", []kv{{"openPage", "1"}, {"pageNum", "1"}, {"pageSize", "100"}, {"groupId", "0"}}, &out)
	return out.List, err
}

// Real — текущие показатели инвертора (мощности в Вт, напряжения в В, токи в А).
type Real struct {
	DeviceSn       string    `json:"deviceSn"`
	CurrentTime    string    `json:"currentTime"` // время облака (UTC+8)
	PV1            FlexFloat `json:"pvInputPower1"`
	PV2            FlexFloat `json:"pvInputPower2"`
	GridPower      FlexFloat `json:"gridPower"`
	LoadPower      FlexFloat `json:"acOutputActivePowerTotal"`
	BatteryVoltage FlexFloat `json:"batteryVoltage"`
	ChargeCurrent  FlexFloat `json:"chargingCurrent"`
	DischargeCurr  FlexFloat `json:"batteryDischargeCurrent"`
	BatterySOC     FlexFloat `json:"batterySoc"`
	GridVoltage    FlexFloat `json:"gridVoltageR"`
	WorkMode       string    `json:"workMode"`
}

func (c *Client) Real(ctx context.Context, sn string) (*Real, error) {
	var out Real
	return &out, c.call(ctx, http.MethodPost, "/realData/getRealByDeviceSn", []kv{{"deviceSn", sn}}, &out)
}

// EnergyToday — выработка за сегодня по часам (h00..h23, кВт·ч), сумма.
func (c *Client) EnergyToday(ctx context.Context, groupID int64) (float64, error) {
	var out map[string]any
	if err := c.call(ctx, http.MethodPost, "/deviceData/chart/getMyEnergyHour", []kv{{"groupId", strconv.FormatInt(groupID, 10)}}, &out); err != nil {
		return 0, err
	}
	var sum float64
	for h := 0; h < 24; h++ {
		switch v := out[fmt.Sprintf("h%02d", h)].(type) {
		case string:
			f, _ := strconv.ParseFloat(v, 64)
			sum += f
		case float64:
			sum += v
		}
	}
	return sum, nil
}

// EnergyTotal — выработка за всё время, кВт·ч.
func (c *Client) EnergyTotal(ctx context.Context, groupID int64) (float64, error) {
	var out struct {
		Total FlexFloat `json:"total_sum"`
	}
	err := c.call(ctx, http.MethodPost, "/deviceData/chart/getMyTotal", []kv{{"groupId", strconv.FormatInt(groupID, 10)}}, &out)
	return float64(out.Total), err
}

// CloudTime — время облака i.Solar (Китай, UTC+8) → UTC.
func CloudTime(s string) time.Time {
	t, err := time.ParseInLocation("2006-01-02 15:04:05", s, time.FixedZone("UTC+8", 8*3600))
	if err != nil {
		return time.Time{}
	}
	return t.UTC()
}

// DeviceEnergy — выработка одного инвертора, кВт·ч: сегодня, с дня weekFrom этого месяца по сегодня, месяц, год, всего.
// getMyEnergyHour/getMyTotal приложение зовёт с groupId 0 — это итог по аккаунту, поэтому считаем по серийникам:
// основной экран устройства (getEnergyHour/Day/Month/Year: h00.., d01.., m01.., [{year,sumCount}]) и,
// для части моделей, экран «dev-seventeen» (getDayData/getMonthData/getTotalData). По каждому полю берём большее.
func (c *Client) DeviceEnergy(ctx context.Context, sn string, now time.Time, weekFrom int) (today, week, month, year, total float64, err error) {
	num := chartNumber
	series := func(path, prefix string) (map[int]float64, error) { return c.chartSeries(ctx, sn, path, prefix) }
	sum := func(m map[int]float64, from, to int) (s float64) {
		for k, v := range m {
			if k >= from && k <= to {
				s += v
			}
		}
		return
	}
	hours, err := series("/deviceData/chart/getEnergyHour", "h")
	if err != nil {
		return
	}
	today = sum(hours, 0, 23)
	days, err := series("/deviceData/chart/getEnergyDay", "d")
	if err != nil {
		return
	}
	today = math.Max(today, days[now.Day()])
	week = sum(days, max(weekFrom, 1), now.Day()-1) + today
	month = sum(days, 1, now.Day()-1) + today
	months, err := series("/deviceData/chart/getEnergyMonth", "m")
	if err != nil {
		return
	}
	year = math.Max(sum(months, 1, 12), month)
	var years any
	if err = c.call(ctx, http.MethodPost, "/deviceData/chart/getEnergyYear", []kv{{"deviceSn", sn}}, &years); err != nil {
		return
	}
	if list, ok := years.([]any); ok {
		for _, y := range list {
			if m, ok := y.(map[string]any); ok {
				total += num(m["sumCount"])
			}
		}
	}
	total = math.Max(total, year)

	// экран «dev-seventeen»: у других моделей отдаёт нули — тогда ничего не меняет
	var dd struct {
		Sum   any `json:"sum"`
		DList any `json:"dlist"`
	}
	if c.call(ctx, http.MethodPost, "/deviceData/chart/getDayData", []kv{{"deviceSn", sn}}, &dd) == nil {
		month = math.Max(month, num(dd.Sum))
		if l, ok := dd.DList.([]any); ok && len(l) > now.Day() {
			today = math.Max(today, num(l[now.Day()]))
		}
	}
	var md struct {
		Sum any `json:"sum"`
	}
	if c.call(ctx, http.MethodPost, "/deviceData/chart/getMonthData", []kv{{"deviceSn", sn}}, &md) == nil {
		year = math.Max(year, num(md.Sum))
	}
	var td struct {
		TotalData struct {
			Total any `json:"total"`
		} `json:"totalData"`
	}
	if c.call(ctx, http.MethodPost, "/deviceData/chart/getTotalData", []kv{{"deviceSn", sn}}, &td) == nil {
		total = math.Max(total, num(td.TotalData.Total))
	}
	week = math.Min(math.Max(week, today), month)
	return today, week, month, year, total, nil
}

func chartNumber(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case string:
		f, _ := strconv.ParseFloat(x, 64)
		return f
	}
	return 0
}

// chartSeries читает график устройства с полями вида h00/d01/m01: номер → значение.
func (c *Client) chartSeries(ctx context.Context, sn, path, prefix string) (map[int]float64, error) {
	var out map[string]any
	if err := c.call(ctx, http.MethodPost, path, []kv{{"deviceSn", sn}}, &out); err != nil {
		return nil, err
	}
	m := map[int]float64{}
	for k, v := range out {
		if len(k) < 2 || !strings.HasPrefix(k, prefix) {
			continue
		}
		if n, err := strconv.Atoi(k[len(prefix):]); err == nil {
			m[n] = chartNumber(v)
		}
	}
	return m, nil
}

// MonthDays — выработка инвертора по дням текущего месяца (по времени облака, UTC+8), кВт·ч: день → значение.
func (c *Client) MonthDays(ctx context.Context, sn string) (map[int]float64, error) {
	return c.chartSeries(ctx, sn, "/deviceData/chart/getEnergyDay", "d")
}
