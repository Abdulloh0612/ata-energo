// Package wattseek — клиент облака WattSeek (MAXHUB, solar-eur.maxhub.com) по API мобильного приложения.
//
// Разобрано по трафику приложения WattSeek (iOS 1.4.127): JSON, ответ {"code":"000200","msg","data"}.
// Вход: POST /api/app/account/login/by/password {username, password = MD5(пароль)} → data.token,
// дальше заголовок x-auth-token. Капчу приложение при входе не передаёт (веб-сайт — требует GeeTest).
package wattseek

import (
	"bytes"
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

const BaseURL = "https://solar-eur.maxhub.com/api/app"

const codeOK = "000200"

// HashPassword — MD5 пароля (так его шлёт приложение).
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

type APIError struct {
	HTTP    int
	Code    string
	Message string
}

func (e *APIError) Error() string { return fmt.Sprintf("WattSeek: code=%s %s", e.Code, e.Message) }

type envelope struct {
	Code string          `json:"code"`
	Msg  string          `json:"msg"`
	Data json.RawMessage `json:"data"`
}

func (c *Client) raw(ctx context.Context, method, path string, query url.Values, body any, token string) (*envelope, error) {
	u := c.base + path
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, u, rd)
	if err != nil {
		return nil, err
	}
	// заголовки как у приложения
	req.Header.Set("Accept", "application/json, text/plain, */*")
	req.Header.Set("appname", "wattseek")
	req.Header.Set("user-access-type", "INDIVIDUAL")
	req.Header.Set("x-org-id", "")
	req.Header.Set("x-app-version", "1.4.127")
	req.Header.Set("x-locale", "en-US")
	req.Header.Set("x-auth-token", token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("WattSeek: %s: ошибка соединения", path)
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, err
	}
	var env envelope
	if err := json.Unmarshal(b, &env); err != nil {
		return nil, &APIError{HTTP: resp.StatusCode, Code: "invalid_json", Message: "ответ не JSON"}
	}
	if resp.StatusCode >= 400 || env.Code != codeOK {
		return &env, &APIError{HTTP: resp.StatusCode, Code: env.Code, Message: env.Msg}
	}
	return &env, nil
}

// Login — вход по логину и MD5 пароля; токен хранится в клиенте.
func (c *Client) Login(ctx context.Context) error {
	env, err := c.raw(ctx, http.MethodPost, "/account/login/by/password", nil,
		map[string]string{"username": c.username, "password": c.passwordMD5}, "")
	if err != nil {
		return err
	}
	var d struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(env.Data, &d); err != nil || d.Token == "" {
		return &APIError{Code: "no_token", Message: "вход без токена"}
	}
	c.mu.Lock()
	c.token = d.Token
	c.mu.Unlock()
	return nil
}

// call — запрос с токеном; при ошибке один раз перелогиниваемся и повторяем.
func (c *Client) call(ctx context.Context, method, path string, query url.Values, body, out any) error {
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
	env, err := c.raw(ctx, method, path, query, body, tok)
	var apiErr *APIError
	if errors.As(err, &apiErr) && apiErr.Code != "invalid_json" {
		if lerr := c.Login(ctx); lerr != nil {
			return lerr
		}
		c.mu.Lock()
		tok = c.token
		c.mu.Unlock()
		env, err = c.raw(ctx, method, path, query, body, tok)
	}
	if err != nil {
		return err
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(env.Data, out)
}

type Plant struct {
	PlantID           string `json:"plantId"`
	PlantName         string `json:"plantName"`
	Address           string `json:"address"`
	Location          string `json:"location"`
	Capacity          string `json:"capacity"`
	PlantType         string `json:"plantType"`
	PlantSystemType   string `json:"plantSystemType"`
	PlantConnectState string `json:"plantConnectState"`
	PlantAlarmState   string `json:"plantAlarmState"`
	CreateTime        string `json:"createTime"`
}

// Plants — станции аккаунта.
func (c *Client) Plants(ctx context.Context) ([]Plant, error) {
	plants := []Plant{}
	seen := make(map[string]bool)
	for page := 1; page <= 500; page++ {
		var reply struct {
			Data  []Plant `json:"data"`
			Pages int     `json:"pages"`
			Total int     `json:"total"`
		}
		query := url.Values{"current": {fmt.Sprint(page)}, "pageSize": {"99"}}
		if err := c.call(ctx, http.MethodGet, "/plant/page", query, nil, &reply); err != nil {
			return nil, err
		}
		for _, plant := range reply.Data {
			if strings.TrimSpace(plant.PlantID) == "" || seen[plant.PlantID] {
				return nil, errors.New("WattSeek вернул повторяющуюся или некорректную станцию")
			}
			seen[plant.PlantID] = true
			plants = append(plants, plant)
		}
		if page >= reply.Pages {
			if len(plants) < reply.Total {
				return nil, errors.New("WattSeek вернул неполный каталог")
			}
			return plants, nil
		}
	}
	return nil, errors.New("превышен предел страниц каталога WattSeek")
}

func (c *Client) PlantTimezone(ctx context.Context, plantID string) (string, error) {
	var out struct {
		Timezone string `json:"timezoneId"`
	}
	err := c.call(ctx, http.MethodGet, "/plant/"+url.PathEscape(plantID), nil, nil, &out)
	return out.Timezone, err
}

// Flow — текущие мощности станции (Вт) и SOC; флаги направлений: grid2Inv — покупка, battery2Inv — разряд.
type Flow struct {
	GridPower    *float64 `json:"gridPower"`
	Grid2Inv     *bool    `json:"grid2Inv"`
	PVPower      *float64 `json:"pvPower"`
	LoadPower    *float64 `json:"loadPower"`
	BatteryPower *float64 `json:"batteryPower"`
	Battery2Inv  *bool    `json:"battery2Inv"`
	SOC          *float64 `json:"realTimeSOC"`
}

func (c *Client) Flow(ctx context.Context, plantID string) (*Flow, error) {
	var out Flow
	return &out, c.call(ctx, http.MethodGet, "/statistic/realtime/plant/"+url.PathEscape(plantID)+"/flow/v2", nil, nil, &out)
}

// Generation — выработка солнца, кВт·ч: сегодня, месяц, год, всего.
type Generation struct {
	Power float64 `json:"generationPower"`
	Day   float64 `json:"generationDay"`
	Month float64 `json:"generationMonth"`
	Year  float64 `json:"generationYear"`
	Total float64 `json:"generationTotal"`
}

func (c *Client) Generation(ctx context.Context, plantID string) (*Generation, error) {
	var out Generation
	return &out, c.call(ctx, http.MethodGet, "/statistic/realtime/plant/"+url.PathEscape(plantID)+"/generator", nil, nil, &out)
}
