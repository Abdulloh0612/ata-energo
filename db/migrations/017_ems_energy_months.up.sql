-- Выработка солнца EMS-объекта по месяцам из выгрузки приложения инвертора («Monthly Statistics»).
-- Если месяц есть здесь, итоги за месяц/год/всё время берут это значение вместо суммы по дням.
CREATE TABLE IF NOT EXISTS ems_energy_months (
    gateway_id BIGINT NOT NULL REFERENCES ems_gateways(id) ON DELETE CASCADE,
    month      DATE NOT NULL,                 -- первое число месяца
    pv_kwh     DOUBLE PRECISION NOT NULL,
    source     TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (gateway_id, month)
);
