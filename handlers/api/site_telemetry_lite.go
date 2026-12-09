package api

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// liteCloudTelemetry — живые потоки для облаков без детальной телеметрии (WattSeek, i.Solar) в формате
// страницы объекта (как у Deye): flow + выработка «сегодня/всего» в summary. Не наш провайдер — handled=false.
func liteCloudTelemetry(c *fiber.Ctx, pool *pgxpool.Pool) (handled bool, err error) {
	if strings.HasPrefix(c.Params("id"), "ems") {
		return true, emsTelemetry(c, pool)
	}
	id, perr := strconv.ParseInt(strings.TrimPrefix(c.Params("id"), "s"), 10, 64)
	if perr != nil || !strings.HasPrefix(c.Params("id"), "s") {
		return false, nil
	}
	var provider, external string
	var account int64
	var capacity *float64
	qerr := pool.QueryRow(c.UserContext(), `SELECT s.provider_code,s.credential_id,s.external_id,s.installed_capacity_kwp
		FROM provider_sites s JOIN vendor_accounts a ON a.id=s.credential_id JOIN providers p ON p.code=s.provider_code
		WHERE s.id=$1 AND s.provider_code IN ('wattseek','isolar') AND NOT s.archived AND a.is_active AND p.enabled`, id).Scan(&provider, &account, &external, &capacity)
	if errors.Is(qerr, pgx.ErrNoRows) {
		return false, nil
	}
	if qerr != nil {
		return true, qerr
	}
	ctx, cancel := context.WithTimeout(c.UserContext(), 40*time.Second)
	defer cancel()
	var live siteLive
	var lerr error
	if provider == "wattseek" {
		live, lerr = wattSeekLive(ctx, account, external)
	} else {
		live, lerr = iSolarLive(ctx, account, external)
	}
	if lerr != nil {
		return true, fiber.NewError(fiber.StatusBadGateway, map[string]string{"wattseek": "WattSeek", "isolar": "i.Solar"}[provider]+" не отдал текущие данные")
	}
	warnings := []string{}
	zone, zerr := time.LoadLocation("Asia/Bishkek")
	if zerr != nil {
		zone = time.UTC
	}
	now := time.Now().In(zone)
	var summary fiber.Map
	siteID := "s" + strconv.FormatInt(id, 10)
	var p sitePeriods
	var eerr error
	var consumption *float64
	if provider == "wattseek" {
		var usage sync.WaitGroup
		usage.Go(func() {
			usageCtx, cancel := context.WithTimeout(ctx, 7*time.Second)
			defer cancel()
			_, client, err := wattSeek.Account(usageCtx, account)
			if err == nil {
				if total, err := client.TotalConsumption(usageCtx, external); err == nil {
					consumption = total
				}
			}
		})
		p, eerr = wattSeekEnergy(ctx, pool, siteID, account, external, now)
		usage.Wait()
	} else {
		p.Today, p.Week, p.Month, p.Year, p.Total, eerr = iSolarEnergy(ctx, pool, siteID, account, external, now)
	}
	if eerr == nil {
		summary = fiber.Map{"production": p.Total, "consumption": consumption, "daily": p.Today, "weather": nil}
	} else {
		warnings = append(warnings, "Не удалось получить выработку")
		if consumption != nil {
			summary = fiber.Map{"production": nil, "consumption": consumption, "daily": nil, "weather": nil}
		}
	}
	section := func(v *float64) fiber.Map {
		if v == nil {
			return nil
		}
		return fiber.Map{"power": *v}
	}
	// батарея: + заряд / − разряд — как ждёт страница объекта
	battery := fiber.Map{}
	if live.BatteryW != nil {
		battery["power"] = *live.BatteryW
	}
	if live.SOC != nil {
		battery["soc"] = *live.SOC
	}
	flow := fiber.Map{"pv": []any{section(live.PVW)}, "grid": section(live.GridW), "load": section(live.LoadW),
		"inverter": section(live.LoadW), "battery": battery, "modem": ""}
	if live.PVW == nil {
		flow["pv"] = nil
	}
	updated := strconv.FormatInt(time.Now().Unix(), 10)
	return true, c.JSON(fiber.Map{
		"station":       fiber.Map{"installedCapacity": capacity},
		"latest":        fiber.Map{"lastUpdateTime": updated, "batterySOC": live.SOC},
		"flow":          flow,
		"inverter_flow": nil,
		"devices":       []any{},
		"readings":      []any{},
		"warnings":      warnings,
		"summary":       summary,
		"lite":          true,
	})
}

// emsTelemetry — школа (EMS-шлюз, id «ems1»): последнее состояние, которое фоновый опрос (раз в минуту)
// сохранил в ems_gateways.status.live, в формате страницы объекта. PCS: + разряд / − заряд;
// заряд от сети модулями OBC идёт из сети в батарею — как на плитке «Обзора».
func emsTelemetry(c *fiber.Ctx, pool *pgxpool.Pool) error {
	id, perr := strconv.ParseInt(strings.TrimPrefix(c.Params("id"), "ems"), 10, 64)
	if perr != nil {
		return fiber.ErrNotFound
	}
	var raw []byte
	var online bool
	var seen *time.Time
	qerr := pool.QueryRow(c.UserContext(), `SELECT coalesce(status->'live','null'::jsonb),online,last_seen_at FROM ems_gateways WHERE id=$1 AND is_active`, id).Scan(&raw, &online, &seen)
	if errors.Is(qerr, pgx.ErrNoRows) {
		return fiber.ErrNotFound
	}
	if qerr != nil {
		return qerr
	}
	var l struct {
		At    string   `json:"at"`
		SOC   *float64 `json:"soc"`
		PV    *float64 `json:"pv_kw"`
		Load  *float64 `json:"load_kw"`
		Grid  *float64 `json:"grid_kw"`
		PCS   *float64 `json:"pcs_kw"`
		OBC   *float64 `json:"obc_kw"`
	}
	warnings := []string{}
	if string(raw) == "null" || json.Unmarshal(raw, &l) != nil {
		warnings = append(warnings, "Шлюз ещё не прислал данные")
	}
	if !online {
		warnings = append(warnings, "Шлюз школы сейчас не на связи — показаны последние полученные данные")
	}
	val := func(v float64) fiber.Map { return fiber.Map{"power": v * 1000} }
	kw := func(p *float64) float64 {
		if p == nil {
			return 0
		}
		return *p
	}
	flow := fiber.Map{"pv": nil, "grid": nil, "load": nil, "inverter": nil, "battery": fiber.Map{}, "modem": ""}
	if l.PV != nil {
		flow["pv"] = []any{val(*l.PV)}
	}
	if l.Load != nil {
		flow["load"] = val(*l.Load)
		flow["inverter"] = val(*l.Load)
	}
	if l.Grid != nil || l.OBC != nil {
		flow["grid"] = val(kw(l.Grid) + kw(l.OBC))
	}
	battery := fiber.Map{}
	if l.PCS != nil {
		battery["power"] = (-*l.PCS + kw(l.OBC)) * 1000
	}
	if l.SOC != nil {
		battery["soc"] = *l.SOC
	}
	flow["battery"] = battery
	updated := ""
	if t, err := time.Parse(time.RFC3339Nano, l.At); err == nil {
		updated = strconv.FormatInt(t.Unix(), 10)
	} else if seen != nil {
		updated = strconv.FormatInt(seen.Unix(), 10)
	}
	// выработка — из общего кэша итогов «Обзора» (не ждём его пересчёта, если он идёт прямо сейчас)
	var summary fiber.Map
	if genMu.TryLock() {
		if genCached != nil {
			if p, ok := genCached.PerSitePeriods["ems"+strconv.FormatInt(id, 10)]; ok {
				summary = fiber.Map{"production": p.Total, "consumption": nil, "daily": p.Today, "weather": nil}
			}
		}
		genMu.Unlock()
	}
	c.Set("Cache-Control", "no-store")
	return c.JSON(fiber.Map{
		"station":       fiber.Map{"installedCapacity": nil},
		"latest":        fiber.Map{"lastUpdateTime": updated, "batterySOC": l.SOC},
		"flow":          flow,
		"inverter_flow": nil,
		"devices":       []any{},
		"readings":      []any{},
		"warnings":      warnings,
		"summary":       summary,
		"lite":          true,
	})
}
