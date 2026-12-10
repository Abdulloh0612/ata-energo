CREATE TABLE price_offers (
    id text PRIMARY KEY,
    revision integer NOT NULL DEFAULT 1,
    offer jsonb NOT NULL
);

-- Totals are the published quotes, including optional lines and source rounding.
INSERT INTO price_offers (id, offer) VALUES
('10-6-pv', $offer${
  "title": "Blue Carbon 10,6 кВт · с PV",
  "description": "Blue Carbon 10,6 кВт, 1 фазный. Cолнечных панелей: 21 шт 3стр",
  "kw": 10.6,
  "pv": true,
  "phases": 1,
  "equipment": [
    {
      "kind": "PV-панели",
      "model": "BC 610w Bifacial",
      "spec": "610 Вт",
      "quantity": "21 шт",
      "unitPrice": "17500",
      "amount": "367500"
    },
    {
      "kind": "Инвертор",
      "model": "BCT-HGL-10.6kW",
      "spec": "10.6 кВт",
      "quantity": "1 шт",
      "unitPrice": "145500",
      "amount": "145500"
    },
    {
      "kind": "Аккумулятор",
      "model": "BCT-Smart-300Ah",
      "spec": "15 кВт",
      "quantity": "1 шт",
      "unitPrice": "185100",
      "amount": "185100"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH10kW (2хС63 AC, 1хRCD AC, 3хDC, 3хSPD, 1xFE)",
      "spec": "15 кВт",
      "quantity": "1 шт",
      "unitPrice": "15000",
      "amount": "15000"
    },
    {
      "kind": "Коннектор PV",
      "model": "MC4, JD-FR-PCB4",
      "spec": "1500V",
      "quantity": "10 шт",
      "unitPrice": "100",
      "amount": "1000"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FT-C140",
      "spec": "40 мм, централь",
      "quantity": "36 шт",
      "unitPrice": "60",
      "amount": "2160"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FR-E5030",
      "spec": "40 мм, боковая",
      "quantity": "12 шт",
      "unitPrice": "60",
      "amount": "720"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3х4мм2",
      "spec": "15 кВт",
      "quantity": "3 м",
      "unitPrice": "166,60",
      "amount": "500"
    },
    {
      "kind": "Проводка",
      "model": "Solar cable 4mm (red-black)",
      "spec": "20 кВт",
      "quantity": "100 м",
      "unitPrice": "130",
      "amount": "13000"
    },
    {
      "kind": "Рельс",
      "model": "Алюм, 48х28мм",
      "spec": "240 мм",
      "quantity": "21 шт",
      "unitPrice": "1270",
      "amount": "26670"
    },
    {
      "kind": "Рельс",
      "model": "Нержав. сталь оцинкованная U-образный, 41х41х2мм",
      "spec": "300мм",
      "quantity": "11 шт",
      "unitPrice": "800",
      "amount": "8800"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "встроен в инвертор"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка PV-панелей (рельсы, прижимы, монтаж проводки)",
      "description": "Установка на кровле, крыше, другое",
      "price": "114000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 765950,
  "equipmentUSD": 0,
  "installationTotal": 150000,
  "total": 915950,
  "totalUSD": 0,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('12-4-no-pv', $offer${
  "title": "AUX 12,4 кВт · без PV",
  "description": "12.4 кВт, 1х фазный. Без солнечных панелей",
  "kw": 12.4,
  "pv": false,
  "phases": 1,
  "equipment": [
    {
      "kind": "Инвертор",
      "model": "AUX 6.2kW Single phase",
      "spec": "6.2 kWt",
      "quantity": "2 шт",
      "unitPrice": "51000",
      "amount": "102000"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-314Ah",
      "spec": "16 кВт",
      "quantity": "1 шт",
      "unitPrice": "147000",
      "amount": "147000"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH12kW (4хС32 1PH AC, 1xAVR1P32, 1xFE)",
      "spec": "15 кВт",
      "quantity": "1 шт",
      "unitPrice": "15000",
      "amount": "15000"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3x4мм2",
      "spec": "15 кВт",
      "quantity": "6 м",
      "unitPrice": "250",
      "amount": "1500"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "25000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 265500,
  "equipmentUSD": 3017,
  "installationTotal": 51000,
  "total": 316500,
  "totalUSD": 3597,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('12-4-pv', $offer${
  "title": "AUX 12,4 кВт · с PV",
  "description": "12.4 кВт, 1х фазный. Солнечных панелей: 24 шт (4 string)",
  "kw": 12.4,
  "pv": true,
  "phases": 1,
  "equipment": [
    {
      "kind": "PV-панели",
      "model": "BCT 61w Bifacial",
      "spec": "610 Bт",
      "quantity": "24шт",
      "unitPrice": "17500",
      "amount": "420000"
    },
    {
      "kind": "Инвертор",
      "model": "AUX 6.2kW Single phase",
      "spec": "6.2 kWt",
      "quantity": "2 шт",
      "unitPrice": "51000",
      "amount": "102000"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-314Ah",
      "spec": "16 кВт",
      "quantity": "1 шт",
      "unitPrice": "147000",
      "amount": "147000"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH12kW (4хС32 1PH AC, 1xAVR1P32, 1xFE) (4хDCA, 4xSPD)",
      "spec": "15 кВт",
      "quantity": "1 шт",
      "unitPrice": "20000",
      "amount": "20000"
    },
    {
      "kind": "Коннектор PV",
      "model": "MC4, JD-FR-PCB4",
      "spec": "500V",
      "quantity": "8 шт",
      "unitPrice": "100",
      "amount": "800"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FT-C140",
      "spec": "40мм, централь",
      "quantity": "40 шт",
      "unitPrice": "60",
      "amount": "2400"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FR-E5030",
      "spec": "40мм, боковая",
      "quantity": "16 шт",
      "unitPrice": "60",
      "amount": "960"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3x4мм2",
      "spec": "15 кВт",
      "quantity": "6 м",
      "unitPrice": "250",
      "amount": "1500"
    },
    {
      "kind": "Проводка",
      "model": "Solar cable 4mm (red-black)",
      "spec": "15 кВт",
      "quantity": "160 м",
      "unitPrice": "130",
      "amount": "20800"
    },
    {
      "kind": "Рельс",
      "model": "Алюм, 48x28мм",
      "spec": "240 мм",
      "quantity": "24 шт",
      "unitPrice": "1270",
      "amount": "30480"
    },
    {
      "kind": "Рельс (дополнительно)",
      "model": "Нержав. сталь оцинкованная U-образ, 41x41 x2мм",
      "spec": "300мм",
      "quantity": "32 шт",
      "unitPrice": "800",
      "amount": "(25600)"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка PV-панелей (рельсы, прижимы, монтаж проводки)",
      "description": "Установка на кровле, крыше, другое",
      "price": "130000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 745940,
  "equipmentUSD": 8476,
  "installationTotal": 166000,
  "total": 911940,
  "totalUSD": 10363,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('15-no-pv', $offer${
  "title": "Auxsol 15 кВт · без PV",
  "description": "15 кВт, 3х фазный. Без солнечных панелей",
  "kw": 15,
  "pv": false,
  "phases": 3,
  "equipment": [
    {
      "kind": "Инвертор",
      "model": "Auxsol ASG-15TL-ZL",
      "spec": "15 kWt",
      "quantity": "1 шт",
      "unitPrice": "270000",
      "amount": "270000"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-314Ah",
      "spec": "16 кВт",
      "quantity": "1 шт",
      "unitPrice": "147000",
      "amount": "147000"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE3PH15kW (2хС63 3PH AC, 1xAVR3P63, 1xFE)",
      "spec": "15 кВт",
      "quantity": "1 шт",
      "unitPrice": "18000",
      "amount": "18000"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3x4мм2",
      "spec": "15 кВт",
      "quantity": "6 м",
      "unitPrice": "250",
      "amount": "1500"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 436500,
  "equipmentUSD": 4960,
  "installationTotal": 41000,
  "total": 477500,
  "totalUSD": 5426,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('15-pv-3akb', $offer${
  "title": "Auxsol 15 кВт · с PV · 3 АКБ",
  "description": "15 кВт, 3х фазный. Солнечных панелей: 24 шт (4 string)",
  "kw": 15,
  "pv": true,
  "phases": 3,
  "equipment": [
    {
      "kind": "PV-панели",
      "model": "BCT 61w Bifacial",
      "spec": "610 Bт",
      "quantity": "24шт",
      "unitPrice": "17500",
      "amount": "420000"
    },
    {
      "kind": "Инвертор",
      "model": "Auxsol ASG-15TL-ZL",
      "spec": "15 kWt",
      "quantity": "1 шт",
      "unitPrice": "270000",
      "amount": "270000"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-314Ah",
      "spec": "16 кВт",
      "quantity": "3 шт",
      "unitPrice": "147000",
      "amount": "441 000"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE3PH15kW (2хС63 3PH AC, 1xAVR3P63, 1xFE) (4хDCA, 4xSPD)",
      "spec": "15 кВт",
      "quantity": "1 шт",
      "unitPrice": "22000",
      "amount": "22000"
    },
    {
      "kind": "Коннектор PV",
      "model": "MC4, JD-FR-PCB4",
      "spec": "500V",
      "quantity": "8 шт",
      "unitPrice": "100",
      "amount": "800"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FT-C140",
      "spec": "40мм, централь",
      "quantity": "40 шт",
      "unitPrice": "60",
      "amount": "2400"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FR-E5030",
      "spec": "40мм, боковая",
      "quantity": "16 шт",
      "unitPrice": "60",
      "amount": "960"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3x4мм2",
      "spec": "15 кВт",
      "quantity": "6 м",
      "unitPrice": "250",
      "amount": "1500"
    },
    {
      "kind": "Проводка",
      "model": "Solar cable 4mm (red-black)",
      "spec": "15 кВт",
      "quantity": "160 м",
      "unitPrice": "130",
      "amount": "20800"
    },
    {
      "kind": "Рельс",
      "model": "Алюм, 48x28мм",
      "spec": "240 мм",
      "quantity": "24 шт",
      "unitPrice": "1270",
      "amount": "30480"
    },
    {
      "kind": "Рельс (дополнительно)",
      "model": "Нержав. сталь оцинкованная U-образ, 41x41 x2мм",
      "spec": "300мм",
      "quantity": "32 шт",
      "unitPrice": "800",
      "amount": "(25600)"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка PV-панелей (рельсы, прижимы, монтаж проводки)",
      "description": "Установка на кровле, крыше, другое",
      "price": "150000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 1235540,
  "equipmentUSD": 14129,
  "installationTotal": 191000,
  "total": 1426540,
  "totalUSD": 16312,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('15-pv-1akb', $offer${
  "title": "Auxsol 15 кВт · с PV · 1 АКБ",
  "description": "15 кВт, 3х фазный. Солнечных панелей: 24 шт (4 string)",
  "kw": 15,
  "pv": true,
  "phases": 3,
  "equipment": [
    {
      "kind": "PV-панели",
      "model": "BCT 61w Bifacial",
      "spec": "610 Bт",
      "quantity": "24шт",
      "unitPrice": "17500",
      "amount": "420000"
    },
    {
      "kind": "Инвертор",
      "model": "Auxsol ASG-15TL-ZL",
      "spec": "15 kWt",
      "quantity": "1 шт",
      "unitPrice": "270000",
      "amount": "270000"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-314Ah",
      "spec": "16 кВт",
      "quantity": "1 шт",
      "unitPrice": "147000",
      "amount": "147000"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE3PH15kW (2хС63 3PH AC, 1xAVR3P63, 1xFE) (4хDCA, 4xSPD)",
      "spec": "15 кВт",
      "quantity": "1 шт",
      "unitPrice": "22000",
      "amount": "22000"
    },
    {
      "kind": "Коннектор PV",
      "model": "MC4, JD-FR-PCB4",
      "spec": "500V",
      "quantity": "8 шт",
      "unitPrice": "100",
      "amount": "800"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FT-C140",
      "spec": "40мм, централь",
      "quantity": "40 шт",
      "unitPrice": "60",
      "amount": "2400"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FR-E5030",
      "spec": "40мм, боковая",
      "quantity": "16 шт",
      "unitPrice": "60",
      "amount": "960"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3x4мм2",
      "spec": "15 кВт",
      "quantity": "6 м",
      "unitPrice": "250",
      "amount": "1500"
    },
    {
      "kind": "Проводка",
      "model": "Solar cable 4mm (red-black)",
      "spec": "15 кВт",
      "quantity": "160 м",
      "unitPrice": "130",
      "amount": "20800"
    },
    {
      "kind": "Рельс",
      "model": "Алюм, 48x28мм",
      "spec": "240 мм",
      "quantity": "24 шт",
      "unitPrice": "1270",
      "amount": "30480"
    },
    {
      "kind": "Рельс (дополнительно)",
      "model": "Нержав. сталь оцинкованная U-образ, 41x41 x2мм",
      "spec": "300мм",
      "quantity": "32 шт",
      "unitPrice": "800",
      "amount": "(25600)"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка PV-панелей (рельсы, прижимы, монтаж проводки)",
      "description": "Установка на кровле, крыше, другое",
      "price": "150000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 915940,
  "equipmentUSD": 10408,
  "installationTotal": 186000,
  "total": 1101940,
  "totalUSD": 12520,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('18-no-pv', $offer${
  "title": "AUX 18 кВт · без PV",
  "description": "18 кВт, 1х фазный. Без солнечных панелей",
  "kw": 18,
  "pv": false,
  "phases": 1,
  "equipment": [
    {
      "kind": "Инвертор",
      "model": "AUX 12kVA Single phase",
      "spec": "2x9 kWt",
      "quantity": "2 шт",
      "unitPrice": "77000",
      "amount": "154000"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-314Ah",
      "spec": "16 кВт",
      "quantity": "1 шт",
      "unitPrice": "147000",
      "amount": "147000"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH12kW (4хС32 1PH AC, 1xAVR1P32, 1xFE)",
      "spec": "22 кВт",
      "quantity": "1 шт",
      "unitPrice": "18000",
      "amount": "18000"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3x4мм2",
      "spec": "15 кВт",
      "quantity": "6 м",
      "unitPrice": "250",
      "amount": "1500"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 320500,
  "equipmentUSD": 3642,
  "installationTotal": 41000,
  "total": 362000,
  "totalUSD": 4114,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('18-pv', $offer${
  "title": "AUX 18 кВт · с PV",
  "description": "18 кВт, 1х фазный. Солнечных панелей: 30 шт (4 string)",
  "kw": 18,
  "pv": true,
  "phases": 1,
  "equipment": [
    {
      "kind": "PV-панели",
      "model": "BCT 61w Bifacial",
      "spec": "610 Bт",
      "quantity": "30шт",
      "unitPrice": "17500",
      "amount": "525000"
    },
    {
      "kind": "Инвертор",
      "model": "AUX 12kVA Single phase",
      "spec": "2x9 kWt",
      "quantity": "2 шт",
      "unitPrice": "77000",
      "amount": "154000"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-314Ah",
      "spec": "16 кВт",
      "quantity": "1 шт",
      "unitPrice": "147000",
      "amount": "147000"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH12kW (4хС32 1PH AC, 1xAVR1P32, 1xFE) (4хDCA, 4xSPD)",
      "spec": "22 кВт",
      "quantity": "1 шт",
      "unitPrice": "23000",
      "amount": "23000"
    },
    {
      "kind": "Коннектор PV",
      "model": "MC4, JD-FR-PCB4",
      "spec": "500V",
      "quantity": "8 шт",
      "unitPrice": "100",
      "amount": "800"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FT-C140",
      "spec": "40мм, централь",
      "quantity": "40 шт",
      "unitPrice": "60",
      "amount": "2400"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FR-E5030",
      "spec": "40мм, боковая",
      "quantity": "16 шт",
      "unitPrice": "60",
      "amount": "960"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3x4мм2",
      "spec": "15 кВт",
      "quantity": "6 м",
      "unitPrice": "250",
      "amount": "1500"
    },
    {
      "kind": "Проводка",
      "model": "Solar cable 4mm (red-black)",
      "spec": "15 кВт",
      "quantity": "160 м",
      "unitPrice": "130",
      "amount": "20800"
    },
    {
      "kind": "Рельс",
      "model": "Алюм, 48x28мм",
      "spec": "240 мм",
      "quantity": "24 шт",
      "unitPrice": "1270",
      "amount": "30480"
    },
    {
      "kind": "Рельс (дополнительно)",
      "model": "Нержав. сталь оцинкованная U-образ, 41x41 x2мм",
      "spec": "300мм",
      "quantity": "32 шт",
      "unitPrice": "800",
      "amount": "(25600)"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка PV-панелей (рельсы, прижимы, монтаж проводки)",
      "description": "Установка на кровле, крыше, другое",
      "price": "170000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 905940,
  "equipmentUSD": 10294,
  "installationTotal": 211000,
  "total": 1116940,
  "totalUSD": 12692,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('5-no-pv', $offer${
  "title": "AtaEnergo 5 кВт · без PV",
  "description": "AtaEnergo 5 кВт, 1 фазный. Без солнечных панелей",
  "kw": 5,
  "pv": false,
  "phases": 1,
  "equipment": [
    {
      "kind": "Инвертор",
      "model": "GA-6548-48V",
      "spec": "4500 Вт",
      "quantity": "1 шт",
      "unitPrice": "51200",
      "amount": "51200"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-100AH",
      "spec": "5 кВт",
      "quantity": "1 шт",
      "unitPrice": "85400",
      "amount": "85400"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH10kW (2хС32 AC, 1хRCD AC 1xFE)",
      "spec": "5 кВт",
      "quantity": "1 шт",
      "unitPrice": "10000",
      "amount": "10000"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3х4мм2",
      "spec": "5 кВт",
      "quantity": "3 м",
      "unitPrice": "166,60",
      "amount": "500"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 147100,
  "equipmentUSD": 0,
  "installationTotal": 41000,
  "total": 188100,
  "totalUSD": 0,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('5-pv', $offer${
  "title": "AtaEnergo 5 кВт · с PV",
  "description": "AtaEnergo 5 кВт, 1 фазный. Солнечных панелей 10 шт",
  "kw": 5,
  "pv": true,
  "phases": 1,
  "equipment": [
    {
      "kind": "Pv-панели",
      "model": "BC 61w Bifacial",
      "spec": "610 Bт",
      "quantity": "10шт",
      "unitPrice": "17500",
      "amount": "175000"
    },
    {
      "kind": "Инвертор",
      "model": "GA-6548-48V",
      "spec": "4500 Вт",
      "quantity": "1 шт",
      "unitPrice": "51200",
      "amount": "51200"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-100AH",
      "spec": "5 кВт",
      "quantity": "1 шт",
      "unitPrice": "85400",
      "amount": "85400"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH10kW (2хС32 AC, 1хRCD AC 1xFE)",
      "spec": "5 кВт",
      "quantity": "1 шт",
      "unitPrice": "10000",
      "amount": "10000"
    },
    {
      "kind": "Конектор PV",
      "model": "MC4, JD-FR-PCB4",
      "spec": "500V",
      "quantity": "4 шт",
      "unitPrice": "100",
      "amount": "400"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FT-C140",
      "spec": "40мм, централь",
      "quantity": "18 шт",
      "unitPrice": "60",
      "amount": "1080"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FR-E5030",
      "spec": "40мм, боковвая",
      "quantity": "10 шт",
      "unitPrice": "60",
      "amount": "600"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3x4мм2",
      "spec": "5 кВт",
      "quantity": "3 м",
      "unitPrice": "166,60",
      "amount": "500"
    },
    {
      "kind": "Проводка",
      "model": "Solar cabel 4mm (red-blak)",
      "spec": "10 кВт",
      "quantity": "65 м",
      "unitPrice": "130",
      "amount": "8450"
    },
    {
      "kind": "Рельс",
      "model": "Алюм, 48x28мм",
      "spec": "240 мм",
      "quantity": "10 шт",
      "unitPrice": "1270",
      "amount": "12700"
    },
    {
      "kind": "Рельс",
      "model": "Нержав. стал оцинкованная U-образный, 41x41 x2мм",
      "spec": "300мм",
      "quantity": "5 шт",
      "unitPrice": "800",
      "amount": "4000"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 349330,
  "equipmentUSD": 0,
  "installationTotal": 41000,
  "total": 390330,
  "totalUSD": 0,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('8-5-no-pv', $offer${
  "title": "AtaEnergo 8,5 кВт · без PV",
  "description": "AtaEnergo 8.5 кВт, 1 фазный. Без солнечных панелей",
  "kw": 8.5,
  "pv": false,
  "phases": 1,
  "equipment": [
    {
      "kind": "Инвертор",
      "model": "GA-12048-48V",
      "spec": "8.5 кВт",
      "quantity": "1 шт",
      "unitPrice": "65000",
      "amount": "65000"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-314Ah",
      "spec": "16 кВт",
      "quantity": "1 шт",
      "unitPrice": "147000",
      "amount": "147000"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH10kW (2хС50 AC, 1хRCD AC 1xFE)",
      "spec": "10 кВт",
      "quantity": "1 шт",
      "unitPrice": "10000",
      "amount": "10000"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3х4мм2",
      "spec": "15 кВт",
      "quantity": "3 м",
      "unitPrice": "166,60",
      "amount": "500"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 222500,
  "equipmentUSD": 0,
  "installationTotal": 36000,
  "total": 263500,
  "totalUSD": 0,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('8-5-pv', $offer${
  "title": "AtaEnergo 8,5 кВт · с PV",
  "description": "8,5 кВт, 1 фазный. Cолнечных панелей: 16 шт",
  "kw": 8.5,
  "pv": true,
  "phases": 1,
  "equipment": [
    {
      "kind": "PV-панели",
      "model": "Hisem 600w Bifacial",
      "spec": "600 Вт",
      "quantity": "16 шт",
      "unitPrice": "14880",
      "amount": "238080"
    },
    {
      "kind": "Инвертор",
      "model": "GA-12048-48V",
      "spec": "8.5 кВт",
      "quantity": "1 шт",
      "unitPrice": "65000",
      "amount": "65000"
    },
    {
      "kind": "Аккумулятор",
      "model": "KT51.2V-314Ah",
      "spec": "16 кВт",
      "quantity": "1 шт",
      "unitPrice": "147000",
      "amount": "147000"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH10kW (2хС50 AC, 1хRCD AC, 2хDC, 2хSPD)",
      "spec": "10 кВт",
      "quantity": "1 шт",
      "unitPrice": "10000",
      "amount": "10000"
    },
    {
      "kind": "Коннектор PV",
      "model": "MC4, JD-FR-PCB4",
      "spec": "1500V",
      "quantity": "6 шт",
      "unitPrice": "100",
      "amount": "600"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FT-C140",
      "spec": "40 мм, централь",
      "quantity": "28 шт",
      "unitPrice": "60",
      "amount": "1680"
    },
    {
      "kind": "Прижим",
      "model": "Алюм, JD-FR-E5030",
      "spec": "40 мм, боковая",
      "quantity": "8 шт",
      "unitPrice": "60",
      "amount": "480"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3х4мм2",
      "spec": "15 кВт",
      "quantity": "3 м",
      "unitPrice": "166,60",
      "amount": "500"
    },
    {
      "kind": "Проводка",
      "model": "Solar cable 4mm (red-black)",
      "spec": "20 кВт",
      "quantity": "100 м",
      "unitPrice": "130",
      "amount": "13000"
    },
    {
      "kind": "Рельс",
      "model": "Алюм, 48х28мм",
      "spec": "240 мм",
      "quantity": "16 шт",
      "unitPrice": "1270",
      "amount": "20320"
    },
    {
      "kind": "Рельс",
      "model": "Нержав. сталь оцинкованная U-образный, 41х41х2мм",
      "spec": "300мм",
      "quantity": "8шт",
      "unitPrice": "800",
      "amount": "6400"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "5000"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "3000"
    },
    {
      "name": "Установка PV-панелей (рельсы, прижимы, монтаж проводки)",
      "description": "Установка на кровле, крыше, другое",
      "price": "75000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 503060,
  "equipmentUSD": 0,
  "installationTotal": 109000,
  "total": 612060,
  "totalUSD": 0,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb),
('10-6-no-pv', $offer${
  "title": "AtaEnergo 10,6 кВт · без PV",
  "description": "AtaEnergo 10.6 кВт, 1 фазный. Без солнечных панелей",
  "kw": 10.6,
  "pv": false,
  "phases": 1,
  "equipment": [
    {
      "kind": "Инвертор",
      "model": "BC BCT-HGL-10.6kW",
      "spec": "10.6 кВт",
      "quantity": "1 шт",
      "unitPrice": "145500",
      "amount": "145500"
    },
    {
      "kind": "Аккумулятор",
      "model": "BCT-Smart-v48-300Ah",
      "spec": "15 кВт",
      "quantity": "1 шт",
      "unitPrice": "185100",
      "amount": "185100"
    },
    {
      "kind": "Щит АС/DC",
      "model": "FB AE1PH10kW (2хС63 AC, 1хRCD AC 1xFE)",
      "spec": "15 кВт",
      "quantity": "1 шт",
      "unitPrice": "10000",
      "amount": "10000"
    },
    {
      "kind": "Проводка",
      "model": "NYM 3х4мм2",
      "spec": "15 кВт",
      "quantity": "3 м",
      "unitPrice": "166,60",
      "amount": "500"
    }
  ],
  "extras": [
    {
      "name": "USB-WiFi Dongle для мониторинга iOS/Android",
      "price": "встроен в инвертор"
    }
  ],
  "installation": [
    {
      "name": "Проектировка системы",
      "description": "(Осмотр помещения и проводки)",
      "price": "5000"
    },
    {
      "name": "Установка инвертора",
      "description": "(Установка на кронштейны)",
      "price": "15000з"
    },
    {
      "name": "Установка аккумулятора",
      "description": "(Подключение BMS, настройка)",
      "price": "5000"
    },
    {
      "name": "Установка щита АС",
      "description": "Коммутация силовых линий",
      "price": "3000"
    },
    {
      "name": "Установка заземления",
      "description": "Установка 3х точечного контура",
      "price": "6000"
    },
    {
      "name": "Установка USB-WiFi",
      "description": "Настройка аккаунта, подключение к диспетчерской",
      "price": "2000"
    }
  ],
  "equipmentTotal": 341100,
  "equipmentUSD": 0,
  "installationTotal": 36000,
  "total": 377100,
  "totalUSD": 0,
  "terms": "Стоимость доставки оборудования до объекта установки не включена в общую. В случае установки оборудования нашими инженерами, доставка осуществляется за наш счет. Материалы, которые могут понадобиться в процессе установки, оплачиваются отдельно, равно как и дополнительные услуги по электромонтажу."
}$offer$::jsonb);
