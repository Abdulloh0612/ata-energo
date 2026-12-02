package api

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"strconv"
	"time"

	"ata-energo/middleware"
	"ata-energo/pkg/wattseek"
	"ata-energo/services"
	"ata-energo/types"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// wattSeek — сервис облака WattSeek для плиток и итогов (задаётся в RegisterWattSeek).
var wattSeek *services.WattSeekService

// RegisterWattSeek — аккаунты WattSeek (только admin):
//
//	POST  /wattseek/accounts            {name, username, password}  пароль сразу хешируется в MD5
//	PATCH /wattseek/accounts/{id}
//	POST  /wattseek/accounts/{id}/test  вход + число станций
func RegisterWattSeek(router fiber.Router, s *services.WattSeekService) {
	wattSeek = s
	accounts := router.Group("/wattseek/accounts", middleware.AdminOnly())
	save := func(c *fiber.Ctx, id int64) error {
		var w types.VendorAccountWrite
		if err := json.Unmarshal(c.Body(), &w); err != nil {
			return detail(c, fiber.StatusBadRequest, "Некорректные данные.")
		}
		a, err := s.SaveAccount(c.UserContext(), id, w)
		if err != nil {
			return fail(c, err)
		}
		status := fiber.StatusOK
		if id == 0 {
			status = fiber.StatusCreated
		}
		return c.Status(status).JSON(a)
	}
	// @Summary Подключить аккаунт WattSeek
	// @Tags WattSeek
	// @Security BearerAuth
	// @Router /wattseek/accounts [post]
	accounts.Post("", func(c *fiber.Ctx) error { return save(c, 0) })
	// @Summary Изменить аккаунт WattSeek
	// @Tags WattSeek
	// @Security BearerAuth
	// @Router /wattseek/accounts/{id} [patch]
	accounts.Patch("/:id", func(c *fiber.Ctx) error {
		id, err := strconv.ParseInt(c.Params("id"), 10, 64)
		if err != nil {
			return fiber.ErrNotFound
		}
		return save(c, id)
	})
	// @Summary Проверить вход в WattSeek
	// @Tags WattSeek
	// @Security BearerAuth
	// @Router /wattseek/accounts/{id}/test [post]
	accounts.Post("/:id/test", func(c *fiber.Ctx) error {
		id, err := strconv.ParseInt(c.Params("id"), 10, 64)
		if err != nil {
			return fiber.ErrNotFound
		}
		ctx, cancel := context.WithTimeout(c.UserContext(), 30*time.Second)
		defer cancel()
		n, err := s.TestAccount(ctx, id)
		if err != nil {
			var apiErr *wattseek.APIError
			if errors.As(err, &apiErr) {
				return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{"ok": false, "code": apiErr.Code, "detail": "WattSeek ответил: " + apiErr.Message})
			}
			return fail(c, err)
		}
		return c.JSON(fiber.Map{"ok": true, "plants": n})
	})
}

// wattSeekLive — текущие мощности станции WattSeek (Вт). Знаки по флагам направлений:
// battery2Inv — разряд (батарея → инвертор), иначе заряд; сеть — всегда покупка (ни один объект не продаёт).
func wattSeekLive(ctx context.Context, account int64, external string) (siteLive, error) {
	item := siteLive{}
	if wattSeek == nil {
		return item, errors.New("WattSeek выключен")
	}
	_, cl, err := wattSeek.Account(ctx, account)
	if err != nil {
		return item, err
	}
	f, err := cl.Flow(ctx, external)
	if err != nil {
		return item, err
	}
	abs := func(p *float64) *float64 {
		if p == nil {
			return nil
		}
		v := math.Abs(*p)
		return &v
	}
	item.PVW, item.LoadW, item.GridW = abs(f.PVPower), abs(f.LoadPower), abs(f.GridPower)
	if f.BatteryPower != nil {
		v := math.Abs(*f.BatteryPower)
		if f.Battery2Inv != nil && *f.Battery2Inv {
			v = -v
		}
		item.BatteryW = &v
	}
	item.SOC = f.SOC
	item.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	return item, nil
}

// wattSeekEnergy — выработка станции: сегодня/месяц/год/всего отдаёт облако, неделю считаем по снимкам «всего».
func wattSeekEnergy(ctx context.Context, pool *pgxpool.Pool, siteID string, account int64, external string, now time.Time) (sitePeriods, error) {
	if wattSeek == nil {
		return sitePeriods{}, errors.New("WattSeek выключен")
	}
	_, cl, err := wattSeek.Account(ctx, account)
	if err != nil {
		return sitePeriods{}, err
	}
	g, err := cl.Generation(ctx, external)
	if err != nil {
		return sitePeriods{}, err
	}
	_, _ = pool.Exec(ctx, `INSERT INTO provider_energy_snapshots(site_id,day,total_kwh) VALUES ($1,$2,$3)
		ON CONFLICT (site_id,day) DO UPDATE SET total_kwh=GREATEST(provider_energy_snapshots.total_kwh,EXCLUDED.total_kwh)`, siteID, now.Format("2006-01-02"), g.Total)
	// неделя: точно — «всего» минус снимок на конец дня перед понедельником; пока такого снимка нет —
	// оценка снизу: прирост «всего» с первого снимка этой недели плюс сегодня
	weekStart := startOfWeek(now)
	week := g.Day
	var base, first *float64
	_ = pool.QueryRow(ctx, `SELECT total_kwh FROM provider_energy_snapshots WHERE site_id=$1 AND day<$2 ORDER BY day DESC LIMIT 1`, siteID, weekStart.Format("2006-01-02")).Scan(&base)
	if base != nil {
		week = math.Max(g.Total-*base, g.Day)
	} else if pool.QueryRow(ctx, `SELECT total_kwh FROM provider_energy_snapshots WHERE site_id=$1 AND day>=$2 ORDER BY day LIMIT 1`, siteID, weekStart.Format("2006-01-02")).Scan(&first) == nil && first != nil {
		week = math.Max(g.Total-*first+g.Day, g.Day)
	}
	week = math.Min(week, g.Total) // неделя не может быть больше «всего»
	return sitePeriods{g.Day, week, g.Month, g.Year, g.Total}, nil
}
