UPDATE users SET notification_preferences = notification_preferences - 'chat';
ALTER TABLE users ALTER COLUMN notification_preferences
    SET DEFAULT '{"incidents":true,"work":true,"inventory":true,"attendance":true}';

DELETE FROM telegram_deliveries WHERE category = 'chat';
DROP INDEX IF EXISTS telegram_deliveries_reply_idx;
ALTER TABLE telegram_deliveries DROP COLUMN IF EXISTS chat_client_id;
ALTER TABLE telegram_deliveries DROP CONSTRAINT telegram_deliveries_category_check;
ALTER TABLE telegram_deliveries ADD CONSTRAINT telegram_deliveries_category_check
    CHECK (category IN ('incidents','work','inventory','attendance'));

DROP TABLE IF EXISTS chat_messages;
DROP TABLE IF EXISTS site_energy_days;
