package services

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"ata-energo/pkg/emsgw"

	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"
)

// EMSService — фоновый опрос EMS-шлюзов (через туннель FRP) и их начальная настройка из .env.
type EMSService struct {
	pool     *pgxpool.Pool
	log      *zap.Logger
	interval time.Duration
}

func NewEMSService(pool *pgxpool.Pool, log *zap.Logger, interval time.Duration) *EMSService {
	if interval < 15*time.Second {
		interval = 60 * time.Second
	}
	return &EMSService{pool: pool, log: log, interval: interval}
}

// RefreshEMSGateway опрашивает один шлюз и сохраняет состояние. Возвращает ошибку связи (если была).
func RefreshEMSGateway(ctx context.Context, pool *pgxpool.Pool, id int64, baseURL string) error {
	reqCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	client := emsgw.New(baseURL)
	st, err := client.Status(reqCtx)
	if err == nil {
		// текущие мощности и SOC — для плитки на «Обзоре»; без них состояние всё равно сохраняем
		st.Live, _ = client.Live(reqCtx)
	}
	if err != nil {
		msg := err.Error()
		if len(msg) > 300 {
			msg = msg[:300]
		}
		_, dbErr := pool.Exec(ctx, `UPDATE ems_gateways SET online=false, last_error=$2, updated_at=now() WHERE id=$1`, id, msg)
		if dbErr != nil {
			return dbErr
		}
		return err
	}
	raw, _ := json.Marshal(st)
	_, dbErr := pool.Exec(ctx, `UPDATE ems_gateways SET online=true, last_seen_at=now(), last_error='', status=$2::jsonb, updated_at=now() WHERE id=$1`, id, raw)
	return dbErr
}

// PollAll — один проход по активным шлюзам.
func (s *EMSService) PollAll(ctx context.Context) {
	rows, err := s.pool.Query(ctx, `SELECT id, base_url FROM ems_gateways WHERE is_active ORDER BY id`)
	if err != nil {
		s.log.Warn("EMS: список шлюзов", zap.Error(err))
		return
	}
	type gw struct {
		id  int64
		url string
	}
	var list []gw
	for rows.Next() {
		var g gw
		if rows.Scan(&g.id, &g.url) == nil {
			list = append(list, g)
		}
	}
	rows.Close()
	for _, g := range list {
		if err := RefreshEMSGateway(ctx, s.pool, g.id, g.url); err != nil {
			s.log.Debug("EMS: шлюз не ответил", zap.Int64("id", g.id), zap.Error(err))
		}
	}
}

// Run — опрос по интервалу до ctx.Done().
func (s *EMSService) Run(ctx context.Context) {
	s.log.Info("EMS: опрос шлюзов запущен", zap.Duration("interval", s.interval))
	t := time.NewTicker(s.interval)
	defer t.Stop()
	for {
		s.PollAll(ctx)
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// EnsureEnvGateway создаёт шлюз из .env один раз (если шлюза с таким адресом ещё нет).
func (s *EMSService) EnsureEnvGateway(ctx context.Context, name, baseURL, uiURL string) error {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if baseURL == "" {
		return nil
	}
	if !emsgw.ValidBaseURL(baseURL) {
		s.log.Warn("EMS: неверный EMS_GATEWAY_URL", zap.String("url", baseURL))
		return nil
	}
	if strings.TrimSpace(name) == "" {
		name = "EMS-шлюз"
	}
	tag, err := s.pool.Exec(ctx, `INSERT INTO ems_gateways(name, base_url, ui_url) VALUES($1,$2,$3) ON CONFLICT (base_url) DO NOTHING`,
		strings.TrimSpace(name), baseURL, strings.TrimSpace(uiURL))
	if err == nil && tag.RowsAffected() > 0 {
		s.log.Info("EMS: шлюз добавлен из .env", zap.String("name", name))
	}
	return err
}
