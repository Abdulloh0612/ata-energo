import { useId, useMemo, useState } from "react";
import { Activity } from "lucide-react";
import {
  Area,
  Brush,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type Period = "day" | "week" | "month";
type Metric =
  "power" | "voltage" | "current" | "temperature" | "battery_percent";
export type HistorySample = { timestamp: string | number } & Partial<
  Record<Metric, number | null>
>;

const periods: Record<Period, string> = {
  day: "День",
  week: "Неделя",
  month: "Месяц",
};
const metrics = {
  power: { name: "Мощность", unit: "кВт" },
  voltage: { name: "Напряжение", unit: "В" },
  current: { name: "Ток", unit: "А" },
  temperature: { name: "Температура", unit: "°C" },
  battery_percent: { name: "Заряд", unit: "%" },
};
const metricKeys = Object.keys(metrics) as Metric[];
const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

type ChartPoint = { time: number } & Partial<Record<Metric, number | null>>;

function preparePoints(input: HistorySample[], period: Period, gapMs?: number) {
  const rows: ChartPoint[] = [];
  for (const sample of input) {
    const time =
      typeof sample.timestamp === "number"
        ? sample.timestamp
        : Date.parse(sample.timestamp);
    if (!finite(time)) continue;
    const row: ChartPoint = { time };
    for (const key of metricKeys) {
      const value = sample[key];
      row[key] = finite(value)
        ? key === "power"
          ? value / 1000
          : value
        : null;
    }
    rows.push(row);
  }
  rows.sort((a, b) => a.time - b.time);
  const intervals = rows
    .slice(1)
    .map((row, i) => row.time - rows[i].time)
    .filter((ms) => ms > 0)
    .sort((a, b) => a - b);
  // When no cadence is supplied, separate long silences relative to the observed cadence.
  const median = intervals[Math.floor((intervals.length - 1) / 2)] ?? 0;
  const periodLimit = { day: 3600000, week: 21600000, month: 86400000 }[period];
  const maxGap =
    gapMs ?? (intervals.length > 1 ? Math.max(30000, median * 3) : periodLimit);
  const chart: ChartPoint[] = [];
  for (const row of rows) {
    const previous = chart.at(-1);
    if (previous && row.time - previous.time > maxGap) {
      chart.push({ time: (row.time + previous.time) / 2 });
    }
    chart.push(row);
  }
  return chart;
}

interface ChartProps {
  points: HistorySample[];
  period?: Period;
  onPeriodChange?: (period: Period) => void;
  multiMetric?: boolean;
  timezone?: string;
  loading?: boolean;
  error?: string;
  gapMs?: number;
}

export default function TelemetryChart({
  points,
  period = "day",
  onPeriodChange,
  multiMetric = false,
  timezone = "Asia/Bishkek",
  loading = false,
  error,
  gapMs,
}: ChartProps) {
  const paint = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [selected, setSelected] = useState<Metric[]>(["power"]);
  const data = useMemo(
    () => preparePoints(points, period, gapMs),
    [points, period, gapMs],
  );
  const primary = multiMetric ? selected[0] : "power";
  const secondary = multiMetric ? selected[1] : undefined;
  const active = secondary ? [primary, secondary] : [primary];
  const hasSeries = data.some((row) => active.some((key) => finite(row[key])));
  const { axis, exact } = useMemo(() => {
    const create = (options: Intl.DateTimeFormatOptions) => {
      try {
        return new Intl.DateTimeFormat("ru-RU", {
          ...options,
          timeZone: timezone,
        });
      } catch {
        return new Intl.DateTimeFormat("ru-RU", {
          ...options,
          timeZone: "Asia/Bishkek",
        });
      }
    };
    return {
      axis: create(
        period === "day"
          ? { hour: "2-digit", minute: "2-digit" }
          : { day: "numeric", month: "short" },
      ),
      exact: create({
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
  }, [timezone, period]);

  function toggle(key: Metric) {
    setSelected((old) => {
      if (old.includes(key))
        return old.length === 1 ? old : old.filter((metric) => metric !== key);
      return [old[0], key];
    });
  }

  return (
    <section className="ata-visual-chart" aria-label="График показаний">
      <div className="ata-chart-tools">
        <div className="ata-chart-legend">
          {active.map((key, index) => (
            <span key={key}>
              <i className={index ? "secondary" : ""} />
              {metrics[key].name}, {metrics[key].unit}
            </span>
          ))}
        </div>
        {onPeriodChange && (
          <div className="ata-periods" role="group" aria-label="Период графика">
            {(Object.keys(periods) as Period[]).map((item) => (
              <button
                type="button"
                key={item}
                aria-pressed={item === period}
                onClick={() => onPeriodChange(item)}
              >
                {periods[item]}
              </button>
            ))}
          </div>
        )}
      </div>
      {multiMetric && (
        <div
          className="ata-metric-picker"
          role="group"
          aria-label="Показатели графика, до двух одновременно"
        >
          {metricKeys.map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={selected.includes(key)}
              onClick={() => toggle(key)}
            >
              {metrics[key].name}
            </button>
          ))}
        </div>
      )}
      {error ? (
        <div role="alert" className="ata-visual-empty">
          {error}
        </div>
      ) : loading ? (
        <div role="status" className="ata-visual-empty ata-chart-loading">
          Загрузка показаний…
        </div>
      ) : !hasSeries ? (
        <div className="ata-visual-empty">
          <Activity aria-hidden="true" />
          <span>За этот период нет показаний</span>
        </div>
      ) : (
        <div className="ata-chart-plot">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              key={period}
              data={data}
              margin={{ top: 8, right: 10, bottom: 0, left: 0 }}
              accessibilityLayer
            >
              <defs>
                <linearGradient id={paint} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor="var(--accent)"
                    stopOpacity={0.42}
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--accent)"
                    stopOpacity={0.035}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke="var(--border)"
                strokeDasharray="3 5"
                vertical={false}
              />
              <XAxis
                dataKey="time"
                type="number"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(n) => axis.format(n)}
                tickLine={false}
                axisLine={false}
                minTickGap={32}
                dy={5}
              />
              <YAxis
                yAxisId="primary"
                tickFormatter={(n) => number.format(n)}
                tickLine={false}
                axisLine={false}
                width={44}
              />
              {secondary && (
                <YAxis
                  yAxisId="secondary"
                  orientation="right"
                  tickFormatter={(n) => number.format(n)}
                  tickLine={false}
                  axisLine={false}
                  width={42}
                />
              )}
              <Tooltip
                cursor={{ stroke: "var(--text-muted)", strokeDasharray: "3 4" }}
                content={({ active: visible, payload, label }) => {
                  if (!visible || !payload?.length || !finite(label))
                    return null;
                  const row = payload[0].payload as ChartPoint;
                  return (
                    <div className="ata-chart-tip">
                      <time>{exact.format(label)}</time>
                      {active.map((key) => (
                        <div key={key}>
                          <span>{metrics[key].name}</span>
                          <b>
                            {finite(row[key])
                              ? number.format(row[key]) +
                                " " +
                                metrics[key].unit
                              : "Нет данных"}
                          </b>
                        </div>
                      ))}
                    </div>
                  );
                }}
              />
              <Area
                dataKey={primary}
                name={metrics[primary].name}
                type="linear"
                yAxisId="primary"
                stroke="var(--accent)"
                strokeWidth={2.3}
                fill={"url(#" + paint + ")"}
                isAnimationActive={false}
                connectNulls={false}
                dot={data.length < 12}
              />
              {secondary && (
                <Line
                  dataKey={secondary}
                  name={metrics[secondary].name}
                  type="linear"
                  yAxisId="secondary"
                  stroke="var(--ata-series-b)"
                  strokeWidth={2}
                  dot={data.length < 12}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
              {multiMetric && data.length > 8 && (
                <Brush
                  dataKey="time"
                  height={20}
                  stroke="var(--text-muted)"
                  fill="var(--surface-2)"
                  tickFormatter={(n) => axis.format(n)}
                  travellerWidth={10}
                  ariaLabel="Границы видимого периода"
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
