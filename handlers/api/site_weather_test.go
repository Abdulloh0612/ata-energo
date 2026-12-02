package api

import (
	"io"
	"net/http"
	"strings"
	"testing"
)

type weatherTransportFunc func(*http.Request) (*http.Response, error)

func (f weatherTransportFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func TestWeatherUsesHourlyAndDailyStepsAndCachesByLocation(t *testing.T) {
	calls := 0
	transport := weatherTransportFunc(func(req *http.Request) (*http.Response, error) {
		calls++
		if req.URL.Query().Get("lat") != "42.8641" || req.URL.Query().Get("lon") != "74.4769" {
			t.Fatalf("unexpected coordinates %s", req.URL.RawQuery)
		}
		if !strings.Contains(req.UserAgent(), "ataenergo.kg") {
			t.Fatal("weather provider requests must identify the application")
		}
		body := `{"properties":{"meta":{"updated_at":"2026-12-02T06:00:00Z"},"timeseries":[
			{"time":"2026-12-02T07:00:00Z","data":{"instant":{"details":{"air_temperature":0,"relative_humidity":71}},
			 "next_1_hours":{"summary":{"symbol_code":"cloudy"},"details":{"precipitation_amount":0}}}},
			{"time":"2026-12-05T06:00:00Z","data":{"instant":{"details":{"air_temperature":-4}},
			 "next_6_hours":{"summary":{"symbol_code":"snow"},"details":{"precipitation_amount":2}}}}
		]}}`
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	service := weatherService{client: http.Client{Transport: transport}, entries: make(map[string]weatherCacheEntry)}
	forecast, err := service.get(42.86413, 74.47687)
	if err != nil {
		t.Fatal(err)
	}
	if len(forecast.Steps) != 2 || forecast.Steps[0].Period != 1 || forecast.Steps[1].Period != 6 ||
		forecast.Steps[0].Temperature == nil || *forecast.Steps[0].Temperature != 0 || forecast.Steps[1].Symbol != "snow" {
		t.Fatalf("unexpected forecast: %+v", forecast)
	}
	if _, err := service.get(42.86414, 74.47689); err != nil {
		t.Fatal(err)
	}
	if calls != 1 {
		t.Fatalf("provider called %d times for equivalent coordinates", calls)
	}
}
