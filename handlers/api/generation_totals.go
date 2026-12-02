package api

import (
	"context"
	"errors"
	"log"
	"math"
	"strconv"
	"sync"
	"time"

	"ata-energo/middleware"
	"ata-energo/pkg/deye"
	"ata-energo/pkg/emsgw"
	"ata-energo/services"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Выработка всех облачных объектов (Deye + ValueClouds) за сегодня, неделю (с понедельника), месяц,
// год и всё время — для «Обзора». Периоды календарные, по времени Бишкека. Облака опрашиваются
// не чаще раза в 10 минут на весь сервер.

type generationTotals struct {
	DeyePower map[int64]float64  `json:"deye_power_w"`
	Daily     map[string]float64 `json:"daily_kwh"`
	Today     float64            `json:"today_kwh"`
	Week      float64            `json:"week_kwh"`
	Month     float64            `json:"month_kwh"`
	Year      float64            `json:"year_kwh"`
	Total     float64            `json:"total_kwh"`
	Sites     int                `json:"sites"`
	PerSite   map[string]float64 `json:"per_site"` // выработка за всё время по объектам: s468, ems1 …
	// по объектам и периодам — для личного кабинета клиента
	PerSitePeriods map[string]sitePeriods `json:"per_site_periods"`
	Failed         []string               `json:"failed"` // объекты, по которым облако не ответило (в суммы не вошли)
	FetchedAt      string                 `json:"fetched_at"`
}

// stationEnergy — выработка станции, кВт·ч: по дням (2006-01-02), месяцам (2006-01), годам (2006).
type stationEnergy struct {
	days, months, years map[string]float64
	power               map[int64]float64
}

// sitePeriods — выработка одного объекта по периодам, кВт·ч.
type sitePeriods struct {
	Today float64 `json:"today_kwh"`
	Week  float64 `json:"week_kwh"`
	Month float64 `json:"month_kwh"`
	Year  float64 `json:"year_kwh"`
	Total float64 `json:"total_kwh"`
}

// add — учесть объект в общих итогах и в разбивке по объектам.
func (out *generationTotals) add(id string, p sitePeriods) {
	out.Sites++
	out.Today += p.Today
	out.Week += p.Week
	out.Month += p.Month
	out.Year += p.Year
	out.Total += p.Total
	r := func(v float64) float64 { return math.Round(v*10) / 10 }
	out.PerSite[id] = r(p.Total)
	out.PerSitePeriods[id] = sitePeriods{r(p.Today), r(p.Week), r(p.Month), r(p.Year), r(p.Total)}
}

func newStationEnergy() stationEnergy {
	return stationEnergy{power: map[int64]float64{}, days: map[string]float64{}, months: map[string]float64{}, years: map[string]float64{}}
}

// Кэш итогов общий на сервер (облака опрашиваются не чаще раза в 10 минут) — им пользуются и «Обзор», и кабинет клиента.
var (
	genMu     sync.Mutex
	genCached *generationTotals
	genAt     time.Time
)

func cachedGenerationTotals(pool *pgxpool.Pool, dy *services.DeyeService, vc *services.ValueCloudsService) (*generationTotals, error) {
	genMu.Lock()
	defer genMu.Unlock()
	if genCached == nil || time.Since(genAt) > 10*time.Minute {
		ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
		t, err := collectGenerationTotals(ctx, pool, dy, vc)
		cancel()
		if err != nil && genCached == nil {
			return nil, err
		}
		if err == nil {
			genCached, genAt = t, time.Now()
		}
	}
	return genCached, nil
}

func registerGenerationTotals(router fiber.Router, pool *pgxpool.Pool, dy *services.DeyeService, vc *services.ValueCloudsService) {
	// @Summary Выработка всех объектов: сегодня, неделя, месяц, год, всё время (кВт·ч)
	// @Tags CRM
	// @Security BearerAuth
	// @Success 200 {object} map[string]interface{}
	// @Router /crm/generation/totals [get]
	router.Get("/generation/totals", middleware.StaffOnly(), func(c *fiber.Ctx) error {
		t, err := cachedGenerationTotals(pool, dy, vc)
		if err != nil {
			return err
		}
		c.Set("Cache-Control", "no-store")
		if !middleware.GetUser(c).CanViewData("sites") {
			summary := *t
			summary.PerSite, summary.PerSitePeriods, summary.Failed = nil, nil, []string{}
			return c.JSON(summary)
		}
		return c.JSON(t)
	})
}

func collectGenerationTotals(ctx context.Context, pool *pgxpool.Pool, dy *services.DeyeService, vc *services.ValueCloudsService) (*generationTotals, error) {
	rows, err := pool.Query(ctx, `SELECT 's'||s.id::text,coalesce(nullif(s.name,''),'s'||s.id::text),s.provider_code,s.credential_id,s.external_id
		FROM provider_sites s JOIN vendor_accounts a ON a.id=s.credential_id JOIN providers p ON p.code=s.provider_code
		WHERE NOT s.archived AND a.is_active AND p.enabled AND s.provider_code IN ('deye','valueclouds','isolar','wattseek') ORDER BY s.id`)
	if err != nil {
		return nil, err
	}
	type target struct {
		id, name, provider, external string
		account                      int64
	}
	var targets []target
	for rows.Next() {
		var t target
		if err := rows.Scan(&t.id, &t.name, &t.provider, &t.account, &t.external); err != nil {
			rows.Close()
			return nil, err
		}
		targets = append(targets, t)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	zone, err := time.LoadLocation("Asia/Bishkek")
	if err != nil {
		zone = time.FixedZone("UTC+6", 6*3600)
	}
	now := time.Now().In(zone)
	results := make([]stationEnergy, len(targets))
	errs := make([]error, len(targets))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 4)
	for i, t := range targets {
		if t.provider == "isolar" || t.provider == "wattseek" {
			continue // считается отдельно ниже: облако отдаёт только «сегодня» и «всего»
		}
		wg.Add(1)
		go func(i int, t target) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			switch t.provider {
			case "deye":
				results[i], errs[i] = deyeEnergy(ctx, dy, t.account, t.external, now)
			case "valueclouds":
				results[i], errs[i] = valueCloudsEnergy(ctx, vc, t.account, t.external, now)
			}
		}(i, t)
	}
	wg.Wait()

	out := &generationTotals{DeyePower: map[int64]float64{}, Daily: map[string]float64{}, Failed: []string{}, PerSite: map[string]float64{}, PerSitePeriods: map[string]sitePeriods{}, FetchedAt: time.Now().UTC().Format(time.RFC3339)}
	today := now.Format("2006-01-02")
	weekStart := startOfWeek(now)
	month, year := now.Format("2006-01"), now.Format("2006")
	for i, r := range results {
		if targets[i].provider == "wattseek" {
			t := targets[i]
			p, err := wattSeekEnergy(ctx, pool, t.id, t.account, t.external, now)
			if err != nil {
				log.Printf("generation totals: %s (wattseek): %v", t.id, err)
				out.Failed = append(out.Failed, t.name)
				continue
			}
			out.add(t.id, p)
			continue
		}
		if targets[i].provider == "isolar" {
			t := targets[i]
			today, week, month, year, total, err := iSolarEnergy(ctx, pool, t.id, t.account, t.external, now)
			if err != nil {
				log.Printf("generation totals: %s (isolar): %v", t.id, err)
				out.Failed = append(out.Failed, t.name)
				continue
			}
			out.add(t.id, sitePeriods{today, week, month, year, total})
			if today > 0 {
				out.Daily[now.Format("2006-01-02")] += today
			}
			continue
		}
		if errs[i] != nil {
			log.Printf("generation totals: %s (%s): %v", targets[i].id, targets[i].provider, errs[i])
			out.Failed = append(out.Failed, targets[i].name)
			continue
		}
		var wk float64
		for d := weekStart; !d.After(now); d = d.AddDate(0, 0, 1) {
			wk += r.days[d.Format("2006-01-02")]
		}
		// месяц: по дням (свежее, чем месячная сводка); если дней нет — месячное значение
		var m float64
		for k, v := range r.days {
			if k[:7] == month {
				m += v
			}
		}
		if m == 0 {
			m = r.months[month]
		}
		var y float64
		for k, v := range r.months {
			if k[:4] == year {
				y += v
			}
		}
		y = math.Max(math.Max(y, r.years[year]), m)
		var all float64
		for _, v := range r.years {
			all += v
		}
		for at, watts := range r.power {
			out.DeyePower[at] += watts
		}
		for date, value := range r.days {
			if date >= now.AddDate(0, 0, -29).Format("2006-01-02") && date <= today {
				out.Daily[date] += value
			}
		}
		out.add(targets[i].id, sitePeriods{r.days[today], wk, m, y, math.Max(all, y)})
	}
	// EMS-шлюзы (школа): выработку солнца считаем по истории мощности yc-61-13 на самом шлюзе
	addEMSGeneration(ctx, pool, now, out)
	for _, p := range []*float64{&out.Today, &out.Week, &out.Month, &out.Year, &out.Total} {
		*p = math.Round(*p*10) / 10
	}
	return out, nil
}

func startOfWeek(now time.Time) time.Time {
	offset := (int(now.Weekday()) + 6) % 7 // понедельник = 0
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).AddDate(0, 0, -offset)
}

func deyeEnergy(ctx context.Context, dy *services.DeyeService, account int64, external string, now time.Time) (stationEnergy, error) {
	e := newStationEnergy()
	if dy == nil {
		return e, errors.New("Deye Cloud выключен")
	}
	stationID, err := strconv.ParseInt(external, 10, 64)
	if err != nil {
		return e, err
	}
	_, client, err := dy.Account(ctx, account)
	if err != nil {
		return e, err
	}
	zone := now.Location()
	monthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, zone)
	add := func(items []deye.StationDataItem, into map[string]float64, layout string) {
		for _, it := range items {
			if it.GenerationValue == nil || it.Year == nil {
				continue
			}
			// Deye ставит 0 в месяц/день у годовых и месячных строк — иначе time.Date уедет в прошлый год
			m, d := 1, 1
			if it.Month != nil && *it.Month > 0 {
				m = *it.Month
			}
			if it.Day != nil && *it.Day > 0 {
				d = *it.Day
			}
			into[time.Date(*it.Year, time.Month(m), d, 0, 0, 0, 0, zone).Format(layout)] += *it.GenerationValue
		}
	}
	// Дневная статистика станции (granularity 2/3) у наших станций Deye пустая, поэтому дни считаем сами:
	// интегрируем 5-минутные кадры мощности генерации (как график «День» на странице объекта).
	from := monthStart
	if ws := startOfWeek(now); ws.Before(from) {
		from = ws
	}
	if err := deyeDaysFromFrames(ctx, client, stationID, from, now, e); err != nil {
		return e, err
	}
	firstYear := now.Year()
	if detail, err := client.StationDetail(ctx, stationID); err == nil && detail.Station != nil {
		if seconds, ok := detail.Station.StartOperatingTime.Float(); ok && seconds > 0 {
			if seconds > 1e12 {
				seconds /= 1000
			}
			if y := time.Unix(int64(seconds), 0).In(zone).Year(); y >= 2000 && y <= now.Year() {
				firstYear = y
			}
		}
	}
	years, err := client.StationHistory(ctx, deye.StationHistoryRequest{StationID: stationID, Granularity: 4,
		StartAt: strconv.Itoa(firstYear), EndAt: strconv.Itoa(now.Year())})
	if err != nil {
		return e, err
	}
	add(years.StationDataItems, e.years, "2006")
	return e, nil
}

// deyeDaysFromFrames — выработка по дням (кВт·ч) из кадров мощности станции, кусками по 7 дней.
func deyeDaysFromFrames(ctx context.Context, client *deye.Client, stationID int64, from, to time.Time, into stationEnergy) error {
	zone := to.Location()
	for chunk := from; chunk.Before(to); chunk = chunk.AddDate(0, 0, 7) {
		end := chunk.AddDate(0, 0, 7).Add(-time.Second)
		if end.After(to) {
			end = to
		}
		reply, err := client.StationHistoryPower(ctx, deye.StationHistoryPowerRequest{StationID: stationID,
			StartTimestamp: chunk.Unix(), EndTimestamp: end.Unix()})
		if err != nil {
			return err
		}
		var prevT float64
		var prevP *float64
		for _, it := range reply.StationDataItems {
			ts, ok := it.TimeStamp.Float()
			if !ok {
				continue
			}
			// левые прямоугольники; разрыв больше 30 минут не заполняем (нет данных ≠ выработка)
			if prevP != nil && ts > prevT && ts-prevT <= 1800 && *prevP > 0 {
				day := time.Unix(int64(prevT), 0).In(zone).Format("2006-01-02")
				into.days[day] += *prevP * (ts - prevT) / 3600 / 1000
			}
			if it.GenerationPower != nil && ts >= float64(to.Add(-24*time.Hour).Unix()) && ts <= float64(to.Unix()) {
				into.power[int64(ts)/900*900] = *it.GenerationPower
			}
			prevT, prevP = ts, it.GenerationPower
		}
	}
	return nil
}

func valueCloudsEnergy(ctx context.Context, vc *services.ValueCloudsService, account int64, external string, now time.Time) (stationEnergy, error) {
	e := newStationEnergy()
	if vc == nil {
		return e, errors.New("ValueClouds выключен")
	}
	cl, devices, err := vc.SiteDevices(ctx, account, external)
	if err != nil {
		return e, err
	}
	zone := now.Location()
	add := func(rows []map[string]any, into map[string]float64, layout string) {
		for _, r := range rows {
			v, ok := r["generationValue"].(float64)
			y := anyInt(r["year"])
			if !ok || y == 0 {
				continue
			}
			m, d := max(anyInt(r["month"]), 1), max(anyInt(r["day"]), 1)
			into[time.Date(y, time.Month(m), d, 0, 0, 0, 0, zone).Format(layout)] += v
		}
	}
	monthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, zone)
	rows, err := vcHistory(ctx, vc, cl, devices, "M", now.Format("2006-01"))
	if err != nil {
		return e, err
	}
	add(rows, e.days, "2006-01-02")
	if ws := startOfWeek(now); ws.Before(monthStart) {
		prev, err := vcHistory(ctx, vc, cl, devices, "M", ws.Format("2006-01"))
		if err != nil {
			return e, err
		}
		add(prev, e.days, "2006-01-02")
	}
	if rows, err = vcHistory(ctx, vc, cl, devices, "Y", now.Format("2006")); err != nil {
		return e, err
	}
	add(rows, e.months, "2006-01")
	if rows, err = vcHistory(ctx, vc, cl, devices, "T", ""); err != nil {
		return e, err
	}
	add(rows, e.years, "2006")
	return e, nil
}

func anyInt(v any) int {
	switch n := v.(type) {
	case int:
		return n
	case int64:
		return int(n)
	case float64:
		return int(n)
	case *int:
		if n != nil {
			return *n
		}
	case string:
		i, _ := strconv.Atoi(n)
		return i
	}
	return 0
}

// emsDayCache — выработка EMS-шлюза за прошедшие дни (не меняется): ключ «id|2006-01-02».
var emsDayCache sync.Map

func addEMSGeneration(ctx context.Context, pool *pgxpool.Pool, now time.Time, out *generationTotals) {
	rows, err := pool.Query(ctx, `SELECT id,name,base_url,created_at FROM ems_gateways WHERE is_active ORDER BY id`)
	if err != nil {
		return
	}
	type gw struct {
		id            int64
		name, baseURL string
		created       time.Time
	}
	var list []gw
	for rows.Next() {
		var g gw
		if rows.Scan(&g.id, &g.name, &g.baseURL, &g.created) == nil {
			list = append(list, g)
		}
	}
	rows.Close()
	zone := now.Location()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, zone)
	weekStart := startOfWeek(now)
	for _, g := range list {
		client := emsgw.New(g.baseURL)
		installed := time.Date(g.created.In(zone).Year(), g.created.In(zone).Month(), g.created.In(zone).Day(), 0, 0, 0, 0, zone)
		first := installed
		// дни, загруженные из выгрузки приложения инвертора, — точнее истории шлюза (там полный день)
		imported := map[string]float64{}
		if r, err := pool.Query(ctx, `SELECT day::text,pv_kwh FROM ems_energy_days WHERE gateway_id=$1`, g.id); err == nil {
			for r.Next() {
				var d string
				var v float64
				if r.Scan(&d, &v) == nil {
					imported[d] = v
					if t, err := time.ParseInLocation("2006-01-02", d, zone); err == nil && t.Before(first) {
						first = t
					}
				}
			}
			r.Close()
		}
		if first.Before(today.AddDate(-3, 0, 0)) {
			first = today.AddDate(-3, 0, 0)
		}
		failed := false
		var all, year, month, week, day float64
		byMonth := map[string]float64{}
		daily := map[string]float64{}
		for d := first; !d.After(today); d = d.AddDate(0, 0, 1) {
			key := strconv.FormatInt(g.id, 10) + "|" + d.Format("2006-01-02")
			var kwh float64
			if v, ok := imported[d.Format("2006-01-02")]; ok {
				kwh = v
			} else if d.Before(installed) {
				kwh = 0 // до установки шлюза истории нет — не дёргаем шлюз
			} else if v, ok := emsDayCache.Load(key); ok && d.Before(today) {
				kwh = v.(float64)
			} else {
				dctx, cancel := context.WithTimeout(ctx, 20*time.Second)
				e, _, err := client.DayEnergy(dctx, d.Format("2006-01-02"), "yc-61-13")
				cancel()
				if err != nil {
					failed = true
					break
				}
				kwh = e
				if d.Before(today) {
					emsDayCache.Store(key, e)
				}
			}
			if !d.Before(today.AddDate(0, 0, -29)) && !d.Before(installed) {
				daily[d.Format("2006-01-02")] = kwh
			}
			all += kwh
			byMonth[d.Format("2006-01")] += kwh
			if d.Year() == now.Year() {
				year += kwh
			}
			if d.Year() == now.Year() && d.Month() == now.Month() {
				month += kwh
			}
			if !d.Before(weekStart) {
				week += kwh
			}
			if d.Equal(today) {
				day = kwh
			}
		}
		// месячные итоги из выгрузки приложения точнее суммы дней (в днях бывают пропуски)
		if r, err := pool.Query(ctx, `SELECT to_char(month,'YYYY-MM'),pv_kwh FROM ems_energy_months WHERE gateway_id=$1`, g.id); err == nil {
			for r.Next() {
				var m string
				var v float64
				if r.Scan(&m, &v) != nil {
					continue
				}
				diff := v - byMonth[m]
				all += diff
				if m[:4] == now.Format("2006") {
					year += diff
				}
				if m == now.Format("2006-01") {
					month += diff
				}
			}
			r.Close()
		}
		if failed {
			log.Printf("generation totals: EMS %s: шлюз не ответил", g.name)
			out.Failed = append(out.Failed, g.name)
			continue
		}
		for date, value := range daily {
			out.Daily[date] += value
		}
		out.add("ems"+strconv.FormatInt(g.id, 10), sitePeriods{day, week, month, year, all})
	}
}
