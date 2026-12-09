package wattseek

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
)

func TestDailyStatisticsFromWattSeek(t *testing.T) {
	const date = "2026-12-09"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /statistic/day":
			var body struct {
				PlantID       string   `json:"plantId"`
				StatisticDate string   `json:"statisticDate"`
				Names         []string `json:"names"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.PlantID != "101" || body.StatisticDate != date ||
				!slices.Equal(body.Names, []string{"PVPower", "LoadPower", "GridPower", "BatteryPower"}) {
				http.Error(w, "invalid request", http.StatusBadRequest)
				return
			}
			fmt.Fprint(w, `{"code":"000200","data":[{"name":"PVPower","values":[{"dateTime":"2026-12-09T12:00:00","value":1800}]}]}`)
		case "GET /statistic/plant/101/energy/analysis/day/" + date:
			fmt.Fprint(w, `{"code":"000200","data":{"genValue":18.5,"useValue":20,"buyValue":10,"onGridValue":0,"selfGenAndUseValue":18.5}}`)
		case "GET /statistic/realtime/plant/101/use":
			fmt.Fprint(w, `{"code":"000200","data":{"useTotal":650}}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	client := &Client{base: server.URL, http: server.Client(), token: "test"}
	ctx := context.Background()
	power, err := client.DailyPower(ctx, "101", date)
	if err != nil || len(power) != 1 || len(power[0].Values) != 1 || power[0].Values[0].Value == nil || *power[0].Values[0].Value != 1800 {
		t.Fatalf("power = %+v, err = %v", power, err)
	}
	energy, err := client.DailyEnergy(ctx, "101", date)
	if err != nil || energy == nil || energy.Production == nil || *energy.Production != 18.5 || energy.FeedIn == nil || *energy.FeedIn != 0 {
		t.Fatalf("energy = %+v, err = %v", energy, err)
	}
	consumption, err := client.TotalConsumption(ctx, "101")
	if err != nil || consumption == nil || *consumption != 650 {
		t.Fatalf("consumption = %v, err = %v", consumption, err)
	}
}
