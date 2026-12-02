import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import {
  Activity,
  BatteryCharging,
  Cpu,
  Factory,
  House,
  MapPinOff,
  PanelsTopLeft,
  UtilityPole,
} from "lucide-react";
import "./visuals.css";

export type { HistorySample, Period } from "./telemetry-chart";

const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const Chart = lazy(() => import("./telemetry-chart"));

export function TelemetryChart(props: React.ComponentProps<typeof Chart>) {
  return (
    <Suspense fallback={
      <div role="status" className="ata-visual-empty ata-chart-loading">
        Загрузка графика…
      </div>
    }>
      <Chart {...props} />
    </Suspense>
  );
}

const MapCanvas = lazy(() => import("./site-map"));

export function SiteMap(props: React.ComponentProps<typeof MapCanvas>) {
  const placeholder = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(!props.compact);
  useEffect(() => {
    if (visible || !placeholder.current) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setVisible(true);
      },
      { rootMargin: "240px" },
    );
    observer.observe(placeholder.current);
    return () => observer.disconnect();
  }, [visible]);
  const hasCoordinates = props.sites.some(
    ({ latitude, longitude }) =>
      finite(latitude) && Math.abs(latitude) <= 90 &&
      finite(longitude) && Math.abs(longitude) <= 180,
  );
  const fallback = (
    <div className={"ata-map" + (props.compact ? " compact" : "")} ref={placeholder}>
      <div className="ata-map-empty">
        <MapPinOff aria-hidden="true" />
        <strong>{hasCoordinates ? "Загрузка карты…" : "Нет объектов с координатами"}</strong>
      </div>
    </div>
  );
  if (!visible || !hasCoordinates) return fallback;
  return <Suspense fallback={fallback}><MapCanvas {...props} /></Suspense>;
}

export function BatteryRing({ value }: { value: number | null | undefined }) {
  const known = finite(value) && value >= 0 && value <= 100;
  return (
    <div
      className="ata-battery"
      aria-label={
        "Заряд батареи: " +
        (known ? number.format(value) + " процентов" : "нет данных")
      }
    >
      <div
        style={{ "--charge": known ? value + "%" : "0%" } as CSSProperties}
        aria-hidden="true"
      >
        <b>{known ? number.format(value) + "%" : "—"}</b>
      </div>
      <span>Заряд батареи{!known && <small>Нет данных</small>}</span>
    </div>
  );
}

const flowKinds = [
  { key: "panel", name: "Панели", Icon: PanelsTopLeft },
  { key: "inverter", name: "Инвертор", Icon: Cpu },
  { key: "load", name: "Нагрузка", Icon: House },
  { key: "generator", name: "Генератор", Icon: Factory },
  { key: "battery", name: "Батарея", Icon: BatteryCharging },
  { key: "grid", name: "Сеть", Icon: UtilityPole },
] as const;
type FlowKind = (typeof flowKinds)[number]["key"];
interface FlowDevice {
  id: number;
  device_type: string;
  name?: string;
  status?: string | null;
  last_data?: { power?: unknown } | null;
}
const connections: Partial<Record<FlowKind, string>> = {
  panel: "M 17 26 H 50",
  load: "M 50 26 H 83",
  generator: "M 17 76 V 55 Q 17 51 22 51 H 46 Q 50 51 50 46 V 26",
  battery: "M 50 26 V 76",
  grid: "M 83 76 V 55 Q 83 51 78 51 H 54 Q 50 51 50 46 V 26",
};

export function PowerFlow({
  devices,
  onOpen,
}: {
  devices: FlowDevice[];
  onOpen?: (id: number) => void;
}) {
  const nodes = flowKinds.map((kind) => {
    const matches = devices.filter((device) => device.device_type === kind.key);
    const valid = matches.map((d) =>
      d.status === "offline" ? null : d.last_data?.power,
    );
    const power =
      valid.length && valid.every(finite)
        ? valid.reduce((sum, v) => sum + v, 0)
        : null;
    return { ...kind, devices: matches, power };
  });
  if (!nodes.some((node) => node.devices.length))
    return (
      <div className="ata-visual-empty">
        <Activity aria-hidden="true" />К объекту пока не подключено оборудование
      </div>
    );
  return (
    <div
      className="ata-flow"
      role="group"
      aria-label="Поток энергии на объекте"
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {nodes.map(({ key, power }) => {
          if (!connections[key]) return null;
          const flowing = finite(power) && Math.abs(power) > 0;
          const reversed =
            (key === "battery" || key === "grid") && finite(power) && power < 0;
          return (
            <path
              key={key}
              className={
                flowing ? "is-flowing" + (reversed ? " reverse" : "") : ""
              }
              d={connections[key]}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      </svg>
      {nodes.map(({ devices: members, Icon, key, name, power }) => {
        const watts = finite(power)
          ? number.format(Math.abs(power) / 1000) + " кВт"
          : "—";
        const direction = !members.length
          ? "Не подключено"
          : !finite(power)
            ? "Нет данных"
            : !power
              ? "Поток отсутствует"
              : key === "battery"
                ? power > 0
                  ? "Заряд"
                  : "Разряд"
                : key === "grid"
                  ? power > 0
                    ? "Из сети"
                    : "В сеть"
                  : "";
        return (
          <div
            key={key}
            className={
              "ata-flow-node " + key + (!members.length ? " absent" : "")
            }
          >
            <div className="ata-flow-icon">
              <Icon size={20} aria-hidden="true" />
            </div>
            {members.length === 1 && onOpen ? (
              <button type="button" onClick={() => onOpen(members[0].id)}>
                {name}
              </button>
            ) : (
              <strong>{name}</strong>
            )}
            <b>{watts}</b>
            {direction && <small>{direction}</small>}
            {members.length > 1 && onOpen && (
              <details>
                <summary>{members.length} устр.</summary>
                <div>
                  {members.map((device) => (
                    <button
                      type="button"
                      key={device.id}
                      onClick={() => onOpen(device.id)}
                    >
                      {device.name || "#" + device.id}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}
