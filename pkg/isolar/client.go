// Package isolar — клиент облака приложения i.Solar (www.tumcapp.com) для инверторов INFINI и др.
//
// API разобран по трафику мобильного приложения (uni-app): POST application/x-www-form-urlencoded,
// ответ {"code":0,"message":"...","data":...}. Вход: user/login (username + MD5 пароля) → token,
// дальше заголовок token. Приложение ещё шлёт подпись vrt (алгоритм неизвестен) — пробуем без неё.
package isolar

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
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
	token                       string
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

func (c *Client) raw(ctx context.Context, method, path string, form url.Values, token string) (*envelope, error) {
	var body io.Reader
	if method == http.MethodPost {
		body = strings.NewReader(form.Encode())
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
	env, err := c.raw(ctx, http.MethodPost, "/user/login", url.Values{"username": {c.username}, "password": {c.passwordMD5}}, "")
	if err != nil {
		return err
	}
	var d struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(env.Data, &d); err != nil || d.Token == "" {
		return &APIError{Code: -1, Message: "вход без токена"}
	}
	c.mu.Lock()
	c.token = d.Token
	c.mu.Unlock()
	return nil
}

// call — запрос с токеном; при ошибке один раз перелогиниваемся и повторяем.
func (c *Client) call(ctx context.Context, method, path string, form url.Values, out any) error {
	c.mu.Lock()
	tok := c.token
	c.mu.Unlock()
	if tok == "" {
		if err := c.Login(ctx); err != nil {
			return err
		}
		c.mu.Lock()
		tok = c.token
		c.mu.Unlock()
	}
	env, err := c.raw(ctx, method, path, form, tok)
	var apiErr *APIError
	if errors.As(err, &apiErr) && apiErr.Code != -1 {
		if lerr := c.Login(ctx); lerr != nil {
			return lerr
		}
		c.mu.Lock()
		tok = c.token
		c.mu.Unlock()
		env, err = c.raw(ctx, method, path, form, tok)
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
	return out, c.call(ctx, http.MethodPost, "/userGroup/pages", url.Values{}, &out)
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
	err := c.call(ctx, http.MethodPost, "/deviceUser/getMyDevice", url.Values{"openPage": {"1"}, "pageNum": {"1"}, "pageSize": {"100"}, "groupId": {"0"}}, &out)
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
	return &out, c.call(ctx, http.MethodPost, "/realData/getRealByDeviceSn", url.Values{"deviceSn": {sn}}, &out)
}

// EnergyToday — выработка за сегодня по часам (h00..h23, кВт·ч), сумма.
func (c *Client) EnergyToday(ctx context.Context, groupID int64) (float64, error) {
	var out map[string]any
	if err := c.call(ctx, http.MethodPost, "/deviceData/chart/getMyEnergyHour", url.Values{"groupId": {strconv.FormatInt(groupID, 10)}}, &out); err != nil {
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
	err := c.call(ctx, http.MethodPost, "/deviceData/chart/getMyTotal", url.Values{"groupId": {strconv.FormatInt(groupID, 10)}}, &out)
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
