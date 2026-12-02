import { useState } from "react";
import { useList, useSession, type Site } from "./core";
import { SiteTiles } from "./site-tiles";
import { CardHead, PageHead } from "./ui";
import { TelemetryChart, type HistorySample, type Period } from "./visuals";

type GenerationTotals = {
  deye_power_w?: Record<string, number>;
  daily_kwh?: Record<string, number>;
  today_kwh: number;
  week_kwh: number;
  month_kwh: number;
  year_kwh: number;
  total_kwh: number;
  sites: number;
  failed: string[];
  fetched_at: string;
};
// кВт·ч до 1000, дальше МВт·ч
function energy(kwh: number) {
  const mwh = Math.abs(kwh) >= 1000;
  const n = mwh ? kwh / 1000 : kwh;
  return {
    value: n.toLocaleString("ru-RU", { maximumFractionDigits: mwh ? 2 : 1 }),
    unit: mwh ? "МВт·ч" : "кВт·ч",
  };
}
// Выработка всех облачных объектов (Deye, ValueClouds) по календарным периодам
function GenerationTotalsRow({ q }: { q: ReturnType<typeof useList<GenerationTotals>> }) {
  if (q.isError) return <p className="muted gen-totals-note">Сводная выработка недоступна.</p>;
  const t = q.data;
  const cells: [string, number | undefined][] = [
    ["Сегодня", t?.today_kwh],
    ["Неделя", t?.week_kwh],
    ["Месяц", t?.month_kwh],
    ["Год", t?.year_kwh],
    ["За всё время", t?.total_kwh],
  ];
  return (
    <div className="gen-totals">
      <div className="gen-totals-grid">
        {cells.map(([label, kwh]) => {
          const e = kwh == null ? null : energy(kwh);
          return (
            <div key={label} className={"gen-total" + (label === "За всё время" ? " all" : "")}>
              <span>{label}</span>
              <strong>
                {e ? e.value : "—"}
                {e && <small> {e.unit}</small>}
              </strong>
            </div>
          );
        })}
      </div>
      {t && (
        <div className="muted gen-totals-note">
          Объектов в сумме: {t.sites}
          {" · неделя с понедельника"}
          {t.failed.length > 0 && <details><summary>Источник не ответил: {t.failed.length}</summary>{t.failed.join(", ")}</details>}
        </div>
      )}
    </div>
  );
}
export function Generation({ initial = "day" }: { initial?: Period }) {
  const [period, setPeriod] = useState<Period>(initial);
  const [dailyMode, setDailyMode] = useState<"power" | "daily">();
  const staff = useSession().me.role !== "user";
  const q = useList<HistorySample[]>(
    "/crm/generation?period=" + period,
    true,
    120000,
  );
  const totals = useList<GenerationTotals>("/crm/generation/totals", staff, 600000);
  const hasLocalPower = q.data?.some((value) => value.power != null);
  const cloudPower = Object.entries(totals.data?.deye_power_w ?? {}).map(([seconds, power]) => ({
    timestamp: Number(seconds) * 1000, power,
  }));
  const daily = totals.data?.daily_kwh ?? {};
  const hasDaily = Object.keys(daily).length > 0;
  const useCloudPower = !hasLocalPower && period === "day" && cloudPower.length > 0;
  const showDaily = hasDaily && (dailyMode === "daily" || dailyMode == null && !q.isPending && !hasLocalPower && !useCloudPower);
  return (
    <section className="card chartcard">
      <CardHead title="Генерация энергии" />
      {staff && <GenerationTotalsRow q={totals} />}
      {hasDaily && (
        <div className="ata-periods" role="group" aria-label="Показатель">
          <button aria-pressed={!showDaily} onClick={() => { setDailyMode("power"); setPeriod("day"); }}>Мощность</button>
          <button aria-pressed={showDaily} onClick={() => setDailyMode("daily")}>Выработка</button>
        </div>
      )}
      {showDaily ? <DailyGeneration values={daily} /> : (
        <>
          {(useCloudPower || hasLocalPower) && <p className="muted gen-totals-note">{useCloudPower ? "Мощность станций Deye · последние 24 часа" : "Мощность локальных датчиков"}</p>}
          <TelemetryChart
            points={useCloudPower ? cloudPower : q.data ?? []}
            period={period}
            onPeriodChange={useCloudPower ? undefined : setPeriod}
            loading={q.isPending && !useCloudPower}
            error={q.isError && !useCloudPower ? "Не удалось загрузить историю." : undefined}
          />
        </>
      )}
      {q.isError && !showDaily && !useCloudPower && (
        <button className="btn" onClick={() => q.refetch()}>
          Повторить
        </button>
      )}
    </section>
  );
}

function DailyGeneration({ values }: { values: Record<string, number> }) {
  const [days, setDays] = useState(7);
  const dates = Object.keys(values).sort();
  const last = new Date(dates.at(-1) + "T00:00:00Z");
  const label = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
  const points = Array.from({ length: days }, (_, index) => {
    const date = new Date(last);
    date.setUTCDate(last.getUTCDate() - (days - 1 - index));
    return { date, value: values[date.toISOString().slice(0, 10)] };
  });
  const max = Math.max(1, ...points.map(({ value }) => value ?? 0));
  return (
    <section className="daily-generation" aria-label="Выработка по дням">
      <div className="cardhead">
        <div><h3>Выработка по дням</h3><small>Данные облачных источников · кВт·ч</small></div>
        <div className="ata-periods" role="group" aria-label="Период выработки">
          {[7, 30].map((count) => <button key={count} aria-pressed={days === count} onClick={() => setDays(count)}>{count} дней</button>)}
        </div>
      </div>
      <ul tabIndex={0} aria-label="Дневная выработка">
        {points.map(({ date, value }) => (
          <li key={date.toISOString()}>
            <strong title={value == null ? "Нет данных" : undefined}>{value == null ? "—" : value.toLocaleString("ru-RU", { maximumFractionDigits: 1 })}</strong>
            <span aria-hidden="true" style={{ height: value == null ? 0 : Math.max(2, value / max * 92) + "px" }} />
            <small>{label.format(date)}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TelemetryPage() {
  const { access } = useSession();
  const sites = useList<Site[]>("/crm/sites", access.sections.sites);
  return (
    <>
      <PageHead title="Телеметрия" />
      {access.sections.sites && <SiteTiles sites={(sites.data ?? []).filter((site) => !site.archived)} loading={sites.isPending} />}
      <Generation />
    </>
  );
}
