package wattseek

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPlantCatalogFromWattSeek(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/plant/page":
			switch r.URL.Query().Get("current") {
			case "1":
				fmt.Fprint(w, `{"code":"000200","data":{"pages":2,"total":2,"data":[{"plantId":"101","location":"76.5,43.2","capacity":"18.5","plantType":null,"plantSystemType":"PV_GRID_LOAD_BAT"}]}}`)
			case "2":
				fmt.Fprint(w, `{"code":"000200","data":{"pages":2,"total":2,"data":[{"plantId":"102","plantType":"RESIDENTIAL"}]}}`)
			default:
				http.Error(w, "unexpected page", http.StatusBadRequest)
			}
		case "/plant/101":
			fmt.Fprint(w, `{"code":"000200","data":{"plantId":"101","timezoneId":"Asia/Almaty"}}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	client := &Client{base: server.URL, http: server.Client(), token: "test"}
	plants, err := client.Plants(context.Background())
	if err != nil || len(plants) != 2 {
		t.Fatalf("got %d plants, err = %v", len(plants), err)
	}
	if plants[0].Location != "76.5,43.2" || plants[0].Capacity != "18.5" || plants[0].PlantType != "" || plants[0].PlantSystemType != "PV_GRID_LOAD_BAT" || plants[1].PlantType != "RESIDENTIAL" {
		t.Fatalf("unexpected plant metadata: %+v", plants)
	}
	zone, err := client.PlantTimezone(context.Background(), plants[0].PlantID)
	if err != nil || zone != "Asia/Almaty" {
		t.Fatalf("got timezone %q, err = %v", zone, err)
	}
}
