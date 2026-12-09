ALTER TABLE provider_sites
    ADD COLUMN installed_capacity_kwp DOUBLE PRECISION,
    ADD COLUMN plant_type TEXT,
    ADD COLUMN plant_system_type TEXT;
