import { useState } from "react";
import { Link } from "react-router-dom";
import { BatteryCharging, Cpu, Home, Sun, Zap } from "lucide-react";
import { relative, useList, type Site } from "./core";
import { Empty, Loading } from "./ui";
import "./site-tiles.css";

export type Live = {
  id: string;
  pv_w: number | null;
  load_w: number | null;
  grid_w: number | null;
  battery_w: number | null;
  soc: number | null;
  updated_at: string;
  error?: string;
};

const COUNTS = [3, 4, 5, 6, 8, 10, 12, 0] as const; // 0 — все
const KEY = "ata.dashboard.siteTiles";

function savedCount(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return COUNTS.includes(v as (typeof COUNTS)[number]) ? v : 6;
  } catch {
    return 6;
  }
}
const kw = (w: number | null | undefined) =>
  w == null ? "—" : (Math.round(Math.abs(w) / 100) / 10).toLocaleString("ru-RU", { minimumFractionDigits: 1 });
const online = (s: Site) => ["normal", "online"].includes(s.status);

// Мини-схема потоков как на странице объекта: линия идёт от узла к инвертору (pv, grid)
// или от инвертора к узлу (battery, load); при отрицательной мощности поток бежит в обратную сторону.
const PATHS: Record<string, string> = {
  pv: "M14 16 H30 Q36 16 36 22 V27 Q36 31 42 31 H44",
  grid: "M86 16 H70 Q64 16 64 22 V27 Q64 31 58 31 H56",
  battery: "M44 35 H42 Q36 35 36 39 V44 Q36 48 30 48 H14",
  load: "M56 35 H58 Q64 35 64 39 V44 Q64 48 70 48 H86",
};
const NODES = [
  { key: "pv", field: "pv_w", icon: Sun, cls: "pv" },
  { key: "grid", field: "grid_w", icon: Zap, cls: "grid" },
  { key: "battery", field: "battery_w", icon: BatteryCharging, cls: "battery" },
  { key: "load", field: "load_w", icon: Home, cls: "load" },
] as const;

export function MiniFlow({ live, on }: { live?: Live; on: boolean }) {
  return (
    <div className="mf" aria-label="Потоки энергии">
      <svg viewBox="0 0 100 64" preserveAspectRatio="none" aria-hidden="true">
        {NODES.map((n) => {
          const raw = live ? live[n.field] : null;
          // Сеть: облака присылают знак по-разному (у части станций Deye «минус» = покупка).
          // Продажи в сеть ни на одной станции нет, поэтому поток сети всегда от сети к инвертору.
          const v = n.key === "grid" && raw != null ? Math.abs(raw) : raw;
          const active = on && v != null && Math.abs(v) >= 50;
          return (
            <g key={n.key}>
              <path d={PATHS[n.key]} className={"mf-route" + (active ? " active " + n.cls : "") + (active && v! < 0 ? " reverse" : "")} />
              {active && (
                <circle r="1.3" className={"mf-dot " + n.cls}>
                  <animateMotion path={PATHS[n.key]} dur="2.4s" repeatCount="indefinite" calcMode="linear" keyTimes="0;1" keyPoints={v! < 0 ? "1;0" : "0;1"} />
                </circle>
              )}
            </g>
          );
        })}
      </svg>
      {NODES.map((n) => {
        const v = live ? live[n.field] : null;
        return (
          <span key={n.key} className={"mf-node mf-" + n.key + (on && v != null && Math.abs(v) >= 50 ? " on" : "")}>
            <i><n.icon size={14} /></i>
            <b>{kw(v)}</b>
          </span>
        );
      })}
      <span className="mf-node mf-center">
        <i><Cpu size={15} /></i>
      </span>
    </div>
  );
}

type EmsLive = {
  id: string;
  gateway_id: number;
  name: string;
  online: boolean;
  last_seen_at: string | null;
  live: { pv_kw: number | null; load_kw: number | null; grid_kw: number | null; pcs_kw: number | null; obc_kw: number | null; soc: number | null; at: string } | null;
};
// Данные шлюза → формат плитки (Вт; батарея + заряд / − разряд). PCS: + разряд / − заряд.
// Заряд от сети модулями OBC идёт в батарею из сети — добавляем его и к батарее, и к сети.
function emsToLive(g: EmsLive): Live {
  const l = g.live;
  const w = (v: number | null | undefined) => (v == null ? null : v * 1000);
  const obc = l?.obc_kw ?? 0;
  return {
    id: g.id,
    pv_w: w(l?.pv_kw),
    load_w: w(l?.load_kw),
    grid_w: l ? ((l.grid_kw ?? 0) + obc) * 1000 : null,
    battery_w: l && l.pcs_kw != null ? (-l.pcs_kw + obc) * 1000 : null,
    soc: l?.soc ?? null,
    updated_at: l?.at ?? g.last_seen_at ?? "",
  };
}

// Плитки объектов на «Обзоре»: текущая генерация, нагрузка, батарея. Данные — /crm/sites/live (кэш сервера 1 мин).
export function SiteTiles({ sites: cloudSites }: { sites: Site[] }) {
  const [count, setCount] = useState(savedCount);
  const live = useList<{ fetched_at: string; items: Live[]; ems?: EmsLive[] }>("/crm/sites/live", true, 60000);
  // выработка солнца за всё время по объектам (кэш сервера 10 мин)
  const totals = useList<{ per_site?: Record<string, number> }>("/crm/generation/totals", true, 600000);
  // EMS-шлюзы (школа) — отдельные плитки: данные шлюз отдаёт раз в минуту через туннель, без логинов
  const ems = live.data?.ems ?? [];
  const sites: Site[] = [
    ...cloudSites,
    ...ems.map((g) => ({
      id: g.id, name: g.name, status: g.online ? "online" : "offline", client_id: null, client_name: null,
      latitude: null, longitude: null, address: "", timezone: "Asia/Bishkek", provider_code: "ems",
      provider_name: "EMS", modem_ids: [], archived: false,
    })),
  ];
  const byId = new Map([...(live.data?.items ?? []).map((x) => [x.id, x] as const), ...ems.map((g) => [g.id, emsToLive(g)] as const)]);
  const sorted = [...sites].sort(
    (a, b) =>
      // свои объекты с EMS (школа) — всегда первыми, чтобы не пропадали при выборе «Показывать N»
      Number(b.provider_code === "ems") - Number(a.provider_code === "ems") ||
      Number(online(b)) - Number(online(a)) ||
      (byId.get(b.id)?.pv_w ?? -1) - (byId.get(a.id)?.pv_w ?? -1) ||
      a.name.localeCompare(b.name, "ru"),
  );
  const shown = count ? sorted.slice(0, count) : sorted;
  const cols = Math.max(1, Math.min(shown.length || 1, 6));

  function pick(v: number) {
    setCount(v);
    try {
      localStorage.setItem(KEY, String(v));
    } catch {
      /* без сохранения */
    }
  }

  return (
    <section className="card site-tiles">
      <header className="cardhead">
        <h2>Объекты сейчас</h2>
        <label className="tiles-count">
          Показывать
          <select value={count} onChange={(e) => pick(Number(e.target.value))} aria-label="Сколько объектов показывать">
            {COUNTS.map((n) => (
              <option key={n} value={n}>
                {n ? n : "все"}
              </option>
            ))}
          </select>
          <span className="muted">из {sites.length}</span>
        </label>
      </header>
      {!sites.length ? (
        <Empty>Объектов пока нет</Empty>
      ) : (
        <div className="tiles-grid" style={{ "--cols": cols } as React.CSSProperties}>
          {shown.map((s) => {
            const x = byId.get(s.id);
            const bat = x?.battery_w;
            return (
              <Link key={s.id} to={s.provider_code === "ems" ? "/ems" : "/sites/" + encodeURIComponent(s.id)} className={"tile" + (online(s) ? "" : " off")}>
                <div className="tile-head">
                  <i className={"tile-dot " + (online(s) ? "on" : "")} />
                  <strong title={s.name}>{s.name}</strong>
                  {totals.data?.per_site?.[s.id] != null && (
                    <span className="tile-total" title="Выработка солнца за всё время">{energyShort(totals.data.per_site[s.id])}</span>
                  )}
                </div>
                <MiniFlow live={x} on={online(s)} />
                {x?.soc != null && (
                  <small className="tile-soc">
                    SOC {Math.round(x.soc)} %{bat != null && Math.abs(bat) >= 50 ? (bat > 0 ? " · заряд" : " · разряд") : ""}
                  </small>
                )}
                <small className="tile-foot">
                  {s.provider_name || s.provider_code} ·{" "}
                  {x?.error ? <span className="danger">{x.error}</span> : x?.updated_at ? relative(isoTime(x.updated_at)) : online(s) ? "ждём данные" : "без связи"}
                </small>
              </Link>
            );
          })}
        </div>
      )}
      {live.isPending && sites.length > 0 && !live.data && <Loading />}
    </section>
  );
}

// Deye присылает время как секунды Unix строкой («1796061831.000000000») — приводим к ISO для relative()
function isoTime(v: string): string {
  if (/^\d{9,}(\.\d+)?$/.test(v)) {
    const n = Number(v);
    return new Date(n > 1e12 ? n : n * 1000).toISOString();
  }
  return v;
}

// кВт·ч до 1000, дальше МВт·ч — коротко для заголовка плитки
function energyShort(kwh: number): string {
  if (Math.abs(kwh) >= 1000) return (kwh / 1000).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " МВт·ч";
  return kwh.toLocaleString("ru-RU", { maximumFractionDigits: 0 }) + " кВт·ч";
}
