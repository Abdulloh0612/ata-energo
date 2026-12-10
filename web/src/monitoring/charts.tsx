import { useMemo, useState } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DayPower, EnergyReport, PowerPoint } from "./api";
import { kwh, num } from "./api";

// Цвета серий — роли из cabinet.css (проверены на различимость, в т. ч. при дальтонизме,
// для светлой и тёмной темы). Цвет закреплён за сущностью и не меняется при скрытии серий.
export const SERIES = {
  pv: { label: "Солнце", color: "var(--c-pv)" },
  load: { label: "Потребление", color: "var(--c-load)" },
  battery: { label: "Батарея", color: "var(--c-battery)" },
  grid: { label: "Сеть", color: "var(--c-grid)" },
} as const;
type SeriesKey = keyof typeof SERIES;

const axisTick = { fill: "var(--text-muted)", fontSize: 12 };

function hhmm(t: number, zone: string) {
  return new Date(t).toLocaleTimeString("ru-RU", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
  });
}

function zoneOffset(t: number, zone: string) {
  const at = (tz: string) =>
    new Date(new Date(t).toLocaleString("en-US", { timeZone: tz })).getTime();
  return at(zone) - at("UTC");
}
/** Начало суток date (ГГГГ-ММ-ДД) в часовом поясе объекта, unix ms. */
export function zoneDayStart(date: string, zone: string) {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  return guess - zoneOffset(guess, zone);
}

type Row = Partial<Record<SeriesKey | "soc", number | null>> & { t: number };

/** Разрыв больше 45 минут показываем честно (линия прерывается), мелкие пропуски соединяем. */
function withBreaks(points: PowerPoint[]): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i > 0 && p.t - points[i - 1].t > 45 * 60000)
      out.push({ t: points[i - 1].t + 60000 });
    out.push({ ...p });
  }
  return out;
}

function Legend({
  keys,
  hidden,
  toggle,
}: {
  keys: SeriesKey[];
  hidden: Set<SeriesKey>;
  toggle: (k: SeriesKey) => void;
}) {
  return (
    <div className="legend" role="group" aria-label="Показать на графике">
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={!hidden.has(k)}
          onClick={() => toggle(k)}
        >
          <i style={{ background: SERIES[k].color }} />
          {SERIES[k].label}
        </button>
      ))}
    </div>
  );
}

function PowerTooltip({
  active,
  payload,
  zone,
}: {
  active?: boolean;
  payload?: { payload: Row }[];
  zone: string;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row || row.pv === undefined) return null;
  const line = (k: SeriesKey, hint?: (v: number) => string) => {
    const v = row[k];
    if (typeof v !== "number") return null;
    return (
      <div className="tip-row" key={k}>
        <i style={{ background: SERIES[k].color }} />
        <span>
          {SERIES[k].label}
          {hint && Math.abs(v) >= 0.01 ? " · " + hint(v) : ""}
        </span>
        <b>{num(Math.abs(v), 2)} кВт</b>
      </div>
    );
  };
  return (
    <div className="tip">
      <div className="tip-title">{hhmm(row.t, zone)}</div>
      {line("pv")}
      {line("load")}
      {line("battery", (v) => (v > 0 ? "заряд" : "разряд"))}
      {line("grid", (v) => (v > 0 ? "покупка" : "продажа"))}
      {typeof row.soc === "number" && (
        <div className="tip-row">
          <i className="tip-soc" />
          <span>Заряд батареи</span>
          <b>{Math.round(row.soc)}%</b>
        </div>
      )}
    </div>
  );
}

export function PowerChart({ data, zone }: { data: DayPower; zone: string }) {
  const [hidden, setHidden] = useState<Set<SeriesKey>>(new Set());
  const rows = useMemo(() => withBreaks(data.points), [data.points]);
  const keys = (Object.keys(SERIES) as SeriesKey[]).filter((k) =>
    data.points.some((p) => typeof p[k] === "number"),
  );
  const hasSoc = data.points.some((p) => typeof p.soc === "number");
  const [ticks, domain] = useMemo(() => {
    const start = zoneDayStart(data.date, zone);
    const out: number[] = [];
    for (let h = 0; h <= 24; h += 3) out.push(start + h * 3600000);
    return [out, [start, start + 86400000]] as [number[], [number, number]];
  }, [data.date, zone]);
  const toggle = (k: SeriesKey) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  return (
    <>
      <Legend keys={keys} hidden={hidden} toggle={toggle} />
      <div className="chart" style={{ height: 280 }}>
        <ResponsiveContainer>
          <ComposedChart
            data={rows}
            margin={{ top: 8, right: 8, bottom: 0, left: -8 }}
          >
            <defs>
              <linearGradient id="pvFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--c-pv)" stopOpacity={0.35} />
                <stop offset="1" stopColor="var(--c-pv)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={domain}
              ticks={ticks}
              tickFormatter={(t) => (t >= domain[1] ? "24:00" : hhmm(t, zone))}
              tick={axisTick}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={axisTick}
              axisLine={false}
              tickLine={false}
              width={48}
              tickFormatter={(v) => num(v)}
              unit=""
            />
            <ReferenceLine y={0} stroke="var(--border-strong)" />
            <Tooltip
              content={<PowerTooltip zone={zone} />}
              cursor={{ stroke: "var(--text-muted)", strokeDasharray: "3 3" }}
            />
            {!hidden.has("pv") && keys.includes("pv") && (
              <Area
                dataKey="pv"
                type="monotone"
                stroke="var(--c-pv)"
                strokeWidth={2}
                fill="url(#pvFill)"
                isAnimationActive={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
              />
            )}
            {(["load", "battery", "grid"] as SeriesKey[])
              .filter((k) => keys.includes(k) && !hidden.has(k))
              .map((k) => (
                <Line
                  key={k}
                  dataKey={k}
                  type="monotone"
                  stroke={SERIES[k].color}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
                />
              ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="chart-note">
        кВт. Батарея выше нуля — заряжается, ниже — отдаёт энергию. Сеть выше
        нуля — покупка, ниже — продажа в сеть.
      </p>
      {hasSoc && (
        <>
          <h3 className="subhead">Заряд батареи, %</h3>
          <div className="chart" style={{ height: 120 }}>
            <ResponsiveContainer>
              <ComposedChart
                data={rows}
                margin={{ top: 4, right: 8, bottom: 0, left: -8 }}
              >
                <CartesianGrid vertical={false} stroke="var(--grid)" />
                <XAxis
                  dataKey="t"
                  type="number"
                  scale="time"
                  domain={domain}
                  ticks={ticks}
                  tickFormatter={(t) => (t >= domain[1] ? "24:00" : hhmm(t, zone))}
                  tick={axisTick}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 50, 100]}
                  tick={axisTick}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  content={<PowerTooltip zone={zone} />}
                  cursor={{ stroke: "var(--text-muted)", strokeDasharray: "3 3" }}
                />
                <Line
                  dataKey="soc"
                  type="monotone"
                  stroke="var(--c-battery)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </>
  );
}

const MONTHS = [
  "янв",
  "фев",
  "мар",
  "апр",
  "май",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
];
export function barLabel(label: string, mode: EnergyReport["mode"]) {
  if (mode === "month") return String(Number(label.slice(-2)));
  if (mode === "year") return MONTHS[Number(label.slice(5, 7)) - 1];
  return label;
}

function EnergyTooltip({
  active,
  payload,
  mode,
}: {
  active?: boolean;
  payload?: { payload: EnergyReport["bars"][number] }[];
  mode: EnergyReport["mode"];
}) {
  const b = payload?.[0]?.payload;
  if (!active || !b) return null;
  const title =
    mode === "month"
      ? new Date(b.label + "T12:00:00").toLocaleDateString("ru-RU", {
          day: "numeric",
          month: "long",
        })
      : mode === "year"
        ? new Date(b.label + "-15T12:00:00").toLocaleDateString("ru-RU", {
            month: "long",
            year: "numeric",
          })
        : b.label + " год";
  const rows: [string, number | null, string?][] = [
    ["Выработано", b.production, "var(--c-pv)"],
    ["Потреблено", b.consumption, "var(--c-load)"],
    ["Куплено из сети", b.purchased],
    ["Отдано в сеть", b.feed_in],
    ["Заряд батареи", b.charge],
    ["Разряд батареи", b.discharge],
  ];
  return (
    <div className="tip">
      <div className="tip-title">{title}</div>
      {rows
        .filter(([, v]) => typeof v === "number")
        .map(([name, v, color]) => (
          <div className="tip-row" key={name}>
            <i style={{ background: color ?? "transparent" }} />
            <span>{name}</span>
            <b>{kwh(v)}</b>
          </div>
        ))}
      {rows.every(([, v]) => typeof v !== "number") && (
        <div className="tip-row">Нет данных</div>
      )}
    </div>
  );
}

export function EnergyChart({ report }: { report: EnergyReport }) {
  const [hidden, setHidden] = useState<Set<SeriesKey>>(new Set());
  const keys = (["pv", "load"] as SeriesKey[]).filter((k) =>
    report.bars.some(
      (b) => typeof (k === "pv" ? b.production : b.consumption) === "number",
    ),
  );
  const toggle = (k: SeriesKey) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  return (
    <>
      <Legend keys={keys} hidden={hidden} toggle={toggle} />
      <div className="chart" style={{ height: 260 }}>
        <ResponsiveContainer>
          <BarChart
            data={report.bars}
            margin={{ top: 8, right: 8, bottom: 0, left: -8 }}
            barGap={2}
            barCategoryGap={report.mode === "month" ? "18%" : "28%"}
          >
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis
              dataKey="label"
              tickFormatter={(l) => barLabel(l, report.mode)}
              tick={axisTick}
              axisLine={false}
              tickLine={false}
              interval={report.mode === "month" ? "preserveStartEnd" : 0}
              minTickGap={4}
            />
            <YAxis
              tick={axisTick}
              axisLine={false}
              tickLine={false}
              width={48}
              tickFormatter={(v) => num(v, 0)}
            />
            <Tooltip
              content={<EnergyTooltip mode={report.mode} />}
              cursor={{ fill: "var(--hover)" }}
            />
            {keys.includes("pv") && !hidden.has("pv") && (
              <Bar
                dataKey="production"
                fill="var(--c-pv)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
                maxBarSize={36}
              />
            )}
            {keys.includes("load") && !hidden.has("load") && (
              <Bar
                dataKey="consumption"
                fill="var(--c-load)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
                maxBarSize={36}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="chart-note">кВт·ч. Коснитесь столбца или наведите на него, чтобы увидеть подробности.</p>
    </>
  );
}
