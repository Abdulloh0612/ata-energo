-- Сайт мониторинга для клиентов (/monitoring): архив энергии по дням для облаков без истории
-- (WattSeek, i.Solar) и чат клиента с поддержкой.

-- Энергия станции за день, кВт·ч. Пишет фоновый архив: WattSeek — баланс дня из облака,
-- i.Solar — последний за день «сегодня». Для Deye и ValueClouds история берётся прямо из облака.
CREATE TABLE site_energy_days (
    site_id     TEXT NOT NULL,                 -- 's' || provider_sites.id
    day         DATE NOT NULL,                 -- в часовом поясе станции
    production  DOUBLE PRECISION,
    consumption DOUBLE PRECISION,
    purchased   DOUBLE PRECISION,
    feed_in     DOUBLE PRECISION,
    final       BOOLEAN NOT NULL DEFAULT false, -- день закончился и записан целиком
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id, day)
);

CREATE TABLE chat_messages (
    id            BIGSERIAL PRIMARY KEY,
    client_id     BIGINT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    author_id     BIGINT REFERENCES users(id) ON DELETE SET NULL,
    from_client   BOOLEAN NOT NULL,
    author_name   TEXT NOT NULL DEFAULT '',
    body          TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
    via           TEXT NOT NULL DEFAULT 'web' CHECK (via IN ('web','telegram')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at       TIMESTAMPTZ                 -- когда прочитала другая сторона
);
CREATE INDEX chat_messages_client_idx ON chat_messages (client_id, id DESC);
CREATE INDEX chat_messages_unread_idx ON chat_messages (client_id, from_client) WHERE read_at IS NULL;

-- Сообщение клиента уходит сотрудникам в Telegram через общую очередь уведомлений.
-- Ответ сотрудника (Reply на это сообщение бота) по chat_client_id попадает клиенту.
ALTER TABLE telegram_deliveries DROP CONSTRAINT telegram_deliveries_category_check;
ALTER TABLE telegram_deliveries ADD CONSTRAINT telegram_deliveries_category_check
    CHECK (category IN ('incidents','work','inventory','attendance','chat'));
ALTER TABLE telegram_deliveries ADD COLUMN chat_client_id BIGINT REFERENCES clients(id) ON DELETE CASCADE;
CREATE INDEX telegram_deliveries_reply_idx ON telegram_deliveries (chat_id, message_id) WHERE category = 'chat';

ALTER TABLE users ALTER COLUMN notification_preferences
    SET DEFAULT '{"incidents":true,"work":true,"inventory":true,"attendance":true,"chat":true}';
UPDATE users SET notification_preferences = notification_preferences || '{"chat":true}'
    WHERE NOT notification_preferences ? 'chat';
