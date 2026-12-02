package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"sync"
	"time"

	"ata-energo/middleware"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/sync/singleflight"
)

type weatherStep struct {
	Time        time.Time `json:"time"`
	Temperature *float64  `json:"temperature"`
	Humidity    *float64  `json:"humidity,omitempty"`
	Wind        *float64  `json:"wind,omitempty"`
	Cloud       *float64  `json:"cloud,omitempty"`
	Rain        *float64  `json:"rain,omitempty"`
	Symbol      string    `json:"symbol"`
	Period      int       `json:"period"`
}

type weatherForecast struct {
	Updated time.Time     `json:"updated"`
	Steps   []weatherStep `json:"steps"`
}

type weatherCacheEntry struct {
	forecast weatherForecast
	expires  time.Time
	modified string
}

type weatherService struct {
	client  http.Client
	mu      sync.Mutex
	entries map[string]weatherCacheEntry
	load    singleflight.Group
}

func registerSiteWeather(router fiber.Router, pool *pgxpool.Pool) {
	weather := &weatherService{client: http.Client{Timeout: 8 * time.Second}, entries: make(map[string]weatherCacheEntry)}
	// @Summary Прогноз погоды по координатам объекта
	// @Tags CRM · Объекты
	// @Security BearerAuth
	// @Param id path string true "ID объекта"
	// @Success 200 {object} weatherForecast
	// @Router /crm/sites/{id}/weather [get]
	router.Get("/sites/:id/weather", middleware.StaffOnly(), func(c *fiber.Ctx) error {
		var lat, lon *float64
		err := pool.QueryRow(c.UserContext(), installationQuery+
			`SELECT latitude,longitude FROM enriched WHERE id=$1`, c.Params("id")).Scan(&lat, &lon)
		if errors.Is(err, pgx.ErrNoRows) || err == nil && (lat == nil || lon == nil ||
			!(*lat >= -90 && *lat <= 90 && *lon >= -180 && *lon <= 180)) {
			return fiber.NewError(404, "У объекта нет координат.")
		}
		if err != nil {
			return err
		}
		forecast, err := weather.get(*lat, *lon)
		if err != nil {
			return fiber.NewError(503, "Источник прогноза временно недоступен.")
		}
		return c.JSON(forecast)
	})
}

func (w *weatherService) get(lat, lon float64) (weatherForecast, error) {
	params := url.Values{"lat": {strconv.FormatFloat(lat, 'f', 4, 64)}, "lon": {strconv.FormatFloat(lon, 'f', 4, 64)}}
	key := params.Encode()
	result, err, _ := w.load.Do(key, func() (any, error) {
		w.mu.Lock()
		entry := w.entries[key]
		w.mu.Unlock()
		if time.Now().Before(entry.expires) {
			if len(entry.forecast.Steps) == 0 {
				return nil, errors.New("weather unavailable")
			}
			return entry.forecast, nil
		}
		next, err := w.fetch(key, entry)
		if err != nil {
			entry.expires = time.Now().Add(5 * time.Minute)
			if len(entry.forecast.Steps) > 0 && time.Since(entry.forecast.Updated) <= 24*time.Hour {
				next = entry
			} else {
				next = weatherCacheEntry{expires: entry.expires}
			}
		}
		w.mu.Lock()
		if _, exists := w.entries[key]; !exists && len(w.entries) >= 128 {
			var oldest string
			var until time.Time
			for existing, item := range w.entries {
				if oldest == "" || item.expires.Before(until) {
					oldest, until = existing, item.expires
				}
			}
			delete(w.entries, oldest)
		}
		w.entries[key] = next
		w.mu.Unlock()
		if len(next.forecast.Steps) == 0 {
			return nil, errors.New("weather unavailable")
		}
		return next.forecast, nil
	})
	if err != nil {
		return weatherForecast{}, err
	}
	return result.(weatherForecast), nil
}

type weatherInterval struct {
	Summary struct {
		Symbol string `json:"symbol_code"`
	} `json:"summary"`
	Details struct {
		Rain *float64 `json:"precipitation_amount"`
	} `json:"details"`
}

func (w *weatherService) fetch(key string, previous weatherCacheEntry) (weatherCacheEntry, error) {
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet,
		"https://api.met.no/weatherapi/locationforecast/2.0/compact?"+key, nil)
	if err != nil {
		return weatherCacheEntry{}, err
	}
	req.Header.Set("User-Agent", "AtaEnergo/1.0 (+https://ataenergo.kg/)")
	if previous.modified != "" {
		req.Header.Set("If-Modified-Since", previous.modified)
	}
	res, err := w.client.Do(req)
	if err != nil {
		return weatherCacheEntry{}, err
	}
	defer res.Body.Close()
	expires := time.Now().Add(3 * time.Hour)
	if upstream, err := http.ParseTime(res.Header.Get("Expires")); err == nil && upstream.After(expires) {
		expires = upstream
	}
	if res.StatusCode == http.StatusNotModified {
		previous.expires = expires
		return previous, nil
	}
	if res.StatusCode != http.StatusOK {
		return weatherCacheEntry{}, errors.New("weather provider request failed")
	}
	var data struct {
		Properties struct {
			Meta struct {
				Updated time.Time `json:"updated_at"`
			} `json:"meta"`
			Timeseries []struct {
				Time time.Time `json:"time"`
				Data struct {
					Instant struct {
						Details struct {
							Temperature *float64 `json:"air_temperature"`
							Humidity    *float64 `json:"relative_humidity"`
							Wind        *float64 `json:"wind_speed"`
							Cloud       *float64 `json:"cloud_area_fraction"`
						} `json:"details"`
					} `json:"instant"`
					Hour     weatherInterval `json:"next_1_hours"`
					SixHours weatherInterval `json:"next_6_hours"`
				} `json:"data"`
			} `json:"timeseries"`
		} `json:"properties"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&data); err != nil {
		return weatherCacheEntry{}, err
	}
	forecast := weatherForecast{Updated: data.Properties.Meta.Updated}
	for _, item := range data.Properties.Timeseries {
		if item.Time.IsZero() {
			continue
		}
		metrics := item.Data.Instant.Details
		interval, hours := item.Data.Hour, 1
		if interval.Summary.Symbol == "" {
			interval, hours = item.Data.SixHours, 6
		}
		forecast.Steps = append(forecast.Steps, weatherStep{
			Time: item.Time, Temperature: metrics.Temperature, Humidity: metrics.Humidity,
			Wind: metrics.Wind, Cloud: metrics.Cloud, Rain: interval.Details.Rain,
			Symbol: interval.Summary.Symbol, Period: hours,
		})
	}
	if len(forecast.Steps) == 0 {
		return weatherCacheEntry{}, errors.New("weather forecast is empty")
	}
	return weatherCacheEntry{forecast: forecast, expires: expires, modified: res.Header.Get("Last-Modified")}, nil
}
