-- Тариф клиента на электроэнергию: по нему в личном кабинете считается экономия от солнца.
-- residential — простой (бытовой), commercial — коммерческий. Цены за кВт·ч — в types.TariffPrice.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS tariff TEXT NOT NULL DEFAULT 'residential'
    CHECK (tariff IN ('residential','commercial'));
