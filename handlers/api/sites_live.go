package api

import (
	"context"
	"encoding/json"
	"strconv"
	"sync"
	"time"

	"ata-energo/middleware"
	"ata-energo/pkg/deye"
	"ata-energo/pkg/valueclouds"
	"ata-energo/services"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// siteLive — текущие показатели облачной станции для плиток «Обзора».
type siteLive struct {
	ID        string   `json:"id"`
	PVW       *float64 `json:"pv_w"`
	LoadW     *float64 `json:"load_w"`
	GridW     *float64 `json:"grid_w"`
	BatteryW  *float64 `json:"battery_w"` // + заряд / − разряд
	SOC       *float64 `json:"soc"`
	UpdatedAt string   `json:"updated_at"`
	Error     string   `json:"error,omitempty"`
}

type sitesLiveCache struct {
	mu      sync.Mutex
	at      time.Time
	items   []siteLive
	refresh time.Duration
	filling chan struct{}
}

// RegisterSitesLive — GET /crm/sites/live: сводка текущих мощностей всех облачных объектов.
// Облака опрашиваются не чаще раза в минуту на весь сервер (кэш общий для всех пользователей).
func RegisterSitesLive(router fiber.Router, pool *pgxpool.Pool, dy *services.DeyeService, vc *services.ValueCloudsService) {
	cache := liveCache
	registerGenerationTotals(router, pool, dy, vc)
	registerAgent(router, pool, dy, vc)
	// @Summary Текущие мощности всех объектов (для плиток «Обзора»)
	// @Tags CRM · Объекты
	// @Security BearerAuth
	// @Success 200 {array} map[string]interface{}
	// @Router /crm/sites/live [get]
	router.Get("/sites/live", middleware.StaffOnly(), func(c *fiber.Ctx) error {
		items, at, err := cache.snapshot(pool, dy, vc)
		if err != nil {
			return err
		}
		c.Set("Cache-Control", "no-store")
		// EMS-шлюзы (школа): опрос раз в минуту делает фоновый EMSService через туннель FRP, без логинов;
		// здесь только читаем последнее сохранённое состояние.
		var ems []byte
		if err := pool.QueryRow(c.UserContext(), `SELECT coalesce(jsonb_agg(jsonb_build_object('id','ems'||id,'gateway_id',id,'name',name,
			'online',online,'last_seen_at',last_seen_at,'live',status->'live') ORDER BY name),'[]'::jsonb)
			FROM ems_gateways WHERE is_active`).Scan(&ems); err != nil {
			ems = []byte("[]")
		}
		return c.JSON(fiber.Map{"fetched_at": at.UTC().Format(time.RFC3339), "items": items, "ems": json.RawMessage(ems)})
	})
}

// liveCache — общий кэш текущих мощностей (облака опрашиваются не чаще раза в минуту на весь сервер).
var liveCache = &sitesLiveCache{refresh: time.Minute}

func cachedSitesLive(pool *pgxpool.Pool, dy *services.DeyeService, vc *services.ValueCloudsService) ([]siteLive, error) {
	items, _, err := liveCache.snapshot(pool, dy, vc)
	return items, err
}

func (cache *sitesLiveCache) snapshot(pool *pgxpool.Pool, dy *services.DeyeService, vc *services.ValueCloudsService) ([]siteLive, time.Time, error) {
	cache.mu.Lock()
	for cache.items == nil && cache.filling != nil {
		done := cache.filling
		cache.mu.Unlock()
		<-done
		cache.mu.Lock()
	}

	items, at := cache.items, cache.at
	if cache.filling != nil || (items != nil && time.Since(at) <= cache.refresh) {
		cache.mu.Unlock()
		return items, at, nil
	}

	done := make(chan struct{})
	cache.filling = done
	cache.mu.Unlock()
	refresh := func() ([]siteLive, time.Time, error) {
		ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
		defer cancel()
		fresh, err := collectSitesLive(ctx, pool, dy, vc)
		fetchedAt := time.Now()
		cache.mu.Lock()
		defer cache.mu.Unlock()
		if err == nil {
			cache.items, cache.at = fresh, fetchedAt
		}
		cache.filling = nil
		close(done)
		return fresh, fetchedAt, err
	}
	if items != nil {
		go refresh()
		return items, at, nil
	}
	return refresh()
}

func collectSitesLive(ctx context.Context, pool *pgxpool.Pool, dy *services.DeyeService, vc *services.ValueCloudsService) ([]siteLive, error) {
	rows, err := pool.Query(ctx, `SELECT 's'||s.id::text,s.provider_code,s.credential_id,s.external_id
		FROM provider_sites s JOIN vendor_accounts a ON a.id=s.credential_id JOIN providers p ON p.code=s.provider_code
		WHERE NOT s.archived AND a.is_active AND p.enabled AND s.provider_code IN ('deye','valueclouds','isolar','wattseek') ORDER BY s.id`)
	if err != nil {
		return nil, err
	}
	type target struct {
		id, provider, external string
		account                int64
	}
	var targets []target
	for rows.Next() {
		var t target
		if err := rows.Scan(&t.id, &t.provider, &t.account, &t.external); err != nil {
			rows.Close()
			return nil, err
		}
		targets = append(targets, t)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := make([]siteLive, len(targets))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 4)
	for i, t := range targets {
		wg.Add(1)
		go func(i int, t target) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			item := siteLive{ID: t.id}
			var payload map[string]any
			switch t.provider {
			case "deye":
				payload, item.UpdatedAt, item.Error = deyeLive(ctx, dy, t.account, t.external)
			case "valueclouds":
				payload, item.UpdatedAt, item.Error = valueCloudsLive(ctx, vc, t.account, t.external)
			case "wattseek":
				live, err := wattSeekLive(ctx, t.account, t.external)
				if err != nil {
					item.Error = "WattSeek не ответил"
				} else {
					live.ID = t.id
					item = live
				}
			case "isolar":
				live, err := iSolarLive(ctx, t.account, t.external)
				if err != nil {
					item.Error = "i.Solar не ответил"
				} else {
					live.ID = t.id
					item = live
				}
			}
			if payload != nil {
				item.PVW = pvPower(payload["pv"])
				item.LoadW = sectionPower(payload["load"])
				item.GridW = sectionPower(payload["grid"])
				item.BatteryW = sectionPower(payload["battery"])
				if b, ok := payload["battery"].(map[string]any); ok {
					if v, ok := b["soc"].(float64); ok {
						item.SOC = &v
					}
				}
			}
			out[i] = item
		}(i, t)
	}
	wg.Wait()
	return out, nil
}

func deyeLive(ctx context.Context, dy *services.DeyeService, account int64, external string) (map[string]any, string, string) {
	if dy == nil {
		return nil, "", "Deye Cloud выключен"
	}
	stationID, err := strconv.ParseInt(external, 10, 64)
	if err != nil {
		return nil, "", "Некорректный номер станции"
	}
	_, client, err := dy.Account(ctx, account)
	if err != nil {
		return nil, "", "Нет доступа к аккаунту Deye"
	}
	latest, latestErr := client.StationLatest(ctx, stationID)
	// Как на странице объекта: показания берём с инверторов станции. Сводка станции у части объектов
	// Deye не содержит мощности батареи (0 или пусто), а данные инвертора — содержат.
	if flows := deyeInverterFlows(ctx, client, stationID); len(flows) > 0 {
		updated := ""
		if latestErr == nil {
			updated = string(latest.LastUpdateTime)
		}
		return sumLiveFlows(flows), updated, ""
	}
	if latestErr != nil {
		return nil, "", "Deye Cloud не ответил"
	}
	return deye.BuildModemPayload("", nil, latest, deye.MapOptions{}), string(latest.LastUpdateTime), ""
}

func deyeInverterFlows(ctx context.Context, client *deye.Client, stationID int64) []map[string]any {
	list, err := client.StationDevices(ctx, deye.StationDeviceRequest{StationIDs: []int64{stationID}, Page: 1, Size: 200})
	if err != nil {
		return nil
	}
	sns := []string{}
	for _, d := range list.DeviceListItems {
		if d.DeviceType == "INVERTER" {
			sns = append(sns, d.DeviceSn)
		}
	}
	flows := []map[string]any{}
	for start := 0; start < len(sns); start += deye.MaxLatestBatch {
		reply, err := client.DeviceLatest(ctx, deye.DeviceLatestRequest{DeviceList: sns[start:min(start+deye.MaxLatestBatch, len(sns))]})
		if err != nil {
			return flows
		}
		for i := range reply.DeviceDataList {
			r := &reply.DeviceDataList[i]
			if r.DeviceType == "INVERTER" && r.DeviceState != deye.DeviceStateOffline {
				flows = append(flows, deye.BuildModemPayload("", r, nil, deye.MapOptions{}))
			}
		}
	}
	return flows
}

// sumLiveFlows складывает мощности нескольких инверторов; SOC — среднее по тем, кто его прислал.
func sumLiveFlows(flows []map[string]any) map[string]any {
	if len(flows) == 1 {
		return flows[0]
	}
	out := map[string]any{}
	for _, section := range []string{"grid", "battery", "load"} {
		var sum float64
		found := false
		for _, f := range flows {
			if p := sectionPower(f[section]); p != nil {
				sum += *p
				found = true
			}
		}
		if found {
			out[section] = map[string]any{"power": sum}
		}
	}
	var pv float64
	pvFound := false
	var socSum float64
	socN := 0
	for _, f := range flows {
		if p := pvPower(f["pv"]); p != nil {
			pv += *p
			pvFound = true
		}
		if b, ok := f["battery"].(map[string]any); ok {
			if s, ok := b["soc"].(float64); ok {
				socSum += s
				socN++
			}
		}
	}
	if pvFound {
		out["pv"] = []any{map[string]any{"power": pv}}
	}
	if socN > 0 {
		b, _ := out["battery"].(map[string]any)
		if b == nil {
			b = map[string]any{}
			out["battery"] = b
		}
		b["soc"] = socSum / float64(socN)
	}
	return out
}

func valueCloudsLive(ctx context.Context, vc *services.ValueCloudsService, account int64, external string) (map[string]any, string, string) {
	if vc == nil {
		return nil, "", "ValueClouds выключен"
	}
	cl, devices, err := vc.SiteDevices(ctx, account, external)
	if err != nil {
		return nil, "", "ValueClouds не ответил"
	}
	flows := []map[string]any{}
	updated := ""
	for _, d := range devices {
		snap, err := cl.ReadSnapshot(ctx, d)
		if err != nil || snap.Payload == nil {
			continue
		}
		flows = append(flows, snap.Payload)
		if ts := valueclouds.PayloadTime(snap.Payload); !ts.IsZero() {
			if s := ts.UTC().Format(time.RFC3339); updated == "" || s < updated {
				updated = s
			}
		}
	}
	if len(flows) == 0 {
		return nil, "", "Нет свежих данных ValueClouds"
	}
	return vcCompleteFlow(flows, len(devices)), updated, ""
}

func sectionPower(v any) *float64 {
	m, ok := v.(map[string]any)
	if !ok {
		return nil
	}
	if p, ok := m["power"].(float64); ok {
		return &p
	}
	return nil
}

func pvPower(v any) *float64 {
	switch x := v.(type) {
	case []any:
		var sum float64
		found := false
		for _, part := range x {
			if p := sectionPower(part); p != nil {
				sum += *p
				found = true
			}
		}
		if found {
			return &sum
		}
	case map[string]any:
		return sectionPower(x)
	}
	return nil
}
