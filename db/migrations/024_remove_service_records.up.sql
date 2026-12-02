-- Databases migrated on new_edits may already have dropped these tables at version 021.
DROP TABLE IF EXISTS service_record_files;
DROP TABLE IF EXISTS service_records;

-- Backfill WattSeek when version 021 was applied on new_edits.
INSERT INTO providers(code,name,adapter,enabled,mock) VALUES ('wattseek','WattSeek','wattseek',true,false)
ON CONFLICT (code) DO NOTHING;
