-- Выработка солнца EMS-объекта по дням, загруженная вручную (выгрузка из приложения инвертора),
-- пока шлюз не читает счётчики инвертора. Для дней из этой таблицы итоги берут её, а не историю шлюза.
CREATE TABLE IF NOT EXISTS ems_energy_days (
    gateway_id BIGINT NOT NULL REFERENCES ems_gateways(id) ON DELETE CASCADE,
    day        DATE NOT NULL,
    pv_kwh     DOUBLE PRECISION NOT NULL,
    source     TEXT NOT NULL DEFAULT '',      -- откуда цифра, например файл выгрузки
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (gateway_id, day)
);
