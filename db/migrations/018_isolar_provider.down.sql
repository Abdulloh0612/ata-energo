DROP TABLE IF EXISTS provider_energy_snapshots;
DELETE FROM providers WHERE code='isolar' AND NOT EXISTS (SELECT 1 FROM vendor_accounts WHERE vendor='isolar');
