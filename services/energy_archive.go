package services

// Архив энергии по дням для облаков без собственной истории по месяцам и годам (WattSeek, i.Solar).
// Нужен сайту мониторинга клиентов: столбцы «месяц» и «год» строятся из site_energy_days без
// запросов в облако во время просмотра.
//
// Нагрузка: раз в ArchiveInterval на каждую клиентскую станцию — баланс сегодняшнего дня и, пока
// вчерашний день не записан целиком, вчерашнего. Прошлое догружается порциями по archiveBackfill дней
// за проход (свежие дни первыми), пока не накопится год.

import (
	"context"
	"math"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"
)

const (
	ArchiveInterval = 30 * time.Minute
	archiveBackfill = 10
	archiveDays     = 365
)

type EnergyArchive struct {
	pool     *pgxpool.Pool
	wattSeek *WattSeekService
	iSolar   *ISolarService
	log      *zap.Logger
}

func NewEnergyArchive(pool *pgxpool.Pool, ws *WattSeekService, is *ISolarService, log *zap.Logger) *EnergyArchive {
	return &EnergyArchive{pool: pool, wattSeek: ws, iSolar: is, log: log}
}

type EnergyDay struct {
	Day         string   `json:"day"`
	Production  *float64 `json:"production"`
	Consumption *float64 `json:"consumption"`
	Purchased   *float64 `json:"purchased"`
	FeedIn      *float64 `json:"feed_in"`
}

// Days — архив станции за [from, to) (даты YYYY-MM-DD).
func (a *EnergyArchive) Days(ctx context.Context, siteID, from, to string) ([]EnergyDay, error) {
	rows, err := a.pool.Query(ctx, `SELECT day::text,production,consumption,purchased,feed_in FROM site_energy_days
		WHERE site_id=$1 AND day>=$2::date AND day<$3::date ORDER BY day`, siteID, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []EnergyDay{}
	for rows.Next() {
		var d EnergyDay
		if err := rows.Scan(&d.Day, &d.Production, &d.Consumption, &d.Purchased, &d.FeedIn); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// Run — фоновый проход раз в ArchiveInterval. Блокирует до ctx.Done().
func (a *EnergyArchive) Run(ctx context.Context) {
	if a.wattSeek == nil && a.iSolar == nil {
		return
	}
	timer := time.NewTimer(time.Minute)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		a.pass(ctx)
		timer.Reset(ArchiveInterval)
	}
}

type archiveSite struct {
	id, provider, external string
	account                int64
	zone                   *time.Location
}

func (a *EnergyArchive) pass(ctx context.Context) {
	// только станции клиентов: архив нужен их сайту мониторинга
	rows, err := a.pool.Query(ctx, `SELECT 's'||s.id::text,s.provider_code,s.credential_id,s.external_id,s.timezone
		FROM provider_sites s JOIN vendor_accounts a ON a.id=s.credential_id JOIN providers p ON p.code=s.provider_code
		WHERE s.provider_code IN ('wattseek','isolar') AND s.client_id IS NOT NULL AND NOT s.archived
		  AND a.is_active AND p.enabled AND NOT p.mock`)
	if err != nil {
		a.log.Warn("[Archive] список станций", zap.Error(err))
		return
	}
	var sites []archiveSite
	for rows.Next() {
		var s archiveSite
		var tz string
		if rows.Scan(&s.id, &s.provider, &s.account, &s.external, &tz) != nil {
			continue
		}
		if s.zone, err = time.LoadLocation(tz); err != nil {
			s.zone, _ = time.LoadLocation("Asia/Bishkek")
		}
		sites = append(sites, s)
	}
	rows.Close()
	// несколько станций параллельно, но не больше трёх запросов к облакам одновременно
	limit := make(chan struct{}, 3)
	var wg sync.WaitGroup
	for _, s := range sites {
		wg.Add(1)
		limit <- struct{}{}
		go func() {
			defer func() { <-limit; wg.Done() }()
			siteCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
			defer cancel()
			var err error
			if s.provider == "wattseek" {
				err = a.wattSeekSite(siteCtx, s)
			} else {
				err = a.iSolarSite(siteCtx, s)
			}
			if err != nil && ctx.Err() == nil {
				a.log.Debug("[Archive] станция", zap.String("site", s.id), zap.Error(err))
			}
		}()
	}
	wg.Wait()
}

func (a *EnergyArchive) save(ctx context.Context, site, day string, final bool, production, consumption, purchased, feedIn *float64) error {
	_, err := a.pool.Exec(ctx, `INSERT INTO site_energy_days(site_id,day,production,consumption,purchased,feed_in,final)
		VALUES($1,$2::date,$3,$4,$5,$6,$7)
		ON CONFLICT(site_id,day) DO UPDATE SET production=excluded.production,consumption=excluded.consumption,
			purchased=excluded.purchased,feed_in=excluded.feed_in,final=excluded.final,updated_at=now()
		WHERE NOT site_energy_days.final OR excluded.final`, site, day, production, consumption, purchased, feedIn, final)
	return err
}

func (a *EnergyArchive) wattSeekSite(ctx context.Context, s archiveSite) error {
	if a.wattSeek == nil {
		return nil
	}
	_, client, err := a.wattSeek.Account(ctx, s.account)
	if err != nil {
		return err
	}
	now := time.Now().In(s.zone)
	day := func(t time.Time) string { return t.Format(time.DateOnly) }
	fetch := func(date string, final bool) error {
		e, err := client.DailyEnergy(ctx, s.external, date)
		if err != nil {
			return err
		}
		if e == nil {
			return a.save(ctx, s.id, date, final, nil, nil, nil, nil)
		}
		return a.save(ctx, s.id, date, final, e.Production, e.Consumption, e.Purchased, e.FeedIn)
	}
	if err := fetch(day(now), false); err != nil {
		return err
	}
	// вчера и пропущенные дни за год: самые свежие первыми, по archiveBackfill за проход
	from := now.AddDate(0, 0, -archiveDays)
	missing, err := a.pool.Query(ctx, `SELECT d::date::text FROM generate_series($2::date,$3::date,'-1 day') d
		WHERE NOT EXISTS(SELECT 1 FROM site_energy_days e WHERE e.site_id=$1 AND e.day=d::date AND e.final)
		ORDER BY d DESC LIMIT $4`, s.id, day(now.AddDate(0, 0, -1)), day(from), archiveBackfill)
	if err != nil {
		return err
	}
	var dates []string
	for missing.Next() {
		var d string
		if missing.Scan(&d) == nil {
			dates = append(dates, d)
		}
	}
	missing.Close()
	for _, d := range dates {
		if err := fetch(d, true); err != nil {
			return err
		}
	}
	return nil
}

func (a *EnergyArchive) iSolarSite(ctx context.Context, s archiveSite) error {
	if a.iSolar == nil {
		return nil
	}
	client, sns, err := a.iSolar.GroupDevices(ctx, s.account, s.external)
	if err != nil {
		return err
	}
	// дни в облаке i.Solar считаются по времени UTC+8; облако отдаёт только текущий месяц
	cloudNow := time.Now().In(time.FixedZone("UTC+8", 8*3600))
	totals := map[int]float64{}
	for _, sn := range sns {
		days, err := client.MonthDays(ctx, sn)
		if err != nil {
			return err
		}
		for d, v := range days {
			if d >= 1 && d <= cloudNow.Day() && !math.IsNaN(v) && v >= 0 {
				totals[d] += v
			}
		}
	}
	for d, v := range totals {
		date := time.Date(cloudNow.Year(), cloudNow.Month(), d, 0, 0, 0, 0, cloudNow.Location())
		value := math.Round(v*100) / 100
		if err := a.save(ctx, s.id, date.Format(time.DateOnly), d < cloudNow.Day(), &value, nil, nil, nil); err != nil {
			return err
		}
	}
	return nil
}
