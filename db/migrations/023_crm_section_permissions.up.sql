ALTER TABLE crm_roles ADD COLUMN data_grants JSONB;
ALTER TABLE crm_roles ADD CONSTRAINT crm_role_data_grants_object
  CHECK (data_grants IS NULL OR jsonb_typeof(data_grants) = 'object');
