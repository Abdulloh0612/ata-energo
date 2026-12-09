package api

import (
	"testing"
	"time"

	"ata-energo/pkg/wattseek"
)

func TestWattSeekPowerPoints(t *testing.T) {
	zone := time.FixedZone("Station", 5*3600)
	day := time.Date(2026, 12, 9, 0, 0, 0, 0, zone)
	zero, pv, grid, battery := 0.0, 3400.0, -6200.0, 960.0
	series := []wattseek.PowerSeries{
		{Name: "PVPower", Values: []wattseek.PowerValue{
			{DateTime: "2026-12-09T00:05:00", Value: &pv},
			{DateTime: "2026-12-09T00:00:00", Value: &zero},
			{DateTime: "2026-12-10T00:00:00", Value: &pv},
		}},
		{Name: "GridPower", Values: []wattseek.PowerValue{{DateTime: "2026-12-09T00:05:00", Value: &grid}}},
		{Name: "BatteryPower", Values: []wattseek.PowerValue{{DateTime: "2026-12-09T00:05:00", Value: &battery}}},
		{Name: "LoadPower", Values: []wattseek.PowerValue{{DateTime: "2026-12-09T00:00:00"}}},
	}
	points := wattSeekPowerPoints(series, day)
	if len(points) != 2 || !points[0].TimeStamp.Equal(day) || !points[1].TimeStamp.Equal(day.Add(5*time.Minute)) {
		t.Fatalf("incorrect times: %+v", points)
	}
	if points[0].GenerationPower == nil || *points[0].GenerationPower != 0 || points[0].ConsumptionPower != nil || points[0].GridPower != nil {
		t.Fatalf("missing values or zero handled incorrectly: %+v", points[0])
	}
	point := points[1]
	if point.GenerationPower == nil || *point.GenerationPower != pv || point.GridPower == nil || *point.GridPower != -grid || point.BatteryPower == nil || *point.BatteryPower != -battery {
		t.Fatalf("incorrect series: %+v", point)
	}
}
