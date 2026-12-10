import { Cpu, House, Sun, UtilityPole } from "lucide-react";
import type { Flow } from "./api";
import { watts } from "./api";

// Схема «куда идёт энергия» в раскладке страницы объекта CRM (как в Deye Cloud): панели и сеть сверху,
// батарея и дом снизу, инвертор в центре. По активной линии бежит пунктир и светящиеся частицы
// в сторону движения энергии; чем больше мощность, тем быстрее. Без потока линия остаётся серой.

const W = 360;
const H = 304;
const INV = { x: 180, y: 150, r: 30 };
const NODE_R = 28;
const NODES = {
  pv: { x: 56, y: 56 },
  grid: { x: 304, y: 56 },
  battery: { x: 56, y: 236 },
  load: { x: 304, y: 236 },
};
// Маршруты с закруглёнными углами. Направление пути: солнце и сеть → инвертор, инвертор → батарея и дом.
const ROUTES = {
  pv: "M84 56 H122 Q138 56 138 72 V126 Q138 142 150 142",
  grid: "M276 56 H238 Q222 56 222 72 V126 Q222 142 210 142",
  battery: "M150 158 Q138 158 138 174 V220 Q138 236 122 236 H84",
  load: "M210 158 Q222 158 222 174 V220 Q222 236 238 236 H276",
};
const COLORS = {
  pv: "var(--c-pv)",
  grid: "var(--c-grid)",
  battery: "var(--c-battery)",
  load: "var(--c-load)",
};
const ACTIVE = 20; // Вт: ниже считаем, что потока нет

type Key = keyof typeof ROUTES;
type Dir = 1 | -1 | 0; // 1 — по направлению пути, −1 — против

/** Время пробега частицы: от 3,2 с на малой мощности до 1,1 с на 10 кВт и выше. */
function duration(power: number) {
  const k = Math.min(1, Math.log10(Math.max(1, Math.abs(power) / 100)) / 2);
  return 3.2 - 2.1 * k;
}

function Route({ id, dir, power }: { id: Key; dir: Dir; power: number }) {
  const d = ROUTES[id];
  const color = COLORS[id];
  const dur = duration(power);
  const count = Math.abs(power) >= 3000 ? 3 : Math.abs(power) >= 800 ? 2 : 1;
  return (
    <g className={"route" + (dir ? " live" : "")} style={{ color }}>
      <path d={d} className="route-track" />
      {dir !== 0 && (
        <>
          <path d={d} className="route-glow" />
          <path
            d={d}
            className={"route-dash" + (dir < 0 ? " reverse" : "")}
            style={{ animationDuration: dur / 2 + "s" }}
          />
          {Array.from({ length: count }, (_, i) => (
            <circle key={i} r={3.6} className="route-dot">
              <animateMotion
                dur={dur + "s"}
                begin={-(dur / count) * i + "s"}
                repeatCount="indefinite"
                path={d}
                keyPoints={dir > 0 ? "0;1" : "1;0"}
                keyTimes="0;1"
                calcMode="linear"
              />
            </circle>
          ))}
        </>
      )}
    </g>
  );
}

function Node({
  id,
  icon,
  active,
  soc,
}: {
  id: Key;
  icon: React.ReactNode;
  active: boolean;
  soc?: number | null;
}) {
  const at = NODES[id];
  // кольцо заряда батареи: длина окружности 2πr
  const ring = 2 * Math.PI * (NODE_R + 5);
  return (
    <g className={"node" + (active ? " on" : "")} style={{ color: COLORS[id] }}>
      {typeof soc === "number" && (
        <>
          <circle cx={at.x} cy={at.y} r={NODE_R + 5} className="soc-track" />
          <circle
            cx={at.x}
            cy={at.y}
            r={NODE_R + 5}
            className={"soc-ring" + (soc <= 20 ? " low" : "")}
            strokeDasharray={`${(ring * soc) / 100} ${ring}`}
            transform={`rotate(-90 ${at.x} ${at.y})`}
          />
        </>
      )}
      <circle cx={at.x} cy={at.y} r={NODE_R} className="node-bg" />
      <g transform={`translate(${at.x - 13},${at.y - 13})`}>{icon}</g>
    </g>
  );
}

function BatteryIcon({ soc }: { soc: number | null }) {
  const fill = soc === null ? 0 : Math.max(0.08, soc / 100);
  return (
    <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
      <rect x="2" y="7" width="17" height="10" rx="2.4" />
      <path d="M22 11v2" />
      <rect x="4.5" y="9.5" width={12 * fill} height="5" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function Label({ x, y, title, value, note }: { x: number; y: number; title: string; value: string; note?: string }) {
  return (
    <text x={x} y={y} textAnchor="middle" className="flow-text">
      <tspan x={x} className="flow-value">
        {value}
      </tspan>
      <tspan x={x} dy={16} className="flow-title">
        {title}
      </tspan>
      {note && (
        <tspan x={x} dy={15} className="flow-note">
          {note}
        </tspan>
      )}
    </text>
  );
}

export function FlowDiagram({ flow, online }: { flow: Flow | null; online: boolean }) {
  const f = flow ?? { pv: null, load: null, grid: null, battery: null, soc: null, estimated: [] };
  const live = online && !!flow;
  const on = (v: number | null) => live && v !== null && Math.abs(v) > ACTIVE;
  const dirs: Record<Key, Dir> = {
    pv: on(f.pv) && f.pv! > 0 ? 1 : 0,
    load: on(f.load) && f.load! > 0 ? 1 : 0,
    grid: on(f.grid) ? (f.grid! > 0 ? 1 : -1) : 0,
    battery: on(f.battery) ? (f.battery! > 0 ? 1 : -1) : 0,
  };
  const approx = (k: "pv" | "load" | "grid", v: string) => (f.estimated.includes(k) && v !== "—" ? "≈ " + v : v);
  const gridText =
    f.grid === null ? "Сеть" : Math.abs(f.grid) <= ACTIVE ? "Сеть · без обмена" : f.grid > 0 ? "Из сети" : "В сеть";
  const batText =
    f.battery === null || Math.abs(f.battery) <= ACTIVE
      ? "Батарея"
      : f.battery > 0
        ? "Заряд"
        : "Разряд";
  const anyFlow = Object.values(dirs).some(Boolean);
  return (
    <figure className="flow" aria-label="Схема потоков энергии">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-hidden="true">
        <defs>
          <filter id="dot-glow" x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="2.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {(Object.keys(ROUTES) as Key[]).map((k) => (
          <Route key={k} id={k} dir={dirs[k]} power={(k === "pv" ? f.pv : k === "load" ? f.load : k === "grid" ? f.grid : f.battery) ?? 0} />
        ))}
        <g className={"inverter" + (anyFlow ? " on" : "")}>
          <rect x={INV.x - INV.r} y={INV.y - INV.r} width={INV.r * 2} height={INV.r * 2} rx={16} className="inverter-pulse" />
          <rect x={INV.x - INV.r} y={INV.y - INV.r} width={INV.r * 2} height={INV.r * 2} rx={16} className="inverter-bg" />
          <g transform={`translate(${INV.x - 13},${INV.y - 13})`}>
            <Cpu size={26} />
          </g>
        </g>
        <Node id="pv" active={!!dirs.pv} icon={<Sun size={26} />} />
        <Node id="grid" active={!!dirs.grid} icon={<UtilityPole size={26} />} />
        <Node id="battery" active={!!dirs.battery} icon={<BatteryIcon soc={f.soc} />} soc={f.soc} />
        <Node id="load" active={!!dirs.load} icon={<House size={26} />} />
        <Label x={NODES.pv.x} y={NODES.pv.y + 50} value={approx("pv", watts(f.pv))} title="Солнце" />
        <Label x={NODES.grid.x} y={NODES.grid.y + 50} value={approx("grid", watts(f.grid))} title={gridText} />
        <Label
          x={NODES.battery.x}
          y={NODES.battery.y - 54}
          value={f.battery === null ? (f.soc === null ? "—" : Math.round(f.soc) + "%") : watts(f.battery)}
          title={batText + (f.soc !== null && f.battery !== null ? " · " + Math.round(f.soc) + "%" : "")}
        />
        <Label x={NODES.load.x} y={NODES.load.y - 54} value={approx("load", watts(f.load))} title="Дом" />
      </svg>
      <figcaption className="sr-only">
        Солнце {watts(f.pv)}, дом потребляет {watts(f.load)}, {gridText.toLowerCase()} {watts(f.grid)}, батарея:{" "}
        {batText.toLowerCase()}
        {f.soc !== null ? ", заряд " + Math.round(f.soc) + "%" : ""}.
      </figcaption>
    </figure>
  );
}
