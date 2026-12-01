package api

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"strconv"
	"time"

	"ata-energo/middleware"
	"ata-energo/pkg/isolar"
	"ata-energo/services"
	"ata-energo/types"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// iSolar — сервис облака i.Solar для плиток и итогов (задаётся в RegisterISolar).
var iSolar *services.ISolarService

// RegisterISolar — аккаунты i.Solar (только admin):
//
//	POST  /isolar/accounts            {name, username, password}  пароль сразу хешируется в MD5
//	PATCH /isolar/accounts/{id}
//	POST  /isolar/accounts/{id}/test  вход + число инверторов (проверка, что облако пускает без подписи vrt)
func RegisterISolar(router fiber.Router, s *services.ISolarService) {
	iSolar = s
	accounts := router.Group("/isolar/accounts", middleware.AdminOnly())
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
	// @Summary Подключить аккаунт i.Solar
	// @Tags i.Solar
	// @Security BearerAuth
	// @Router /isolar/accounts [post]
	accounts.Post("", func(c *fiber.Ctx) error { return save(c, 0) })
	// @Summary Изменить аккаунт i.Solar
	// @Tags i.Solar
	// @Security BearerAuth
	// @Router /isolar/accounts/{id} [patch]
	accounts.Patch("/:id", func(c *fiber.Ctx) error {
		id, err := strconv.ParseInt(c.Params("id"), 10, 64)
		if err != nil {
			return fiber.ErrNotFound
		}
		return save(c, id)
	})
	// @Summary Проверить вход в i.Solar
	// @Tags i.Solar
	// @Security BearerAuth
	// @Router /isolar/accounts/{id}/test [post]
	accounts.Post("/:id/test", func(c *fiber.Ctx) error {
		id, err := strconv.ParseInt(c.Params("id"), 10, 64)
		if err != nil {
			return fiber.ErrNotFound
		}
		ctx, cancel := context.WithTimeout(c.UserContext(), 30*time.Second)
		defer cancel()
		n, err := s.TestAccount(ctx, id)
		if err != nil {
			var apiErr *isolar.APIError
			if errors.As(err, &apiErr) {
				return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{"ok": false, "code": apiErr.Code, "detail": "i.Solar ответил: " + apiErr.Message})
			}
			return fail(c, err)
		}
		return c.JSON(fiber.Map{"ok": true, "devices": n})
	})
}

// iSolarLive — текущие мощности станции i.Solar (сумма по инверторам группы).
func iSolarLive(ctx context.Context, account int64, external string) (siteLive, error) {
	item := siteLive{}
	if iSolar == nil {
		return item, errors.New("i.Solar выключен")
	}
	cl, sns, err := iSolar.GroupDevices(ctx, account, external)
	if err != nil {
		return item, err
	}
	var pv, load, grid, bat, soc float64
	var socN int
	var newest time.Time
	got := 0
	for _, sn := range sns {
		r, err := cl.Real(ctx, sn)
		if err != nil {
			continue
		}
		got++
		pv += float64(r.PV1 + r.PV2)
		load += float64(r.LoadPower)
		grid += float64(r.GridPower)
		bat += float64(r.BatteryVoltage) * float64(r.ChargeCurrent-r.DischargeCurr)
		if r.BatterySOC > 0 {
			soc += float64(r.BatterySOC)
			socN++
		}
		if t := isolar.CloudTime(r.CurrentTime); t.After(newest) {
			newest = t
		}
	}
	if got == 0 {
		return item, errors.New("i.Solar не отдал данные инверторов")
	}
	r1 := func(v float64) *float64 { v = math.Round(v); return &v }
	item.PVW, item.LoadW, item.GridW, item.BatteryW = r1(pv), r1(load), r1(grid), r1(bat)
	if socN > 0 {
		s := soc / float64(socN)
		item.SOC = &s
	}
	if !newest.IsZero() {
		item.UpdatedAt = newest.Format(time.RFC3339)
	}
	return item, nil
}

// iSolarEnergy — выработка станции: сегодня и за всё время (кВт·ч). Неделю/месяц/год облако не отдаёт —
// их считаем по ежедневным снимкам «всего» (provider_energy_snapshots), которые пишем здесь же.
func iSolarEnergy(ctx context.Context, pool *pgxpool.Pool, siteID string, account int64, external string, now time.Time) (today, week, month, year, total float64, err error) {
	if iSolar == nil {
		return 0, 0, 0, 0, 0, errors.New("i.Solar выключен")
	}
	_, cl, err := iSolar.Account(ctx, account)
	if err != nil {
		return
	}
	gid, _ := strconv.ParseInt(external, 10, 64)
	if today, err = cl.EnergyToday(ctx, gid); err != nil {
		return
	}
	if total, err = cl.EnergyTotal(ctx, gid); err != nil {
		return
	}
	day := now.Format("2006-01-02")
	_, _ = pool.Exec(ctx, `INSERT INTO provider_energy_snapshots(site_id,day,total_kwh) VALUES ($1,$2,$3)
		ON CONFLICT (site_id,day) DO UPDATE SET total_kwh=GREATEST(provider_energy_snapshots.total_kwh,EXCLUDED.total_kwh)`, siteID, day, total)
	// дата создания станции в самом i.Solar (createTime группы, время облака UTC+8)
	var created *time.Time
	if groups, gerr := cl.Groups(ctx); gerr == nil {
		for _, g := range groups {
			if g.ID == gid {
				if t := isolar.CloudTime(g.CreateTime); !t.IsZero() {
					created = &t
				}
			}
		}
	}
	since := func(start time.Time) float64 {
		// база — снимок на конец дня перед началом периода; нет — значит, станция в облаке появилась позже
		var base *float64
		_ = pool.QueryRow(ctx, `SELECT total_kwh FROM provider_energy_snapshots WHERE site_id=$1 AND day<$2 ORDER BY day DESC LIMIT 1`, siteID, start.Format("2006-01-02")).Scan(&base)
		if base != nil {
			return math.Max(total-*base, today)
		}
		var first *float64
		_ = pool.QueryRow(ctx, `SELECT total_kwh FROM provider_energy_snapshots WHERE site_id=$1 ORDER BY day LIMIT 1`, siteID).Scan(&first)
		if created != nil && !created.Before(start) {
			return total
		}
		if first != nil {
			// оценка снизу: с первого снимка + сегодня
			return math.Max(total-*first+today, today)
		}
		return today
	}
	zone := now.Location()
	week = since(startOfWeek(now))
	month = since(time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, zone))
	// станции i.Solar подключены в 2026 году — до начала года снимков нет, весь «итог» относится к этому году
	year = since(time.Date(now.Year(), 1, 1, 0, 0, 0, 0, zone))
	if year < total && created != nil && created.Year() == now.Year() {
		year = total
	}
	return
}
