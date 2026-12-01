-- Журнал действий в интерфейсе EMS-шлюза (запросы через nginx ems.ataenergo.kg)
CREATE TABLE IF NOT EXISTS ems_audit_events (
    id         BIGSERIAL PRIMARY KEY,
    gateway_id BIGINT REFERENCES ems_gateways(id) ON DELETE SET NULL,
    at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    username   TEXT NOT NULL DEFAULT '',
    ip         TEXT NOT NULL DEFAULT '',
    method     TEXT NOT NULL DEFAULT '',
    uri        TEXT NOT NULL DEFAULT '',
    kind       TEXT NOT NULL DEFAULT 'view',   -- view | command | config | control | file | login | other
    summary    TEXT NOT NULL DEFAULT '',
    body       TEXT NOT NULL DEFAULT '',
    ua         TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ems_audit_events_gw_at ON ems_audit_events (gateway_id, at DESC);

-- Записи сессий (rrweb): сессия = одна вкладка браузера
CREATE TABLE IF NOT EXISTS ems_rec_sessions (
    id         TEXT PRIMARY KEY,
    gateway_id BIGINT REFERENCES ems_gateways(id) ON DELETE SET NULL,
    username   TEXT NOT NULL DEFAULT '',
    ip         TEXT NOT NULL DEFAULT '',
    ua         TEXT NOT NULL DEFAULT '',
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    events     INT NOT NULL DEFAULT 0,
    bytes      BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ems_rec_sessions_gw_started ON ems_rec_sessions (gateway_id, started_at DESC);

CREATE TABLE IF NOT EXISTS ems_rec_chunks (
    session_id TEXT NOT NULL REFERENCES ems_rec_sessions(id) ON DELETE CASCADE,
    seq        INT NOT NULL,
    at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    data       BYTEA NOT NULL,             -- gzip(JSON-массив событий rrweb)
    PRIMARY KEY (session_id, seq)
);
