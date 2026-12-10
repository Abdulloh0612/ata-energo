import { useId, useMemo, useState } from "react";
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
import type { DayPower, Energy, EnergyReport, PowerPoint } from "./api";
import { kwh, num } from "./api";

// Цвета серий — роли из cabinet.css (проверены на различимость, в т. ч. при дальтонизме,
// для светлой и тёмной темы). Цвет закреплён за сущностью и не меняется при скрытии серий.
const POWER_SERIES = {
  pv: { label: "Солнце", color: "var(--c-pv)" },
  load: { label: "Потребление", color: "var(--c-load)" },
  battery: { label: "Батарея", color: "var(--c-battery)" },
  grid: { label: "Сеть", color: "var(--c-grid)" },
  soc: { label: "Заряд батареи", color: "var(--c-soc)" },
} as const;
const ENERGY_SERIES = {
  production: { label: "Выработка", color: "var(--c-pv)", direction: 1 },
  discharge: {
    label: "Разряд батареи",
    color: "var(--c-battery)",
    direction: 1,
  },
  purchased: { label: "Из сети", color: "var(--c-grid)", direction: 1 },
  consumption: { label: "Потребление", color: "var(--c-load)", direction: -1 },
  charge: { label: "Заряд батареи", color: "var(--c-soc)", direction: -1 },
  feed_in: { label: "В сеть", color: "var(--c-feed-in)", direction: -1 },
} satisfies Record<
  keyof Energy,
  { label: string; color: string; direction: number }
>;

type PowerKey = keyof typeof POWER_SERIES;
type EnergyKey = keyof typeof ENERGY_SERIES;
const powerKeys = Object.keys(POWER_SERIES) as PowerKey[];
const energyKeys = Object.keys(ENERGY_SERIES) as EnergyKey[];

export function hasEnergyBars(report: EnergyReport) {
  return report.bars.some((bar) => energyKeys.some((key) => bar[key] !== null));
}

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

type Row = Partial<PowerPoint> & {
  t: number;
  bridge?: Partial<Record<PowerKey, number>>;
  estimated?: boolean;
};

// Эти точки нужны только для отрисовки переходов через пропуски.
function chartRows(points: PowerPoint[]) {
  const rows: Row[] = [];
  for (const point of points) {
    const previous = rows.at(-1);
    const elapsed = previous ? point.t - previous.t : 0;
    const row: Row = { ...point };
    if (previous && elapsed > 45 * 60_000) {
      const between = [0.25, 0.5, 0.75].map((fraction) => ({
        t: Math.round(previous.t + elapsed * fraction),
        estimated: true,
        bridge: {} as Partial<Record<PowerKey, number>>,
      }));
      for (const key of powerKeys) {
        const from = previous[key];
        const to = point[key];
        if (typeof from !== "number" || typeof to !== "number") continue;
        (previous.bridge ??= {})[key] = from;
        (row.bridge ??= {})[key] = to;
        for (const sample of between) {
          const fraction = (sample.t - previous.t) / elapsed;
          const eased = fraction * fraction * (3 - 2 * fraction);
          sample.bridge[key] = from + (to - from) * eased;
        }
      }
      rows.push(...between);
    }
    rows.push(row);
  }
  return rows;
}

function SeriesLegend<K extends string>({
  keys,
  series,
  hidden,
  toggle,
}: {
  keys: K[];
  series: Record<K, { label: string; color: string }>;
  hidden: Set<K>;
  toggle: (key: K) => void;
}) {
  return (
    <div className="legend" role="group" aria-label="Показать на графике">
      {keys.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={!hidden.has(key)}
          onClick={() => toggle(key)}
        >
          <i style={{ background: series[key].color }} />
          {series[key].label}
        </button>
      ))}
    </div>
  );
}

function useHiddenSeries<K>() {
  const [hidden, setHidden] = useState<Set<K>>(new Set());
  function toggle(key: K) {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  return { hidden, toggle };
}

function PowerTooltip({
  active,
  payload,
  zone,
  visible,
}: {
  active?: boolean;
  payload?: { payload: Row }[];
  zone: string;
  visible: PowerKey[];
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  const values = row.estimated ? row.bridge : row;
  return (
    <div className="tip">
      <div className="tip-title">{hhmm(row.t, zone)}</div>
      {row.estimated && (
        <div className="tip-estimate">Оценка между замерами</div>
      )}
      {visible.map((key) => {
        const value = values?.[key];
        if (typeof value !== "number") return null;
        const hint =
          Math.abs(value) < 0.01
            ? ""
            : key === "battery"
              ? value > 0
                ? " · заряд"
                : " · разряд"
              : key === "grid"
                ? value > 0
                  ? " · покупка"
                  : " · продажа"
                : "";
        return (
          <div className="tip-row" key={key}>
            <i style={{ background: POWER_SERIES[key].color }} />
            <span>
              {POWER_SERIES[key].label}
              {hint}
            </span>
            <b>
              {key === "soc"
                ? `${Math.round(value)}%`
                : `${num(Math.abs(value), 2)} кВт`}
            </b>
          </div>
        );
      })}
    </div>
  );
}

export function PowerChart({ data, zone }: { data: DayPower; zone: string }) {
  const { hidden, toggle } = useHiddenSeries<PowerKey>();
  const fillID = useId();
  const rows = useMemo(() => chartRows(data.points), [data.points]);
  const keys = powerKeys.filter((key) =>
    data.points.some((point) => typeof point[key] === "number"),
  );
  const visible = keys.filter((key) => !hidden.has(key));
  const showSoc = visible.includes("soc");
  const showPower = visible.some((key) => key !== "soc");
  const bridges = visible.filter((key) =>
    rows.some((row) => row.estimated && row.bridge?.[key] !== undefined),
  );
  const [ticks, domain] = useMemo(() => {
    const start = zoneDayStart(data.date, zone);
    const out: number[] = [];
    for (let h = 0; h <= 24; h += 3) out.push(start + h * 3600000);
    return [out, [start, start + 86400000]] as [number[], [number, number]];
  }, [data.date, zone]);
  return (
    <>
      <SeriesLegend
        keys={keys}
        series={POWER_SERIES}
        hidden={hidden}
        toggle={toggle}
      />
      <div className="chart history-plot">
        <ResponsiveContainer>
          <ComposedChart
            data={rows}
            margin={{ top: 18, right: 5, bottom: 0, left: -4 }}
          >
            <defs>
              <linearGradient id={fillID} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--c-pv)" stopOpacity={0.24} />
                <stop
                  offset="100%"
                  stopColor="var(--c-pv)"
                  stopOpacity={0.02}
                />
              </linearGradient>
            </defs>
            <CartesianGrid
              vertical={false}
              stroke="var(--grid)"
              yAxisId="power"
            />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={domain}
              ticks={ticks}
              tickFormatter={(t) => (t >= domain[1] ? "24:00" : hhmm(t, zone))}
              tick={axisTick}
              tickMargin={8}
              minTickGap={13}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              yAxisId="power"
              hide={!showPower}
              tick={axisTick}
              axisLine={false}
              tickLine={false}
              width={44}
              tickFormatter={(v) => num(v)}
              label={{ value: "кВт", position: "top", ...axisTick }}
            />
            {showSoc && (
              <YAxis
                yAxisId="soc"
                orientation="right"
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tick={axisTick}
                axisLine={false}
                tickLine={false}
                width={36}
                label={{
                  value: "%",
                  position: "top",
                  fill: "var(--c-soc)",
                  fontSize: 12,
                }}
              />
            )}
            {showPower && (
              <ReferenceLine
                yAxisId="power"
                y={0}
                stroke="var(--border-strong)"
              />
            )}
            <Tooltip
              content={<PowerTooltip zone={zone} visible={visible} />}
              cursor={{ stroke: "var(--text-muted)", strokeDasharray: "3 3" }}
            />
            {visible.includes("pv") && (
              <Area
                yAxisId="power"
                dataKey="pv"
                type="monotone"
                stroke="var(--c-pv)"
                strokeWidth={2}
                fill={`url(#${fillID})`}
                isAnimationActive={false}
              />
            )}
            {visible
              .filter((key) => key !== "pv")
              .map((key) => (
                <Line
                  key={key}
                  yAxisId={key === "soc" ? "soc" : "power"}
                  dataKey={key}
                  type="monotone"
                  stroke={POWER_SERIES[key].color}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
                />
              ))}
            {bridges.map((key) => (
              <Line
                key={key + "-bridge"}
                yAxisId={key === "soc" ? "soc" : "power"}
                dataKey={`bridge.${key}`}
                type="monotone"
                stroke={POWER_SERIES[key].color}
                strokeWidth={2}
                strokeDasharray="4 4"
                strokeOpacity={0.75}
                dot={false}
                activeDot={false}
                isAnimationActive={false}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-caption">
        <p className="chart-note">
          Батарея и сеть выше нуля при заряде и покупке из сети.
        </p>
        {bridges.length > 0 && (
          <span className="chart-estimate">
            <i /> Оценка между замерами
          </span>
        )}
      </div>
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
  visible,
}: {
  active?: boolean;
  payload?: { payload: EnergyReport["bars"][number] }[];
  mode: EnergyReport["mode"];
  visible: EnergyKey[];
}) {
  const bar = payload?.[0]?.payload;
  if (!active || !bar) return null;
  const title =
    mode === "month"
      ? new Date(bar.label + "T12:00:00").toLocaleDateString("ru-RU", {
          day: "numeric",
          month: "long",
        })
      : mode === "year"
        ? new Date(bar.label + "-15T12:00:00").toLocaleDateString("ru-RU", {
            month: "long",
            year: "numeric",
          })
        : bar.label + " год";
  const keys = visible.filter((key) => typeof bar[key] === "number");
  return (
    <div className="tip">
      <div className="tip-title">{title}</div>
      {keys.map((key) => (
        <div className="tip-row" key={key}>
          <i style={{ background: ENERGY_SERIES[key].color }} />
          <span>{ENERGY_SERIES[key].label}</span>
          <b>{kwh(bar[key])}</b>
        </div>
      ))}
      {!keys.length && <div className="tip-row">Нет данных</div>}
    </div>
  );
}

export function EnergyChart({ report }: { report: EnergyReport }) {
  const { hidden, toggle } = useHiddenSeries<EnergyKey>();
  const keys = energyKeys.filter((key) =>
    report.bars.some((bar) => typeof bar[key] === "number"),
  );
  const visible = keys.filter((key) => !hidden.has(key));
  return (
    <>
      <SeriesLegend
        keys={keys}
        series={ENERGY_SERIES}
        hidden={hidden}
        toggle={toggle}
      />
      <div className="chart history-plot">
        <ResponsiveContainer>
          <BarChart
            data={report.bars}
            margin={{ top: 18, right: 5, bottom: 0, left: -4 }}
            stackOffset="sign"
            barCategoryGap={report.mode === "month" ? "24%" : "36%"}
          >
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis
              dataKey="label"
              tickFormatter={(label) => barLabel(label, report.mode)}
              tick={axisTick}
              axisLine={false}
              tickLine={false}
              tickMargin={8}
              interval="preserveStartEnd"
              minTickGap={8}
            />
            <YAxis
              tick={axisTick}
              axisLine={false}
              tickLine={false}
              width={50}
              tickFormatter={(v) => num(v, 0)}
              label={{ value: "кВт·ч", position: "top", ...axisTick }}
            />
            <ReferenceLine y={0} stroke="var(--border-strong)" />
            <Tooltip
              content={<EnergyTooltip mode={report.mode} visible={visible} />}
              cursor={{ fill: "var(--hover)" }}
            />
            {visible.map((key) => (
              <Bar
                key={key}
                name={ENERGY_SERIES[key].label}
                stackId="energy"
                dataKey={(bar: EnergyReport["bars"][number]) => {
                  const value = bar[key];
                  return typeof value === "number"
                    ? Math.abs(value) * ENERGY_SERIES[key].direction
                    : null;
                }}
                fill={ENERGY_SERIES[key].color}
                isAnimationActive={false}
                maxBarSize={36}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="chart-note">
        Выше нуля — выработка, разряд и покупка. Ниже — потребление, заряд и
        отдача в сеть.
      </p>
    </>
  );
}
