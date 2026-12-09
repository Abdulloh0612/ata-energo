package api

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"ata-energo/pkg/wattseek"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func wattSeekHistory(c *fiber.Ctx, pool *pgxpool.Pool) (bool, error) {
	rawID, ok := strings.CutPrefix(c.Params("id"), "s")
	id, err := strconv.ParseInt(rawID, 10, 64)
	if !ok || err != nil || id <= 0 {
		return false, nil
	}
	var account int64
	var external, timezone string
	err = pool.QueryRow(c.UserContext(), `SELECT s.credential_id,s.external_id,s.timezone
		FROM provider_sites s JOIN vendor_accounts a ON a.id=s.credential_id JOIN providers p ON p.code=s.provider_code
		WHERE s.id=$1 AND s.provider_code='wattseek' AND NOT s.archived AND a.is_active AND p.enabled`, id).Scan(&account, &external, &timezone)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return true, err
	}
	if c.Query("mode") != "D" {
		return true, fiber.NewError(400, "Для WattSeek выберите период в один день")
	}
	zone, err := time.LoadLocation(timezone)
	if err != nil {
		return true, fiber.NewError(502, "Некорректный часовой пояс станции WattSeek")
	}
	date := c.Query("date")
	day, err := time.ParseInLocation(time.DateOnly, date, zone)
	if err != nil || day.Year() < 1970 || day.After(time.Now()) {
		return true, fiber.NewError(400, "Укажите корректную дату без перехода в будущее")
	}
	if wattSeek == nil {
		return true, fiber.ErrServiceUnavailable
	}
	ctx, cancel := context.WithTimeout(c.UserContext(), 30*time.Second)
	defer cancel()
	_, client, err := wattSeek.Account(ctx, account)
	if err != nil {
		return true, err
	}
	switch c.Query("kind", "power") {
	case "balance":
		balance, err := client.DailyEnergy(ctx, external, date)
		if err != nil {
			return true, fiber.NewError(502, "WattSeek не отдал баланс энергии за день")
		}
		return true, c.JSON(fiber.Map{"balance": balance, "stationDataItems": []wattSeekPowerPoint{}})
	case "power":
		series, err := client.DailyPower(ctx, external, date)
		if err != nil {
			return true, fiber.NewError(502, "WattSeek не отдал историю мощности")
		}
		return true, c.JSON(fiber.Map{"stationDataItems": wattSeekPowerPoints(series, day)})
	default:
		return true, fiber.NewError(400, "Выберите историю мощности или баланс энергии")
	}
}

type wattSeekPowerPoint struct {
	TimeStamp        time.Time `json:"timeStamp"`
	GenerationPower  *float64  `json:"generationPower"`
	ConsumptionPower *float64  `json:"consumptionPower"`
	GridPower        *float64  `json:"gridPower"`
	BatteryPower     *float64  `json:"batteryPower"`
}

func wattSeekPowerPoints(series []wattseek.PowerSeries, day time.Time) []wattSeekPowerPoint {
	points := make(map[time.Time]*wattSeekPowerPoint)
	end := day.AddDate(0, 0, 1)
	for _, s := range series {
		for _, sample := range s.Values {
			at, err := time.ParseInLocation("2006-01-02T15:04:05", sample.DateTime, day.Location())
			if sample.Value == nil || err != nil || at.Before(day) || !at.Before(end) {
				continue
			}
			point := points[at]
			if point == nil {
				point = &wattSeekPowerPoint{TimeStamp: at}
			}
			switch s.Name {
			case "PVPower":
				point.GenerationPower = sample.Value
			case "LoadPower":
				point.ConsumptionPower = sample.Value
			case "GridPower", "BatteryPower":
				// В профиле CRM положительные значения означают импорт и заряд.
				value := -*sample.Value
				if s.Name == "GridPower" {
					point.GridPower = &value
				} else {
					point.BatteryPower = &value
				}
			default:
				continue
			}
			points[at] = point
		}
	}
	out := make([]wattSeekPowerPoint, 0, len(points))
	for _, point := range points {
		out = append(out, *point)
	}
	slices.SortFunc(out, func(a, b wattSeekPowerPoint) int { return a.TimeStamp.Compare(b.TimeStamp) })
	return out
}
