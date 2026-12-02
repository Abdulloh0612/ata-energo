-- Облако WattSeek (MAXHUB): гибридные инверторы, данные по API мобильного приложения.
INSERT INTO providers(code,name,adapter,enabled,mock) VALUES ('wattseek','WattSeek','wattseek',true,false)
ON CONFLICT (code) DO NOTHING;
