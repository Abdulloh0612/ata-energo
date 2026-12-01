-- Облако приложения i.Solar (www.tumcapp.com): инверторы INFINI и др.
INSERT INTO providers(code,name,adapter,enabled,mock) VALUES ('isolar','i.Solar','isolar',true,false)
ON CONFLICT (code) DO NOTHING;
-- Накопленная выработка станции по дням (снимок «за всё время» на конец дня): из неё считаем неделю/месяц/год
-- для облаков, которые отдают только «сегодня» и «всего».
CREATE TABLE IF NOT EXISTS provider_energy_snapshots (
    site_id   TEXT NOT NULL,           -- sNNN
    day       DATE NOT NULL,
    total_kwh DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (site_id, day)
);
