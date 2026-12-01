-- EMS-шлюзы на объектах (GateWay-Tool / EMU), доступные через туннель FRP.
CREATE TABLE ems_gateways (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    -- адрес API шлюза со стороны сервера, например http://172.17.0.1:20001
    base_url TEXT NOT NULL UNIQUE,
    -- публичный адрес полного интерфейса шлюза (настройки), например https://ems.ataenergo.kg
    ui_url TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    online BOOLEAN NOT NULL DEFAULT FALSE,
    last_seen_at TIMESTAMPTZ,
    last_error TEXT NOT NULL DEFAULT '',
    -- последнее состояние: версия, CPU, память, диск, температура, процессы
    status JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Журнал команд шлюзу: кто, что и с каким результатом.
CREATE TABLE ems_gateway_actions (
    id BIGSERIAL PRIMARY KEY,
    gateway_id BIGINT NOT NULL REFERENCES ems_gateways(id) ON DELETE CASCADE,
    actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL CHECK (action IN ('reboot','restart_fert','sync_time')),
    ok BOOLEAN NOT NULL,
    result TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ems_gateway_actions_gateway_idx ON ems_gateway_actions(gateway_id, created_at DESC);
