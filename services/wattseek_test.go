package services

import (
	"testing"

	"ata-energo/pkg/wattseek"
)

func TestNormalizeWattSeekSite(t *testing.T) {
	plant := wattseek.Plant{
		PlantID: "123", PlantName: "Station", Address: " Test address ",
		Location: " 76.5, 43.2 ", Capacity: "18.5", PlantType: "RESIDENTIAL",
		PlantSystemType: "PV_GRID_LOAD_BAT", PlantConnectState: "NORMAL",
	}
	site := normalizeWattSeekSite(plant)
	if site.ExternalID != "123" || site.Name != "Station (WattSeek)" || site.Address != "Test address" || site.Status != "normal" {
		t.Fatalf("unexpected site: %+v", site)
	}
	if site.Latitude == nil || *site.Latitude != 43.2 || site.Longitude == nil || *site.Longitude != 76.5 {
		t.Fatalf("unexpected coordinates: %+v", site)
	}
	if site.InstalledCapacityKWP == nil || *site.InstalledCapacityKWP != 18.5 || site.PlantType != "RESIDENTIAL" || site.PlantSystemType != "PV_GRID_LOAD_BAT" {
		t.Fatalf("unexpected plant details: %+v", site)
	}
}

func TestNormalizeWattSeekSiteSkipsPlaceholderLocation(t *testing.T) {
	for _, plant := range []wattseek.Plant{
		{Address: " Unknown Address ", Location: "110,35"},
		{Location: "45,91"},
		{Location: "Inf,42"},
		{Location: "76,NaN"},
		{Location: "0,0"},
		{Location: "76,43,9"},
	} {
		plant.Capacity = "+Inf"
		site := normalizeWattSeekSite(plant)
		if site.Latitude != nil || site.Longitude != nil || site.Address != "" || site.InstalledCapacityKWP != nil {
			t.Fatalf("accepted invalid details for plant %+v: %+v", plant, site)
		}
	}
}
