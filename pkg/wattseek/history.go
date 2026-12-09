package wattseek

import (
	"context"
	"net/http"
	"net/url"
)

type PowerSeries struct {
	Name   string       `json:"name"`
	Values []PowerValue `json:"values"`
}

type PowerValue struct {
	DateTime string   `json:"dateTime"`
	Value    *float64 `json:"value"`
}

func (c *Client) DailyPower(ctx context.Context, plantID, date string) ([]PowerSeries, error) {
	body := map[string]any{
		"plantId": plantID, "statisticDate": date,
		"names": []string{"PVPower", "LoadPower", "GridPower", "BatteryPower"},
	}
	var out []PowerSeries
	err := c.call(ctx, http.MethodPost, "/statistic/day", nil, body, &out)
	return out, err
}

// EnergyAnalysis reports energy in kWh for one day in the station's time zone.
type EnergyAnalysis struct {
	Production  *float64 `json:"genValue"`
	Consumption *float64 `json:"useValue"`
	Purchased   *float64 `json:"buyValue"`
	FeedIn      *float64 `json:"onGridValue"`
	PVUsed      *float64 `json:"selfGenAndUseValue"`
}

func (c *Client) DailyEnergy(ctx context.Context, plantID, date string) (*EnergyAnalysis, error) {
	var out *EnergyAnalysis
	err := c.call(ctx, http.MethodGet, "/statistic/plant/"+url.PathEscape(plantID)+"/energy/analysis/day/"+url.PathEscape(date), nil, nil, &out)
	return out, err
}

func (c *Client) TotalConsumption(ctx context.Context, plantID string) (*float64, error) {
	var out struct {
		Total *float64 `json:"useTotal"`
	}
	err := c.call(ctx, http.MethodGet, "/statistic/realtime/plant/"+url.PathEscape(plantID)+"/use", nil, nil, &out)
	return out.Total, err
}
