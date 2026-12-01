package api

import (
	"math"

	"ata-energo/middleware"
	"ata-energo/services"
	"ata-energo/types"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Экономия клиента = выработка солнца × тариф клиента (эту энергию не пришлось покупать из сети).
// Тариф (простой 2,90 / коммерческий 4,90 сом за кВт·ч) выбирается в карточке клиента при регистрации.

type tariff struct {
	SomPerKWh float64 `json:"som_per_kwh"`
	Code      string  `json:"code,omitempty"`
	Name      string  `json:"name,omitempty"`
}

// RegisterCustomerEnergy — GET /my/overview: станции клиента с текущими потоками, выработкой по периодам
// и экономией в сомах. Только объекты, привязанные к клиенту пользователя.
func RegisterCustomerEnergy(router fiber.Router, pool *pgxpool.Pool, dy *services.DeyeService, vc *services.ValueCloudsService) {
	// @Summary Мои станции: потоки, выработка, экономия
	// @Tags Личный кабинет
	// @Security BearerAuth
	// @Router /my/overview [get]
	router.Get("/overview", func(c *fiber.Ctx) error {
		user := middleware.GetUser(c)
		if user == nil || user.ClientID == nil {
			return c.JSON(fiber.Map{"sites": []any{}})
		}
		rows, err := pool.Query(c.UserContext(), `SELECT 's'||id::text,name,provider_code FROM provider_sites
			WHERE client_id=$1 AND NOT archived ORDER BY name`, *user.ClientID)
		if err != nil {
			return err
		}
		type site struct {
			ID       string       `json:"id"`
			Name     string       `json:"name"`
			Provider string       `json:"provider"`
			Live     *siteLive    `json:"live"`
			Energy   *sitePeriods `json:"energy"`
		}
		var sites []site
		for rows.Next() {
			var s site
			if rows.Scan(&s.ID, &s.Name, &s.Provider) == nil {
				sites = append(sites, s)
			}
		}
		rows.Close()
		if len(sites) == 0 {
			return c.JSON(fiber.Map{"sites": []any{}})
		}
		live, _ := cachedSitesLive(pool, dy, vc)
		totals, _ := cachedGenerationTotals(pool, dy, vc)
		var sum sitePeriods
		haveEnergy := false
		for i := range sites {
			for j := range live {
				if live[j].ID == sites[i].ID {
					l := live[j]
					sites[i].Live = &l
				}
			}
			if totals != nil {
				if p, ok := totals.PerSitePeriods[sites[i].ID]; ok {
					p := p
					sites[i].Energy = &p
					sum.Today += p.Today
					sum.Week += p.Week
					sum.Month += p.Month
					sum.Year += p.Year
					sum.Total += p.Total
					haveEnergy = true
				}
			}
		}
		// тариф клиента задаёт администратор в карточке клиента (простой / коммерческий)
		code := types.TariffResidential
		_ = pool.QueryRow(c.UserContext(), `SELECT tariff FROM clients WHERE id=$1`, *user.ClientID).Scan(&code)
		t := tariff{SomPerKWh: types.TariffPrice[code], Code: code, Name: types.TariffName[code]}
		out := fiber.Map{"sites": sites, "tariff": t}
		if haveEnergy {
			out["energy"] = sum
			if t.SomPerKWh > 0 {
				r := func(v float64) float64 { return math.Round(v * t.SomPerKWh) }
				out["savings"] = fiber.Map{"today": r(sum.Today), "week": r(sum.Week), "month": r(sum.Month), "year": r(sum.Year), "total": r(sum.Total)}
			}
		}
		c.Set("Cache-Control", "no-store")
		return c.JSON(out)
	})
}
