import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BatteryCharging, ChevronLeft, ChevronRight, Cpu, House, Sun, Zap } from "lucide-react";
import { api, relative, useList, type Site } from "./core";
import { Empty } from "./ui";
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

const SITE_PAGE_SIZE = 6;

export const sitePower = (w: number | null | undefined) =>
  w == null ? "—" : (Math.round(Math.abs(w) / 100) / 10).toLocaleString("ru-RU", { minimumFractionDigits: 1 });
const online = (s: Site) => ["normal", "online", "warning"].includes(s.status);

// Мини-схема потоков как на странице объекта.
const PATHS: Record<string, string> = {
  pv: "M14 16 H30 Q36 16 36 22 V27 Q36 31 42 31 H44",
  grid: "M86 16 H70 Q64 16 64 22 V27 Q64 31 58 31 H56",
  battery: "M44 35 H42 Q36 35 36 39 V44 Q36 48 30 48 H14",
  load: "M56 35 H58 Q64 35 64 39 V44 Q64 48 70 48 H86",
};
const NODES = [
  { key: "pv", label: "Солнце", field: "pv_w", icon: Sun, cls: "pv" },
  { key: "grid", label: "Сеть", field: "grid_w", icon: Zap, cls: "grid" },
  { key: "battery", label: "Батарея", field: "battery_w", icon: BatteryCharging, cls: "battery" },
  { key: "load", label: "Нагрузка", field: "load_w", icon: House, cls: "load" },
] as const;

export function MiniFlow({ live, on }: { live?: Live; on: boolean }) {
  return (
    <div className="mf" aria-label="Потоки энергии">
      <svg viewBox="0 0 100 64" preserveAspectRatio="none" aria-hidden="true">
        {NODES.map((n) => {
          const v = live?.[n.field];
          const active = on && v != null && Math.abs(v) >= 50;
          return (
            <path
              key={n.key}
              d={PATHS[n.key]}
              className={"mf-route" + (active ? " active " + n.cls + (v < 0 ? " reverse" : "") : "")}
            />
          );
        })}
      </svg>
      {NODES.map((n) => {
        const v = live ? live[n.field] : null;
        return (
          <span key={n.key} title={n.label + " · кВт"} className={"mf-node mf-" + n.key + (on && v != null && Math.abs(v) >= 50 ? " on" : "")}>
            <i><n.icon size={14} /></i>
            <b><span className="sr-only">{n.label}, кВт: </span>{sitePower(v)}</b>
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
export function emsToLive(g: EmsLive): Live {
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
export const sitesLivePath = "/crm/sites/live";
export type SitesLive = { fetched_at: string; items: Live[]; ems?: EmsLive[] };

export function useSiteMetrics(enabled = true) {
  const live = useQuery<SitesLive>({
    queryKey: [sitesLivePath],
    queryFn: ({ signal }) => api<SitesLive>(sitesLivePath, { signal }),
    enabled,
    staleTime: 60000,
    refetchOnWindowFocus: false,
    refetchInterval: ({ state }) => {
      const fetched = Date.parse(state.data?.fetched_at ?? "");
      return Number.isFinite(fetched) ? Math.max(5000, 60000 - (Date.now() - fetched)) : 60000;
    },
  });
  const totals = useList<{ per_site?: Record<string, number> }>("/crm/generation/totals", enabled, 600000);
  return { live, totals: totals.data?.per_site };
}

export function SiteTiles({ sites: cloudSites, loading = false }: { sites: Site[]; loading?: boolean }) {
  const [requestedPage, setPage] = useState(0);
  const { live, totals } = useSiteMetrics();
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
      // свои объекты с EMS (школа) — всегда первыми, чтобы они были видны на первой странице
      Number(b.provider_code === "ems") - Number(a.provider_code === "ems") ||
      Number(online(b)) - Number(online(a)) ||
      (byId.get(b.id)?.pv_w ?? -1) - (byId.get(a.id)?.pv_w ?? -1) ||
      a.name.localeCompare(b.name, "ru"),
  );
  const pageCount = Math.ceil(sorted.length / SITE_PAGE_SIZE);
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1));
  const start = page * SITE_PAGE_SIZE;
  const shown = sorted.slice(start, start + SITE_PAGE_SIZE);

  return (
    <section className="card site-tiles">
      <header className="cardhead">
        <h2>Объекты сейчас</h2>
        {!loading && sorted.length > 0 && (
          <span className="tiles-range muted" aria-live="polite">
            {start + 1}–{start + shown.length} из {sorted.length}
          </span>
        )}
      </header>
      {loading ? (
        <div className="tiles-grid" role="status" aria-label="Загрузка объектов">
          {Array.from({ length: SITE_PAGE_SIZE }, (_, i) => (
            <div key={i} className="tile tile-placeholder" aria-hidden="true">
              <span /><div className="mf" /><span />
            </div>
          ))}
        </div>
      ) : (
        <SiteTileGrid sites={shown} byId={byId} totals={totals} />
      )}
      {!loading && pageCount > 1 && (
        <nav className="tiles-pagination" aria-label="Страницы объектов">
          <button type="button" className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>
            <ChevronLeft size={16} aria-hidden="true" /> Назад
          </button>
          <span className="muted" aria-live="polite">{page + 1} / {pageCount}</span>
          <button type="button" className="btn" disabled={page === pageCount - 1} onClick={() => setPage(page + 1)}>
            Далее <ChevronRight size={16} aria-hidden="true" />
          </button>
        </nav>
      )}
    </section>
  );
}

export function SiteTileGrid<T extends Site>({
  sites, byId, totals, link = siteHref, returnTo, details,
}: {
  sites: T[];
  byId: ReadonlyMap<string, Live>;
  totals?: Record<string, number>;
  link?: (site: T) => string;
  returnTo?: string;
  details?: (site: T) => string[];
}) {
  if (!sites.length) return <Empty>Объектов по выбранным условиям нет</Empty>;
  const cols = Math.min(sites.length, 6);
  return (
    <div className="tiles-grid" style={{ "--cols": cols } as React.CSSProperties}>
      {sites.map((site) => {
        const live = byId.get(site.id);
        const total = totals?.[site.id];
        const extra = details?.(site);
        return (
          <Link key={site.id} to={link(site)} state={returnTo ? { returnTo } : undefined} className={"tile" + (online(site) ? "" : " off")}>
            <div className="tile-head">
              <i className={"tile-dot " + (online(site) ? "on" : "")} aria-hidden="true" />
              <strong title={site.name}>{site.name}</strong>
              {total != null && (
                <span className="tile-total" title="Выработка солнца за всё время">{energyShort(total)}</span>
              )}
            </div>
            <MiniFlow live={live} on={online(site)} />
            <small className="tile-soc">{siteSoc(live)}</small>
            {extra?.length ? <small className="tile-foot" title={extra.join(" · ")}>{extra.join(" · ")}</small> : null}
            <small className="tile-foot">
              {site.provider_name || site.provider_code} ·{" "}
              {live?.error ? <span className="danger">{live.error}</span> : live?.updated_at ? siteUpdated(live) : online(site) ? "ждём данные" : "без связи"}
            </small>
          </Link>
        );
      })}
    </div>
  );
}

export function siteHref(site: Site) {
  // школа (EMS) тоже открывается страницей объекта — со схемой потоков и анимацией
  return "/sites/" + encodeURIComponent(site.id);
}

export function siteSoc(live?: Live) {
  if (live?.soc == null) return "SOC —";
  const bat = live.battery_w;
  const mode = bat != null && Math.abs(bat) >= 50 ? (bat > 0 ? " · заряд" : " · разряд") : "";
  return "SOC " + Math.round(live.soc) + " %" + mode;
}

export function siteUpdated(live?: Live, fallback?: string | null) {
  const time = live?.updated_at || fallback;
  return time ? relative(isoTime(time)) : "—";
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
export function energyShort(kwh: number): string {
  if (Math.abs(kwh) >= 1000) return (kwh / 1000).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " МВт·ч";
  return kwh.toLocaleString("ru-RU", { maximumFractionDigits: 0 }) + " кВт·ч";
}
