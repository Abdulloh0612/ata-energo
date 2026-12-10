// Данные станции для сайта мониторинга: те же ответы сервера, что у страницы объекта в CRM,
// приведённые к одному виду для всех облаков. Знаки: батарея + заряд, сеть + покупка.
import { useQueries, useQuery } from "@tanstack/react-query";
import { api, dateInZone, type DayPower, type Energy, type EnergyReport, type Flow, type PowerPoint } from "./api";

export type SiteInfo = {
  id: string;
  name: string;
  address: string;
  status: string;
  timezone: string;
  provider_code: string;
  provider_name: string;
  installed_capacity_kwp: number | null;
  plant_system_type?: string | null;
  modem_ids: number[];
  client_id?: number | null;
  client_name?: string | null;
};

/** Источник: сам клиент (/my) или сотрудник, который смотрит глазами клиента (/crm). */
export type Viewer = { preview: number | null };

const LITE = ["wattseek", "isolar"];
export const isCloud = (s: SiteInfo) =>
  s.id.startsWith("s") && ["deye", "valueclouds", ...LITE].includes(s.provider_code);
const hasHistory = (s: SiteInfo) => isCloud(s) && !LITE.includes(s.provider_code);

export function sitesPath(v: Viewer) {
  return v.preview ? "/crm/sites" : "/my/sites";
}
export function sitePath(v: Viewer, id: string) {
  return (v.preview ? "/crm/sites/" : "/my/sites/") + encodeURIComponent(id);
}
export function cloudPath(v: Viewer, s: SiteInfo, what: string) {
  const base =
    s.provider_code === "valueclouds"
      ? v.preview
        ? "/crm/valueclouds/sites/"
        : "/my/valueclouds/sites/"
      : v.preview
        ? "/crm/sites/"
        : "/my/sites/";
  return base + encodeURIComponent(s.id) + "/" + what;
}

// ─── разбор ответов облаков ─────────────────────────────────────────────────

type Num = number | null | undefined;
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function cloudDate(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  const date = new Date(Number.isFinite(numeric) ? (numeric > 1e12 ? numeric : numeric * 1000) : value);
  return Number.isFinite(date.getTime()) ? date : null;
}

type Telemetry = {
  station: { installedCapacity: number | null } | null;
  latest: {
    chargePower?: number | null;
    dischargePower?: number | null;
    batteryPower?: number | null;
    purchasePower?: number | null;
    wirePower?: number | null;
    batterySOC?: number | null;
    lastUpdateTime?: string | null;
  } | null;
  flow: Record<string, unknown> | null;
  warnings?: string[];
  summary?: { production: number | null; consumption: number | null; daily: number | null } | null;
};

function flowPower(raw: Record<string, unknown> | null | undefined, key: string) {
  const value = raw?.[key];
  if (value === null || value === undefined) return null;
  const parts = Array.isArray(value) ? value : [value];
  const powers = parts.map((p) => n((p as { power?: number } | null)?.power));
  return powers.length && powers.every((p) => p !== null) ? powers.reduce((a, b) => a! + b!, 0) : null;
}

/** Достраивает поток по балансу «солнце + сеть − батарея = дом» и отбрасывает явные ошибки. */
export function completeFlow(f: Omit<Flow, "estimated">): Flow {
  const out: Flow = { ...f, estimated: [] };
  const clean = (v: Num) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7 ? v : null);
  out.pv = clean(out.pv);
  out.load = clean(out.load);
  out.grid = clean(out.grid);
  out.battery = clean(out.battery);
  out.soc = typeof out.soc === "number" && out.soc >= 0 && out.soc <= 100 ? out.soc : null;
  if (out.pv !== null) out.pv = Math.max(0, out.pv);
  if (out.load !== null) out.load = Math.max(0, out.load);
  const bat = out.battery ?? 0;
  if (out.load === null && out.pv !== null && out.grid !== null) {
    out.load = Math.max(0, out.pv + out.grid - bat);
    out.estimated.push("load");
  } else if (out.pv === null && out.load !== null && out.grid !== null) {
    const pv = out.load - out.grid + bat;
    if (pv >= -50) {
      out.pv = Math.max(0, pv);
      out.estimated.push("pv");
    }
  } else if (out.grid === null && out.pv !== null && out.load !== null && out.battery !== null) {
    out.grid = out.load - out.pv + bat;
    out.estimated.push("grid");
  }
  return out;
}

export type Now = {
  flow: Flow;
  updated: Date | null;
  capacity: number | null;
  warnings: string[];
  summary: Telemetry["summary"];
};

type PowerBalance = Pick<Flow, "pv" | "load" | "battery" | "grid">;

function deyeGridDirection(flow: PowerBalance, purchase: number | null, wire: number | null) {
  const { pv, load, battery } = flow;
  const duplicate = purchase !== null && wire !== null && Math.abs(purchase) === Math.abs(wire);
  const reported = duplicate && !flow.grid ? Math.abs(purchase) : flow.grid;
  if (pv === null || load === null || battery === null || reported === null) return null;
  const balance = load + battery - pv;
  const magnitude = Math.abs(reported);
  // Некоторые станции Deye возвращают импорт в wirePower или дублируют его в обоих полях.
  // Меняем направление, только если баланс подтверждает близкую по величине мощность.
  if (magnitude < 100 || Math.abs(Math.abs(balance) - magnitude) > Math.max(75, magnitude * 0.2)) return null;
  const grid = Math.sign(balance) * magnitude;
  return grid !== flow.grid ? grid : null;
}

function telemetryNow(t: Telemetry, site: SiteInfo): Now {
  const flow = {
    pv: flowPower(t.flow, "pv"),
    grid: flowPower(t.flow, "grid"),
    battery: flowPower(t.flow, "battery"),
    load: flowPower(t.flow, "load"),
    soc: n(t.latest?.batterySOC) ?? n((t.flow?.battery as { soc?: number } | undefined)?.soc),
  };
  const latest = t.latest;
  // как на странице объекта CRM: у Deye заряд/разряд точнее суммарной мощности батареи
  if (latest && (n(latest.chargePower) !== null || n(latest.dischargePower) !== null))
    flow.battery = Math.abs(latest.chargePower ?? 0) - Math.abs(latest.dischargePower ?? 0);
  else if (site.provider_code === "deye" && n(latest?.batteryPower) !== null) flow.battery = -latest!.batteryPower!;
  const correctedGrid = site.provider_code === "deye"
    ? deyeGridDirection(flow, n(latest?.purchasePower), n(latest?.wirePower))
    : null;
  const current = completeFlow({ ...flow, grid: correctedGrid ?? flow.grid });
  if (correctedGrid !== null) current.estimated.push("grid");
  return {
    flow: current,
    updated: cloudDate(latest?.lastUpdateTime),
    capacity: n(t.station?.installedCapacity) ?? site.installed_capacity_kwp,
    warnings: t.warnings ?? [],
    summary: t.summary ?? null,
  };
}

type Device = {
  id: number;
  modem: number | null;
  device_type: string;
  status: string;
  last_seen: string | null;
  last_data: Record<string, unknown> | null;
};

function localFlow(devices: Device[]) {
  const power = (kind: string) => {
    const values = devices
      .filter((d) => d.device_type === kind)
      .map((d) => (d.status === "online" ? n(d.last_data?.power) : null));
    return values.length && values.every((v) => v !== null) ? values.reduce((a, b) => a! + b!, 0) : null;
  };
  const soc = devices
    .filter((d) => d.device_type === "battery" && d.status === "online")
    .map((d) => n(d.last_data?.battery_percent))
    .filter((v): v is number => v !== null);
  return {
    pv: power("panel"),
    battery: power("battery"),
    grid: power("grid"),
    load: power("load"),
    soc: soc.length ? soc.reduce((a, b) => a + b, 0) / soc.length : null,
  };
}

// ─── хуки ───────────────────────────────────────────────────────────────────

const MINUTE = 60000;

/** Что станция делает сейчас. Облако — раз в 2 минуты (каждый запрос идёт в облако производителя). */
export function useNow(v: Viewer, site: SiteInfo | undefined) {
  const cloud = !!site && isCloud(site);
  const telemetry = useQuery({
    queryKey: [site && cloudPath(v, site, "telemetry")],
    queryFn: ({ signal }) => api<Telemetry>(cloudPath(v, site!, "telemetry"), { signal }),
    enabled: cloud,
    refetchInterval: 2 * MINUTE,
    staleTime: MINUTE,
  });
  const devicesPath = v.preview ? "/devices" : "/my/devices";
  const devices = useQuery({
    queryKey: [devicesPath],
    queryFn: ({ signal }) => api<Device[]>(devicesPath, { signal }),
    enabled: !!site && !cloud,
    refetchInterval: 30000,
  });
  if (!site) return { data: undefined, isPending: true, error: null as Error | null, refetch: () => {} };
  if (cloud)
    return {
      data: telemetry.data ? telemetryNow(telemetry.data, site) : undefined,
      isPending: telemetry.isPending,
      error: telemetry.error,
      refetch: () => void telemetry.refetch(),
    };
  const own = (devices.data ?? []).filter((d) => d.modem !== null && site.modem_ids.includes(d.modem));
  const seen = own
    .map((d) => d.last_seen)
    .filter((t): t is string => !!t)
    .sort()
    .at(-1);
  return {
    data: devices.data
      ? ({
          flow: completeFlow(localFlow(own)),
          updated: seen ? new Date(seen) : null,
          capacity: site.installed_capacity_kwp,
          warnings: [],
          summary: null,
        } satisfies Now)
      : undefined,
    isPending: devices.isPending,
    error: devices.error,
    refetch: () => void devices.refetch(),
  };
}

type HistoryPoint = Record<string, number | string | null | undefined> & { timeStamp?: string | number };
type History = { stationDataItems: HistoryPoint[]; balance?: Record<string, number | null> | null };

const emptyEnergy = (): Energy => ({
  production: null,
  consumption: null,
  purchased: null,
  feed_in: null,
  charge: null,
  discharge: null,
});

function powerPoint(p: HistoryPoint, provider: string): PowerPoint | null {
  const at = cloudDate(p.timeStamp ?? null);
  if (!at) return null;
  const kw = (v: unknown) => (n(v) === null ? null : (v as number) / 1000);
  let grid = n(p.gridPower);
  let battery = n(p.batteryPower);
  if (provider === "deye") {
    // Deye: + разряд у батареи; покупка/продажа точнее общей мощности сети
    if (n(p.purchasePower) !== null || n(p.wirePower) !== null)
      grid = Math.abs(n(p.purchasePower) ?? 0) - Math.abs(n(p.wirePower) ?? 0);
    if (n(p.chargePower) !== null || n(p.dischargePower) !== null)
      battery = Math.abs(n(p.chargePower) ?? 0) - Math.abs(n(p.dischargePower) ?? 0);
    else if (battery !== null) battery = -battery;
  }
  const flow = { pv: n(p.generationPower), load: n(p.consumptionPower), grid, battery, soc: n(p.batterySOC) };
  if (provider === "deye") {
    flow.grid = deyeGridDirection(flow, n(p.purchasePower), n(p.wirePower)) ?? flow.grid;
  }
  const f = completeFlow(flow);
  return { t: at.getTime(), pv: kw(f.pv), load: kw(f.load), grid: kw(f.grid), battery: kw(f.battery), soc: f.soc };
}

/** Энергия по точкам мощности (трапеции, пропуски дольше 45 минут не считаем). */
function integrate(points: PowerPoint[]): Energy {
  const e = emptyEnergy();
  const add = (key: keyof Energy, v: number) => (e[key] = (e[key] ?? 0) + v);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const h = (b.t - a.t) / 3600000;
    if (h <= 0 || h > 0.75) continue;
    const mid = (x: Num, y: Num) => (typeof x === "number" && typeof y === "number" ? ((x + y) / 2) * h : null);
    const pv = mid(a.pv, b.pv),
      load = mid(a.load, b.load),
      grid = mid(a.grid, b.grid),
      bat = mid(a.battery, b.battery);
    if (pv !== null) add("production", pv);
    if (load !== null) add("consumption", load);
    if (grid !== null) {
      if (grid >= 0) add("purchased", grid);
      else add("feed_in", -grid);
    }
    if (bat !== null) {
      if (bat >= 0) add("charge", bat);
      else add("discharge", -bat);
    }
  }
  return e;
}

function energyOf(p: HistoryPoint | undefined): Energy {
  return {
    production: n(p?.generationValue),
    consumption: n(p?.consumptionValue),
    purchased: n(p?.purchaseValue),
    feed_in: n(p?.gridValue),
    charge: n(p?.chargeValue),
    discharge: n(p?.dischargeValue),
  };
}

function sumEnergy(list: Energy[]): Energy {
  const out = emptyEnergy();
  for (const e of list)
    for (const key of Object.keys(out) as (keyof Energy)[])
      if (e[key] !== null) out[key] = (out[key] ?? 0) + e[key]!;
  return out;
}

type ArchiveDay = { day: string; production: number | null; consumption: number | null; purchased: number | null; feed_in: number | null };
const archiveEnergy = (d: ArchiveDay | undefined): Energy => ({
  production: d?.production ?? null,
  consumption: d?.consumption ?? null,
  purchased: d?.purchased ?? null,
  feed_in: d?.feed_in ?? null,
  charge: null,
  discharge: null,
});

function archivePath(v: Viewer, site: SiteInfo, from: string, to: string) {
  return sitePath(v, site.id) + "/archive?" + new URLSearchParams({ from, to });
}
function addDays(date: string, days: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function localProfile(v: Viewer, site: SiteInfo, devices: Device[], day: string): Promise<PowerPoint[]> {
  const own = devices.filter((d) => d.modem !== null && site.modem_ids.includes(d.modem));
  const start = new Date(day + "T00:00:00Z");
  const from = new Date(start.getTime() - 14 * 3600000).toISOString();
  const to = new Date(Math.min(Date.now(), start.getTime() + 38 * 3600000)).toISOString();
  const readings = await Promise.all(
    own.map(async (device) => {
      const reply = await api<{ points: ({ timestamp: string } & Record<string, unknown>)[] }>(
        "/devices/" + device.id + "/history?" + new URLSearchParams({ from, to, limit: "5000" }),
      );
      return { device, points: reply.points };
    }),
  );
  const buckets = new Map<number, Map<number, Record<string, unknown>>>();
  for (const { device, points } of readings)
    for (const point of points) {
      const date = new Date(point.timestamp);
      if (!Number.isFinite(date.getTime()) || dateInZone(date, site.timezone) !== day) continue;
      const slot = Math.floor(date.getTime() / 300000) * 300000;
      if (!buckets.has(slot)) buckets.set(slot, new Map());
      buckets.get(slot)!.set(device.id, point);
    }
  return Array.from(buckets, ([t, points]) => {
    const measured = own.map((d) => ({ ...d, status: points.has(d.id) ? "online" : "offline", last_data: points.get(d.id) || {} }));
    const f = completeFlow(localFlow(measured));
    const kw = (x: number | null) => (x === null ? null : x / 1000);
    return { t, pv: kw(f.pv), load: kw(f.load), grid: kw(f.grid), battery: kw(f.battery), soc: f.soc };
  }).sort((a, b) => a.t - b.t);
}

/** График мощности и энергия выбранного дня. */
export function useDayPower(v: Viewer, site: SiteInfo | undefined, date: string) {
  return useQuery({
    queryKey: ["day", v.preview, site?.id, date],
    enabled: !!site,
    staleTime: 3 * MINUTE,
    refetchInterval: date === (site && dateInZone(new Date(), site.timezone)) ? 5 * MINUTE : false,
    queryFn: async ({ signal }): Promise<DayPower> => {
      const s = site!;
      const history = (q: Record<string, string>) =>
        api<History>(cloudPath(v, s, "history") + "?" + new URLSearchParams(q), { signal });
      if (!isCloud(s)) {
        const devices = await api<Device[]>(v.preview ? "/devices" : "/my/devices", { signal });
        const points = await localProfile(v, s, devices, date);
        return { date, points, energy: integrate(points) };
      }
      if (s.provider_code === "isolar") {
        const days = await api<ArchiveDay[]>(archivePath(v, s, date, addDays(date, 1)), { signal });
        return { date, points: [], energy: archiveEnergy(days[0]) };
      }
      if (s.provider_code === "wattseek") {
        const [power, balance] = await Promise.allSettled([
          history({ mode: "D", date, kind: "power" }),
          history({ mode: "D", date, kind: "balance" }),
        ]);
        if (power.status === "rejected" && balance.status === "rejected") throw power.reason;
        const points =
          power.status === "fulfilled"
            ? power.value.stationDataItems.map((p) => powerPoint(p, s.provider_code)).filter((p): p is PowerPoint => !!p)
            : [];
        const b = balance.status === "fulfilled" ? balance.value.balance : null;
        const energy = b
          ? { ...emptyEnergy(), production: n(b.genValue), consumption: n(b.useValue), purchased: n(b.buyValue), feed_in: n(b.onGridValue) }
          : integrate(points);
        return { date, points, energy };
      }
      const [power, month] = await Promise.allSettled([
        history({ mode: "D", date }),
        history({ mode: "M", date: date.slice(0, 7) }),
      ]);
      if (power.status === "rejected" && month.status === "rejected") throw power.reason;
      const points =
        power.status === "fulfilled"
          ? power.value.stationDataItems.map((p) => powerPoint(p, s.provider_code)).filter((p): p is PowerPoint => !!p).sort((a, b) => a.t - b.t)
          : [];
      const day = month.status === "fulfilled" ? month.value.stationDataItems.find((p) => Number(p.day) === Number(date.slice(8))) : undefined;
      const cloudEnergy = energyOf(day);
      const measured = integrate(points);
      // облачный итог дня точнее; чего в нём нет — берём из графика
      const energy = Object.fromEntries(
        (Object.keys(cloudEnergy) as (keyof Energy)[]).map((k) => [k, cloudEnergy[k] ?? measured[k]]),
      ) as Energy;
      return { date, points, energy };
    },
  });
}

/** Столбцы энергии: дни месяца, месяцы года или годы. */
export function useEnergy(v: Viewer, site: SiteInfo | undefined, mode: EnergyReport["mode"], date: string) {
  return useQuery({
    queryKey: ["energy", v.preview, site?.id, mode, date],
    enabled: !!site && (hasHistory(site) || LITE.includes(site.provider_code)),
    staleTime: 10 * MINUTE,
    queryFn: ({ signal }) => energyReport(v, site!, mode, date, signal),
  });
}

function labels(mode: EnergyReport["mode"], date: string, known: string[]) {
  if (mode === "month") {
    const count = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate();
    return Array.from({ length: count }, (_, i) => date + "-" + String(i + 1).padStart(2, "0"));
  }
  if (mode === "year") return Array.from({ length: 12 }, (_, i) => date + "-" + String(i + 1).padStart(2, "0"));
  return [...new Set(known)].sort();
}

export type Totals = { today: Energy; month: Energy; year: Energy; total: Energy };

/** Итоги для сводки: сегодня, месяц, год, всё время. */
export function useTotals(v: Viewer, site: SiteInfo | undefined, now: Now | undefined) {
  const today = site ? dateInZone(new Date(), site.timezone) : "";
  const day = useDayPower(v, site, today);
  const [month, year, total] = useQueries({
    queries: (["month", "year", "total"] as const).map((mode) => ({
      queryKey: ["energy", v.preview, site?.id, mode, mode === "month" ? today.slice(0, 7) : mode === "year" ? today.slice(0, 4) : ""],
      enabled: !!site && (hasHistory(site) || LITE.includes(site.provider_code)),
      staleTime: 10 * MINUTE,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        energyReport(v, site!, mode, mode === "month" ? today.slice(0, 7) : mode === "year" ? today.slice(0, 4) : "", signal),
    })),
  });
  // копии: ниже значения дополняются, а объекты из кэша запросов менять нельзя
  const totals: Totals = {
    today: { ...(day.data?.energy ?? emptyEnergy()) },
    month: { ...(month.data?.total ?? emptyEnergy()) },
    year: { ...(year.data?.total ?? emptyEnergy()) },
    total: { ...(total.data?.total ?? emptyEnergy()) },
  };
  // облака без длинной истории (WattSeek, i.Solar) сами знают выработку за сегодня и за всё время
  const summary = now?.summary;
  if (summary) {
    if (totals.today.production === null) totals.today.production = n(summary.daily);
    totals.total = {
      ...totals.total,
      production: Math.max(n(summary.production) ?? 0, totals.total.production ?? 0) || null,
      consumption: Math.max(n(summary.consumption) ?? 0, totals.total.consumption ?? 0) || null,
    };
  }
  // итог месяца/года не может быть меньше сегодняшнего
  for (const key of ["month", "year", "total"] as const)
    for (const f of Object.keys(totals.today) as (keyof Energy)[]) {
      const t = totals.today[f];
      if (t !== null && (totals[key][f] === null || totals[key][f]! < t)) totals[key][f] = t;
    }
  return { totals, loading: day.isPending };
}

async function energyReport(v: Viewer, s: SiteInfo, mode: EnergyReport["mode"], date: string, signal: AbortSignal): Promise<EnergyReport> {
  let bars: (Energy & { label: string })[];
  if (hasHistory(s)) {
    const reply = await api<History>(
      cloudPath(v, s, "history") +
        "?" +
        new URLSearchParams({ mode: mode === "month" ? "M" : mode === "year" ? "Y" : "T", date: mode === "total" ? "" : date }),
      { signal },
    );
    const key = (p: HistoryPoint) =>
      [p.year, p.month && String(p.month).padStart(2, "0"), p.day && String(p.day).padStart(2, "0")].filter(Boolean).join("-");
    const known = new Map(reply.stationDataItems.map((p) => [key(p), energyOf(p)]));
    bars = labels(mode, date, [...known.keys()]).map((label) => ({ label, ...(known.get(label) ?? emptyEnergy()) }));
  } else {
    const today = dateInZone(new Date(), s.timezone);
    const from = mode === "month" ? date + "-01" : mode === "year" ? date + "-01-01" : addDays(today, -399);
    const to = mode === "month" ? addDays(from, 40).slice(0, 7) + "-01" : mode === "year" ? String(Number(date) + 1) + "-01-01" : addDays(today, 1);
    const days = await api<ArchiveDay[]>(archivePath(v, s, from, to), { signal });
    const cut = mode === "month" ? 10 : mode === "year" ? 7 : 4;
    const groups = new Map<string, Energy[]>();
    for (const d of days) {
      const k = d.day.slice(0, cut);
      groups.set(k, [...(groups.get(k) ?? []), archiveEnergy(d)]);
    }
    bars = labels(mode, date, [...groups.keys()]).map((label) => ({
      label,
      ...(groups.has(label) ? sumEnergy(groups.get(label)!) : emptyEnergy()),
    }));
  }
  return { mode, date, bars, total: sumEnergy(bars) };
}
