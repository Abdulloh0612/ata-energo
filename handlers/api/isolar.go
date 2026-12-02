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

// iSolarEnergy — выработка станции, кВт·ч: сумма по инверторам группы (данные по серийнику — «за аккаунт»
// облако отдаёт одинаковое число для всех станций). Неделю облако не отдаёт — по снимкам «всего».
func iSolarEnergy(ctx context.Context, pool *pgxpool.Pool, siteID string, account int64, external string, now time.Time) (today, week, month, year, total float64, err error) {
	if iSolar == nil {
		return 0, 0, 0, 0, 0, errors.New("i.Solar выключен")
	}
	cl, sns, err := iSolar.GroupDevices(ctx, account, external)
	if err != nil {
		return
	}
	cloudNow := now.In(time.FixedZone("UTC+8", 8*3600)) // сутки в облаке — по китайскому времени
	// неделя — сумма дней с понедельника; если неделя началась в прошлом месяце, те дни не видны (оценка снизу)
	weekFrom := 1
	if ws := startOfWeek(cloudNow); ws.Month() == cloudNow.Month() {
		weekFrom = ws.Day()
	}
	for _, sn := range sns {
		t, w, m, y, tot, derr := cl.DeviceEnergy(ctx, sn, cloudNow, weekFrom)
		if derr != nil {
			return 0, 0, 0, 0, 0, derr
		}
		today, week, month, year, total = today+t, week+w, month+m, year+y, total+tot
	}
	_, _ = pool.Exec(ctx, `INSERT INTO provider_energy_snapshots(site_id,day,total_kwh) VALUES ($1,$2,$3)
		ON CONFLICT (site_id,day) DO UPDATE SET total_kwh=EXCLUDED.total_kwh`, siteID, now.Format("2006-01-02"), total)
	return
}
