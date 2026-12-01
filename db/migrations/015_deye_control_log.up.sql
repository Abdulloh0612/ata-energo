-- Журнал удалённых изменений настроек инверторов Deye из диспетчерской
CREATE TABLE IF NOT EXISTS deye_control_log (
    id          BIGSERIAL PRIMARY KEY,
    site_id     TEXT NOT NULL,                 -- ID объекта каталога (s123)
    device_id   BIGINT NOT NULL,               -- ID устройства Deye
    device_sn   TEXT NOT NULL DEFAULT '',
    command     TEXT NOT NULL,                 -- work-mode, power, tou, ...
    request     JSONB NOT NULL DEFAULT '{}'::jsonb,
    before      JSONB,                         -- значения до изменения (как их видел оператор)
    ok          BOOLEAN NOT NULL DEFAULT false,
    order_id    BIGINT,
    order_status INT,                          -- статус заказа Deye (обновляется при проверке)
    result      TEXT NOT NULL DEFAULT '',
    user_id     BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deye_control_log_device ON deye_control_log (site_id, device_id, created_at DESC);
