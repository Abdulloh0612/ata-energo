import { CatalogEditor } from "./catalog-editor";
import { FilterChip, LiveValue, SearchField } from "./ui";
import "./filters.css";
import { WeatherButton } from "./station-weather";
import { StationDashboard } from "./station-dashboard";
import {
  energyShort, MiniFlow, siteHref, sitePower, siteSoc, siteUpdated, sitesLivePath, SiteTileGrid, useSiteMetrics,
  type Live, type SitesLive, emsToLive,
} from "./site-tiles";
import { validateForm } from "./form";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Activity,
  ArrowLeft,
  ArrowUpDown,
  BatteryCharging,
  Bookmark,
  Check,
  Clock3,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Gauge,
  Grid2X2,
  LayoutList,
  Map as MapIcon,
  MapPin,
  Plus,
  Radio,
  Search,
  Sun,
  Thermometer,
  UserRound,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { api, toast, useList, useSession, useLiveDevices } from "./core";
import { BatteryRing, SiteMap, TelemetryChart } from "./visuals";
import type { HistorySample, Period } from "./visuals";
import "./inventory.css";

type Section = "clients" | "sites" | "devices";
type Entity = { id: string | number };
type Modem = {
  id: number;
  name: string;
  serial: string;
  status: string;
  site: string;
  last_seen: string | null;
};
type Client = {
  id: number;
  name: string;
  phone: string;
  address: string;
  user: number | null;
  username: string | null;
  tariff?: "residential" | "commercial";
  created_at: string;
  devices_count: number;
  online_count: number;
  modems: Modem[] | null;
};
type Site = {
  id: string;
  catalog_id?: number | null;
  can_assign?: boolean;
  can_unassign?: boolean;
  name: string;
  client_id: number | null;
  client_name: string | null;
  external_id: string;
  status: string;
  provider_code: string;
  provider_name: string;
  mock: boolean;
  archived: boolean;
  latitude: number | null;
  longitude: number | null;
  modem_ids: number[];
  device_count: number;
  address: string;
  timezone: string;
  last_synced_at: string | null;
};
type Device = {
  id: number;
  client: number;
  client_name: string;
  modem: number | null;
  modem_serial: string | null;
  name: string;
  device_id: string;
  device_type: string;
  type_display: string;
  serial_number: string;
  status: string;
  last_seen: string | null;
  last_data: Record<string, number | string | null> | null;
  created_at: string;
};
type Alert = {
  id: number;
  device: number;
  client_id: number;
  kind: string;
  text: string;
  created_at: string;
  is_read: boolean;
};
type Work = {
  id: number;
  title: string;
  status: string;
  client_id: number | null;
  device_id: number | null;
  created_at: string;
  updated_at: string;
};
type Service = {
  model: string | null;
  nominal_watts: number | null;
  installed_on: string | null;
  serviced_on: string | null;
  service_due_on: string | null;
  warranty_until: string | null;
  maintenance: boolean;
  can_edit: boolean;
  condition: string;
};
type QueryState = {
  isLoading: boolean;
  error: Error | null;
  refetch: () => unknown;
};
const names = { clients: "Клиенты", sites: "Объекты", devices: "Оборудование" };
const states: Record<string, string> = {
  online: "В сети",
  normal: "В сети",
  offline: "Без связи",
  empty: "Нет устройств",
  unknown: "Нет данных",
  warning: "Частично в сети",
  problem: "Ошибка",
  maintenance: "На обслуживании",
  low: "Низкая мощность",
  open: "Открыта",
  progress: "В работе",
  closed: "Закрыта",
};
const builtInProviders: Record<string, string> = {
  local: "Локальный модем",
  deye: "Deye Cloud",
  valueclouds: "ValueClouds",
  eybond: "Eybond",
};
const units = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const formatValue = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) ? units.format(n) : "—";
const siteProvider = (site: Site) =>
  (builtInProviders[site.provider_code] || site.provider_name) +
  (site.mock ? " (демо)" : "");
const clientEditor = (role: string) =>
  ["admin", "manager", "it_head"].includes(role);
const deviceName = (d: Device) => d.name || d.type_display || d.device_id;
const siteFor = (d: Device, sites: Site[]) =>
  sites.find((s) => d.modem !== null && s.modem_ids?.includes(d.modem));
const isoDay = (s?: string | null) => (s ? s.slice(0, 10) : "");
const dateText = (s?: string | null, zone = "Asia/Bishkek") =>
  s
    ? new Date(s).toLocaleDateString("ru-RU", {
        timeZone: zone,
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Не удалось выполнить запрос";

function Age({ value, zone }: { value: string | null; zone?: string }) {
  if (!value) return <span className="muted">Нет данных</span>;
  const n = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 1000),
  );
  let label = n + " сек";
  if (n >= 60) label = Math.floor(n / 60) + " мин";
  if (n >= 3600)
    label = Math.floor(n / 3600) + " ч " + Math.floor((n % 3600) / 60) + " мин";
  if (n >= 86400) label = Math.floor(n / 86400) + " дн";
  return (
    <time
      dateTime={value}
      title={new Date(value).toLocaleString("ru-RU", {
        timeZone: zone || "Asia/Bishkek",
      })}
    >
      {label} назад
    </time>
  );
}
function Badge({ status }: { status: string }) {
  return (
    <span className={"inv-badge inv-" + status}>
      <i />
      {states[status] || status || "Нет данных"}
    </span>
  );
}
function Person({ name }: { name: string }) {
  return (
    <span className="inv-initials" aria-hidden="true">
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}
function EntityLink({
  section,
  id,
  label,
  preview,
  rowLink = false,
}: {
  section: Section;
  id: string | number;
  label: string;
  preview?: string;
  rowLink?: boolean;
}) {
  return (
    <Link
      className={rowLink ? "inv-entity inv-row-link" : "inv-entity"}
      to={"/" + section + "/" + id}
      title={preview || label}
    >
      {label}
    </Link>
  );
}
function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="inv-empty">
      <Search size={23} strokeWidth={1.5} />
      <span>{children}</span>
    </div>
  );
}
function Wait({ query }: { query: QueryState }) {
  if (query.error)
    return (
      <div className="inv-error" role="alert">
        {query.error.message}{" "}
        <button type="button" onClick={() => query.refetch()}>
          Повторить
        </button>
      </div>
    );
  if (query.isLoading)
    return (
      <div className="inv-loading" role="status" aria-label="Загрузка">
        <i />
        <i />
        <i />
      </div>
    );
  return null;
}
function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="inv-scrim" />
        <Dialog.Content className="inv-sheet" aria-describedby={undefined}>
          <div className="inv-sheet-title">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="inv-icon" aria-label="Закрыть">
              <X size={18} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Password({
  value,
  onChange,
  required,
}: {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const [show, setShow] = useState(false);
  const id = useId();
  return (
    <div className="inv-field">
      <label htmlFor={id}>Пароль</label>
      <div className="inv-password">
        <input
          id={id}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          aria-label={show ? "Скрыть пароль" : "Показать пароль"}
          onClick={() => setShow(!show)}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </div>
  );
}
function Subhead({
  section,
  title,
  meta,
  action,
  back,
}: {
  section: Section;
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  back?: { to: string; label: string };
}) {
  return (
    <header className="inv-page-head">
      <div>
        <Link className="inv-back" to={back?.to ?? "/" + section}>
          <ArrowLeft size={14} />
          {back?.label ?? names[section]}
        </Link>
        <h1>{title}</h1>
        {meta && <div className="inv-head-meta">{meta}</div>}
      </div>
      {action}
    </header>
  );
}
function Tabs({
  tabs,
  tab,
  set,
}: {
  tabs: string[];
  tab: string;
  set: (tab: string) => void;
}) {
  return (
    <nav aria-label="Разделы карточки" className="inv-tabs">
      {tabs.map((t) => (
        <button
          className={t === tab ? "selected" : ""}
          aria-current={t === tab ? "page" : undefined}
          key={t}
          onClick={() => set(t)}
        >
          {t}
        </button>
      ))}
    </nav>
  );
}
type Column<T> = {
  name: string;
  text: (row: T) => string | number;
  render?: (row: T) => ReactNode;
};
function Table<T extends Entity>({
  rows,
  columns,
  rowLinks = false,
}: {
  rowLinks?: boolean;
  rows: T[];
  columns: Column<T>[];
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const defs = useMemo<ColumnDef<T>[]>(
    () =>
      columns.map((c) => ({
        id: c.name,
        header: c.name,
        accessorFn: c.text,
        cell: (info) =>
          c.render
            ? c.render(info.row.original)
            : (info.getValue() as ReactNode),
      })),
    [columns],
  );
  const table = useReactTable({
    data: rows,
    columns: defs,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: (r) => String(r.id),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  if (!rows.length) return <Empty>Записей по выбранным условиям нет</Empty>;
  return (
    <div className="inv-scroll">
      <table className="inv-table">
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((h) => (
                <th
                  key={h.id}
                  aria-sort={
                    h.column.getIsSorted() === "asc"
                      ? "ascending"
                      : h.column.getIsSorted() === "desc"
                        ? "descending"
                        : undefined
                  }
                >
                  <button onClick={h.column.getToggleSortingHandler()}>
                    {flexRender(h.column.columnDef.header, h.getContext())}
                    <ArrowUpDown size={11} />
                  </button>
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id} className={rowLinks ? "inv-linked-row" : undefined}>
              {row.getVisibleCells().map((cell) => (
                <td
                  key={cell.id}
                  data-label={String(cell.column.columnDef.header)}
                >
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function csv<T>(rows: T[], columns: Column<T>[], file: string) {
  const escape = (value: string | number) => {
    let text = String(value);
    if (/^[\s]*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const lines = [
    columns.map((c) => c.name),
    ...rows.map((row) => columns.map((c) => c.text(row))),
  ];
  const url = URL.createObjectURL(
    new Blob(
      ["\ufeff", lines.map((line) => line.map(escape).join(";")).join("\r\n")],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = file + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
type Filter = { key: string; title: string; options: [string, string][] };
function Filters({
  filters,
  query,
  change,
  saveKey,
  exportCSV,
}: {
  filters: Filter[];
  query: URLSearchParams;
  change: (q: URLSearchParams) => void;
  saveKey: string;
  exportCSV: () => void;
}) {
  const [saved, setSaved] = useState(() => {
    try {
      return localStorage.getItem(saveKey);
    } catch {
      return null;
    }
  });
  const [notice, setNotice] = useState("");
  function set(key: string, value: string) {
    const next = new URLSearchParams(query);
    if (value) next.set(key, value);
    else next.delete(key);
    change(next);
    setNotice("");
  }
  function save() {
    try {
      localStorage.setItem(saveKey, query.toString());
      setSaved(query.toString());
      setNotice("Фильтр сохранён");
    } catch {
      setNotice("Браузер не разрешил сохранить фильтр");
    }
  }
  const active = filters.filter((f) => query.get(f.key)).length;
  const hasQuery = !!query.get("q");
  return (
    <div className="filterbar inv-filters">
      <div className="filterbar-row">
        <SearchField
          label="Искать в списке"
          placeholder="Поиск в списке"
          value={query.get("q") || ""}
          onChange={(v) => set("q", v)}
        />
        <div className="filter-actions">
          <button
            type="button"
            className="filter-tool"
            aria-label="Сохранить текущие фильтры"
            title="Сохранить текущие фильтры"
            onClick={save}
          >
            <Bookmark size={16} />
          </button>
          <button
            type="button"
            className="filter-tool"
            aria-label="Скачать CSV"
            title="Скачать CSV"
            onClick={exportCSV}
          >
            <Download size={16} />
            <span className="tool-label">CSV</span>
          </button>
        </div>
      </div>
      <div className="chips">
        {(active > 0 || hasQuery) && (
          <button
            type="button"
            className="filter-reset"
            onClick={() => {
              const next = new URLSearchParams(query);
              next.delete("q");
              for (const f of filters) next.delete(f.key);
              change(next);
              setNotice("");
            }}
          >
            <X size={14} />
            Сбросить{active ? " (" + active + ")" : ""}
          </button>
        )}
        {filters.map((f) => (
          <FilterChip
            key={f.key}
            title={f.title
              .replace(/^Все /, "")
              .replace(/^./, (c) => c.toUpperCase())}
            allLabel={/^Все /.test(f.title) ? f.title : "Любое"}
            value={query.get(f.key) || ""}
            options={f.options.map(([value, label]) => ({ value, label }))}
            onChange={(v) => set(f.key, v)}
          />
        ))}
        {saved !== null && (
          <button
            type="button"
            className="chip"
            onClick={() => {
              change(new URLSearchParams(saved));
              setNotice("Фильтр применён");
            }}
          >
            <Bookmark size={14} />
            Мой фильтр
          </button>
        )}
      </div>
      {notice && (
        <small className="filter-note" role="status">
          {notice}
        </small>
      )}
    </div>
  );
}
function RequestLink({ client, device }: { client?: number; device?: number }) {
  return (
    <Link
      className="btn primary"
      to={
        "/requests?new=1" +
        (client ? "&client=" + client : "") +
        (device ? "&device=" + device : "")
      }
    >
      <Plus size={16} />
      Создать заявку
    </Link>
  );
}
function Notes({
  items,
}: {
  items: { id: string; title: string; meta: string; to?: string }[];
}) {
  return items.length ? (
    <ul className="inv-notes">
      {items.map((item) => (
        <li key={item.id}>
          <div>
            {item.to ? <Link to={item.to}>{item.title}</Link> : item.title}
          </div>
          <small>{item.meta}</small>
        </li>
      ))}
    </ul>
  ) : (
    <Empty>Пока нет записей</Empty>
  );
}
function ApiError({ err }: { err: string }) {
  return err ? (
    <p className="inv-error" role="alert">
      {err}
    </p>
  ) : null;
}

function useSave(done: () => void, paths: string[]) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const cache = useQueryClient();
  async function save(work: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
      await Promise.all(
        paths.map((path) => cache.invalidateQueries({ queryKey: [path] })),
      );
      done();
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, save };
}
function matches(needle: string | null, values: (string | null | undefined)[]) {
  const clean = needle?.trim().toLocaleLowerCase("ru") || "";
  return (
    !clean || values.some((s) => s?.toLocaleLowerCase("ru").includes(clean))
  );
}
function clientPhone(value: string) {
  const raw = value.trim();
  const digits = raw.replace(/\D/g, "");
  if (/^[+\d\s().-]+$/.test(raw)) {
    const kyrgyz = /^(?:996|0)(\d{3})(\d{2})(\d{2})(\d{2})$/.exec(digits);
    if (kyrgyz) {
      const [, prefix, first, second, third] = kyrgyz;
      return { label: `+996 ${prefix} ${first}-${second}-${third}`, dial: `+996${prefix}${first}${second}${third}` };
    }
    const plusSeven = /^7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(digits);
    if (plusSeven) {
      const [, prefix, first, second, third] = plusSeven;
      return { label: `+7 (${prefix}) ${first}-${second}-${third}`, dial: `+7${prefix}${first}${second}${third}` };
    }
  }
  return { label: raw, dial: raw };
}

function ClientPhone({ value, empty = "—" }: { value: string; empty?: string }) {
  const { label, dial } = clientPhone(value);
  return label ? <a className="inv-phone" href={"tel:" + dial}>{label}</a> : empty;
}

function sourceOptions(sites: Site[]): [string, string][] {
  return Array.from(
    new Map(sites.map((s) => [s.provider_code, siteProvider(s)])),
  );
}
function ListHead({
  title,
  count,
  action,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
}) {
  return (
    <header className="inv-page-head">
      <div>
        <h1>{title}</h1>
        {count !== undefined && (
          <small className="muted">Записей в каталоге: {count}</small>
        )}
      </div>
      {action}
    </header>
  );
}
function siteColumns(returnTo?: string): Column<Site>[] {
  return [
    {
      name: "Объект",
      text: (s) => s.name,
      render: (s) => (
        <div className="inv-cell">
          <span className="inv-small-icon">
            <Sun size={18} />
          </span>
          <div>
            {returnTo ? (
              <Link className="inv-entity inv-row-link" to={siteHref(s)} state={{ returnTo }}>{s.name}</Link>
            ) : (
              <EntityLink section="sites" id={s.id} label={s.name} preview={s.address} />
            )}
            <small className="site-list-text" title={s.address || s.external_id}>{s.address || s.external_id}</small>
          </div>
        </div>
      ),
    },
    {
      name: "Статус",
      text: (s) => states[s.status] || s.status,
      render: (s) => <Badge status={s.status} />,
    },
    {
      name: "Клиент",
      text: (s) => s.client_name || "Ждёт назначения",
      render: (s) =>
        s.client_id ? (
          <EntityLink
            section="clients"
            id={s.client_id}
            label={s.client_name || "Клиент"}
          />
        ) : (
          <span className="muted">Ждёт назначения</span>
        ),
    },
    {
      name: "Источник",
      text: siteProvider,
      render: (s) => <span className="inv-tag">{siteProvider(s)}</span>,
    },
    { name: "Устройства", text: (s) => s.device_count },
  ];
}
function siteMetricColumns(byId: ReadonlyMap<string, Live>, totals?: Record<string, number>): Column<Site>[] {
  return [
    {
      name: "Мощность",
      text: (s) => {
        const live = byId.get(s.id);
        return sitePower(live?.pv_w) + " / " + sitePower(live?.load_w) + " кВт";
      },
      render: (s) => {
        const live = byId.get(s.id);
        return <div className="inv-power"><span><Sun size={13} /> {sitePower(live?.pv_w)} кВт</span><span><Zap size={13} /> {sitePower(live?.load_w)} кВт</span></div>;
      },
    },
    {
      name: "Батарея",
      text: (s) => siteSoc(byId.get(s.id)),
      render: (s) => {
        const live = byId.get(s.id);
        const soc = live?.soc;
        if (soc == null || !Number.isFinite(soc) || soc < 0 || soc > 100) return "—";
        const charge = Math.round(soc);
        return (
          <span className="inv-charge" title={siteSoc(live)}>
            <meter min={0} max={100} low={20} optimum={90} value={charge} aria-label="Заряд батареи" />
            <strong>{charge}%</strong>
          </span>
        );
      },
    },
    {
      name: "Выработка",
      text: (s) => totals?.[s.id] ?? "",
      render: (s) => totals?.[s.id] == null ? "—" : energyShort(totals[s.id]),
    },
    {
      name: "Обновление",
      text: (s) => byId.get(s.id)?.updated_at || s.last_synced_at || "",
      render: (s) => {
        const live = byId.get(s.id);
        return live?.error
          ? <span className="danger" title={live.error}>Источник недоступен</span>
          : siteUpdated(live, s.last_synced_at);
      },
    },
  ];
}
function deviceColumns(sites: Site[]): Column<Device>[] {
  return [
    {
      name: "Устройство",
      text: deviceName,
      render: (d) => (
        <div className="inv-cell">
          <span className="inv-small-icon">
            <Cpu size={17} />
          </span>
          <div>
            <EntityLink
              section="devices"
              id={d.id}
              label={deviceName(d)}
              preview={d.serial_number || d.device_id}
            />
            <small className="inv-mono">{d.serial_number || d.device_id}</small>
          </div>
        </div>
      ),
    },
    { name: "Тип", text: (d) => d.type_display },
    {
      name: "Связь",
      text: (d) => states[d.status] || d.status,
      render: (d) => <Badge status={d.status} />,
    },
    {
      name: "Клиент",
      text: (d) => d.client_name,
      render: (d) => (
        <EntityLink section="clients" id={d.client} label={d.client_name} />
      ),
    },
    {
      name: "Объект",
      text: (d) => siteFor(d, sites)?.name || "—",
      render: (d) => {
        const s = siteFor(d, sites);
        return s ? (
          <EntityLink section="sites" id={s.id} label={s.name} />
        ) : (
          "—"
        );
      },
    },
    {
      name: "Последняя связь",
      text: (d) => d.last_seen || "",
      render: (d) => <Age value={d.last_seen} />,
    },
  ];
}
function ClientList() {
  const { me, access } = useSession();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const clients = useList<Client[]>("/clients", true, 30000);
  const sites = useList<Site[]>("/crm/sites", access.sections.sites, 60000);
  const alerts = useList<Alert[]>("/crm/active-alerts", access.sections.alerts, 30000);
  const allSites = access.sections.sites ? (sites.data ?? []).filter((s) => !s.archived) : [];
  const alerted = new Set((alerts.data || []).map((a) => a.client_id));
  const sitesByClient = new Map<number, Site[]>();
  for (const site of allSites) {
    if (site.client_id === null) continue;
    const owned = sitesByClient.get(site.client_id) ?? [];
    owned.push(site);
    sitesByClient.set(site.client_id, owned);
  }
  const ownSites = (client: Client) => sitesByClient.get(client.id) ?? [];
  const search = params.get("q");
  const phoneSearch = search && /^[+\d\s().-]+$/.test(search) ? search.replace(/\D/g, "") : "";
  const rows = (clients.data || []).filter((c) => {
    const phone = clientPhone(c.phone);
    return (
      (matches(search, [c.name, c.phone, phone.label, c.username, c.address]) ||
        (phoneSearch && phone.dial.replace(/\D/g, "").includes(phoneSearch))) &&
      (!params.get("provider") ||
        ownSites(c).some((s) => s.provider_code === params.get("provider"))) &&
      (params.get("state") !== "alert" || alerted.has(c.id)) &&
      (params.get("state") !== "offline" ||
        (access.sections.devices && c.online_count < c.devices_count) ||
        ownSites(c).some((site) => site.status === "offline" || site.status === "warning"))
    );
  });
  const connection = (c: Client) => {
    const owned = ownSites(c);
    const online = owned.filter((s) => s.status === "normal" || s.status === "online").length;
    const partial = owned.filter((s) => s.status === "warning").length;
    return [
      owned.length ? `Объекты: ${online} из ${owned.length}${partial ? `, ${partial} с перебоями` : ""}` : "",
      access.sections.devices && c.devices_count ? `Устройства: ${c.online_count} из ${c.devices_count}` : "",
    ].filter(Boolean);
  };
  const columns: Column<Client>[] = [
    {
      name: "Клиент",
      text: (c) => c.name,
      render: (c) => (
        <div className="inv-cell">
          <Person name={c.name} />
          <div>
            <EntityLink
              section="clients"
              id={c.id}
              label={c.name}
              preview={c.address}
              rowLink
            />
            <small>{c.address || "Адрес не указан"}</small>
          </div>
        </div>
      ),
    },
    {
      name: "Телефон",
      text: (c) => clientPhone(c.phone).label || "—",
      render: (c) => <ClientPhone value={c.phone} />,
    },
    {
      name: "В сети",
      text: (c) => connection(c).join("; ") || "—",
      render: (c) => {
        const lines = connection(c);
        return lines.length ? <div className="inv-connection">{lines.map((line) => <span key={line}>{line}</span>)}</div> : "—";
      },
    },
    {
      name: "Источники",
      text: (c) =>
        [...new Set(ownSites(c).map(siteProvider))].join(", ") || "—",
    },
    {
      name: "Аварии",
      text: (c) => (alerted.has(c.id) ? "Есть активные аварии" : "—"),
      render: (c) =>
        alerted.has(c.id) ? (
          <span className="inv-badge inv-problem">
            <i />
            Есть аварии
          </span>
        ) : (
          "—"
        ),
    },
  ];
  return (
    <div className="inv-page">
      <ListHead
        title="Клиенты"
        count={clients.data?.length}
        action={
          (access.data_grants?.clients?.create ?? clientEditor(me.role)) && (
            <button className="btn primary" onClick={() => setCreating(true)}>
              <Plus size={16} />
              Добавить клиента
            </button>
          )
        }
      />
      <section className="card inv-card">
        <Filters
          filters={[
            {
              key: "state",
              title: "Состояние",
              options: [
                ["alert", "Есть аварии"],
                ["offline", "Есть без связи"],
              ],
            },
            {
              key: "provider",
              title: "Все источники",
              options: sourceOptions(allSites),
            },
          ]}
          query={params}
          change={setParams}
          saveKey={"ata-clients-filter-" + me.id}
          exportCSV={() => csv(rows, columns, "Клиенты")}
        />
        <Wait query={clients} />
        <Wait query={sites} />
        <Wait query={alerts} />
        {clients.data && <Table rows={rows} columns={columns} rowLinks />}
      </section>
      {creating && <ClientWizard onClose={() => setCreating(false)} />}
    </div>
  );
}
function SiteList() {
  const { me, access } = useSession();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [assign, setAssign] = useState<Site | null>(null);
  const sites = useList<Site[]>("/crm/sites");
  const navigate = useNavigate();
  const requestedView = params.get("view");
  const view = requestedView === "tiles" || requestedView === "map" ? requestedView : "table";
  const returnTo = "/sites" + useLocation().search;
  const { live, totals } = useSiteMetrics(view !== "map" && access.sections.telemetry !== false);
  const byId = useMemo(() => new Map(live.data?.items.map((item) => [item.id, item])), [live.data]);
  const status = params.get("status");
  const rows = (sites.data || []).filter(
    (s) =>
      matches(params.get("q"), [
        s.name,
        s.address,
        s.client_name,
        s.external_id,
      ]) &&
      (!params.get("provider") || s.provider_code === params.get("provider")) &&
      (!status || s.status === status || (status === "online" && s.status === "normal")),
  );
  const waiting = rows.filter(canAssignSite);
  const columns = useMemo(() => [...siteColumns(returnTo), ...siteMetricColumns(byId, totals)], [byId, totals, returnTo]);
  return (
    <div className="inv-page">
      <ListHead
        title="Объекты"
        count={sites.data?.length}
        action={
          <div className="inv-switch">
            {access.data_grants?.sites?.create && <button onClick={() => setCreating(true)}><Plus size={16} /> Добавить объект</button>}
            {[
              ["table", "Таблица", LayoutList],
              ["tiles", "Плитки", Grid2X2],
              ["map", "Карта", MapIcon],
            ].map((entry) => {
              const [key, label, icon] = entry;
              const Icon = icon as typeof MapIcon;
              return (
                <button
                  key={String(key)}
                  aria-pressed={view === key}
                  onClick={() => {
                    const next = new URLSearchParams(params);
                    next.set("view", String(key));
                    setParams(next);
                  }}
                >
                  <Icon size={15} />
                  {String(label)}
                </button>
              );
            })}
          </div>
        }
      />
      {waiting.length > 0 && (
        <details className="inv-queue">
          <summary>
            <Clock3 size={16} />
            Ждут назначения <b>{waiting.length}</b>
          </summary>
          <ul>
            {waiting.map((s) => (
              <li key={s.id}>
                <Link to={siteHref(s)} state={{ returnTo }}>{s.name}</Link>
                <span>{siteProvider(s)}</span>
                {access.sections.clients && (access.data_grants?.sites?.edit ?? clientEditor(me.role)) && (
                  <button className="inv-mini" onClick={() => setAssign(s)}>
                    Привязать к клиенту
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <section className="card inv-card inv-sites-card">
        <Filters
          query={params}
          change={setParams}
          filters={[
            {
              key: "status",
              title: "Все статусы",
              options: [
                ["online", "В сети"],
                ["warning", "Частично в сети"],
                ["offline", "Без связи"],
                ["empty", "Нет устройств"],
                ["unknown", "Нет данных"],
              ],
            },
            {
              key: "provider",
              title: "Все источники",
              options: sourceOptions(sites.data || []),
            },
          ]}
          saveKey={"ata-sites-filter-" + me.id}
          exportCSV={() => csv(rows, columns, "Объекты")}
        />
        <Wait query={sites} />
        {sites.data && view !== "map" && live.isError && (
          <p className="inv-site-live-status muted" role="status">Не удалось обновить текущие показатели объектов.</p>
        )}
        {sites.data &&
          (view === "map" ? (
            <SiteMap sites={rows} onOpen={(id) => navigate("/sites/" + encodeURIComponent(id), { state: { returnTo } })} />
          ) : view === "tiles" ? (
            <div className="inv-site-grid">
              <SiteTileGrid
                sites={rows}
                byId={byId}
                totals={totals}
                returnTo={returnTo}
                details={(s) => [s.address || s.client_name || "", "Устройства: " + s.device_count].filter(Boolean)}
              />
            </div>
          ) : (
            <Table rows={rows} columns={columns} rowLinks />
          ))}
      </section>
      {creating && <CatalogEditor section="sites" close={() => setCreating(false)} />}
      {assign && <Assignment site={assign} onClose={() => setAssign(null)} />}
    </div>
  );
}
const canAssignSite = (s: Site) => s.can_assign === true;

function changeSiteClient(siteID: string, change: { client_id: number } | { previous_client_id: number }) {
  return api("/crm/sites/" + siteID + "/client", {
    method: "PUT",
    body: JSON.stringify(change),
  });
}

function SiteChoice({ sites, value, onChange, empty }: {
  sites: Site[];
  value: string;
  onChange: (id: string) => void;
  empty: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {value && !sites.some((site) => site.id === value) && (
        <option value={value} disabled>Выбранный объект недоступен</option>
      )}
      {sites.map((site) => (
        <option key={site.id} value={site.id}>
          {site.name} · {site.external_id.startsWith("manual:") ? site.address || "Объект" : siteProvider(site) + " · " + site.external_id}
        </option>
      ))}
    </select>
  );
}
function Assignment({ site, onClose }: { site: Site; onClose: () => void }) {
  const clients = useList<Client[]>("/clients");
  const [id, setId] = useState("");
  const action = useSave(onClose, [
    "/crm/sites",
    "/crm/sites/" + site.id,
    "/crm/providers",
  ]);
  function submit(e: FormEvent) {
    e.preventDefault();
    void action.save(() =>
      changeSiteClient(site.id, { client_id: Number(id) }),
    );
  }
  return (
    <Sheet title="Привязать к клиенту" onClose={onClose}>
      <p>{site.name}</p>
      <Wait query={clients} />
      <form
        noValidate
        onSubmitCapture={validateForm}
        className="inv-form"
        onSubmit={submit}
      >
        <label>
          Клиент
          <select required value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Выберите клиента</option>
            {(clients.data || []).map((c) => (
              <option value={c.id} key={c.id}>
                {c.name} · #{c.id}
              </option>
            ))}
          </select>
        </label>
        <ApiError err={action.error} />
        <button className="btn primary" disabled={action.busy || !id}>
          Привязать
        </button>
      </form>
    </Sheet>
  );
}

function ClientSiteEditor({ clientId }: { clientId: number }) {
  const sites = useList<Site[]>("/crm/sites");
  const [selected, setSelected] = useState("");
  const freeSites = (sites.data || []).filter(canAssignSite);
  const linkedSites = (sites.data || []).filter((site) => site.client_id === clientId);
  const cache = useQueryClient();
  const action = useSave(() => setSelected(""), ["/crm/sites", "/crm/sites/live", "/clients", "/clients/" + clientId]);

  function change(siteID: string, link: boolean) {
    void action.save(async () => {
      try {
        await changeSiteClient(siteID, link ? { client_id: clientId } : { previous_client_id: clientId });
      } finally {
        void cache.invalidateQueries({ queryKey: ["/crm/sites/" + siteID] });
        void sites.refetch();
      }
    });
  }

  return (
    <section className="stack" aria-label="Привязка объектов">
      <h3>Объекты клиента</h3>
      <Wait query={sites} />
      {sites.data && (
        <>
          {linkedSites.length === 0 && <p className="muted">У клиента пока нет объектов.</p>}
          {linkedSites.map((site) => (
            <div className="row" key={site.id}>
              <span>{site.name}</span>
              {site.can_unassign && (
                <button type="button" className="btn" disabled={action.busy} onClick={() => change(site.id, false)}>
                  Отвязать
                </button>
              )}
            </div>
          ))}
          <label>
            Свободный объект
            <SiteChoice sites={freeSites} value={selected} onChange={setSelected}
              empty={freeSites.length ? "Выберите объект" : "Свободных объектов нет"} />
          </label>
          <div>
            <button type="button" className="btn" disabled={action.busy || !freeSites.some((site) => site.id === selected)}
              onClick={() => change(selected, true)}>
              Привязать объект
            </button>
          </div>
        </>
      )}
      <ApiError err={action.error} />
    </section>
  );
}

function ClientWizard({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { me, access } = useSession();
  const canAddModem = !me.role.startsWith("crm_") || access.data_grants?.devices?.create;
  const [step, setStep] = useState(0);
  const [data, setData] = useState({
    name: "",
    phone: "",
    address: "",
    tariff: "residential",
    login_username: "",
    login_password: "",
    modem_serial: "",
    modem_name: "",
    has_generator: false,
  });
  const [newID, setNewID] = useState<number>();
  const [login, setLogin] = useState(false);
  const [modem, setModem] = useState(false);
  const [siteID, setSiteID] = useState("");
  const canLink = access.sections.sites && (access.data_grants?.sites?.edit ?? clientEditor(me.role));
  const sites = useList<Site[]>("/crm/sites", !!canLink && step === 2);
  const freeSites = (sites.data || []).filter(canAssignSite);
  const selectedSite = freeSites.find((site) => site.id === siteID);
  const action = useSave(() => {}, [
    "/clients",
    "/devices",
    "/modems",
    "/crm/sites",
  ]);
  const field = (key: keyof typeof data, value: string | boolean) =>
    setData((old) => ({ ...old, [key]: value }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step < 2) {
      setStep(step + 1);
      return;
    }
    if (siteID && !selectedSite?.catalog_id) return;
    await action.save(async () => {
      const created = await api<Client>("/clients", {
        method: "POST",
        body: JSON.stringify({
          name: data.name.trim(),
          phone: data.phone.trim(),
          address: data.address.trim(),
          tariff: data.tariff,
          ...(login && {
            login_username: data.login_username.trim(),
            login_password: data.login_password,
          }),
          ...(selectedSite?.catalog_id && { site_id: selectedSite.catalog_id }),
          ...(canAddModem && modem && {
            modem_serial: data.modem_serial.trim(),
            modem_name: data.modem_name.trim(),
            has_generator: data.has_generator,
          }),
        }),
      }).catch((err) => {
        if (siteID) void sites.refetch();
        throw err;
      });
      setNewID(created.id);
    });
  }
  useEffect(() => {
    if (newID && !action.busy) {
      onClose();
      navigate("/clients/" + newID);
    }
  }, [newID, action.busy, navigate, onClose]);
  const steps = ["Данные", "Логин", "Оборудование"];
  return (
    <Sheet title="Новый клиент" onClose={onClose}>
      <ol className="inv-steps">
        {steps.map((s, i) => (
          <li
            className={i <= step ? "active" : ""}
            aria-current={i === step ? "step" : undefined}
            key={s}
          >
            <b>{i < step ? <Check size={13} /> : i + 1}</b>
            {s}
          </li>
        ))}
      </ol>
      <form
        noValidate
        onSubmitCapture={validateForm}
        className="inv-form"
        onSubmit={submit}
      >
        <h3>
          {["Данные клиента", "Доступ в кабинет", "Оборудование"][step]}
        </h3>
        {step === 0 && (
          <>
            <label>
              Имя или название
              <input
                required
                autoFocus
                maxLength={255}
                value={data.name}
                onChange={(e) => field("name", e.target.value)}
              />
            </label>
            <label>
              Телефон
              <input
                type="tel"
                value={data.phone}
                onChange={(e) => field("phone", e.target.value)}
              />
            </label>
            <label>
              Адрес
              <input
                value={data.address}
                onChange={(e) => field("address", e.target.value)}
              />
            </label>
            <label>
              Тариф на электроэнергию
              <select value={data.tariff} onChange={(e) => field("tariff", e.target.value)}>
                {Object.entries(TARIFFS).map(([k, t]) => (
                  <option key={k} value={k}>{t.label}</option>
                ))}
              </select>
              <small className="muted">По тарифу клиент видит в кабинете, сколько сэкономил на солнце.</small>
            </label>
          </>
        )}
        {step === 1 && (
          <>
            <label className="inv-check">
              <input
                type="checkbox"
                checked={login}
                onChange={(e) => setLogin(e.target.checked)}
              />
              Выдать логин сейчас
            </label>
            {login && (
              <>
                <label>
                  Логин
                  <input
                    required
                    autoComplete="off"
                    value={data.login_username}
                    onChange={(e) => field("login_username", e.target.value)}
                  />
                </label>
                <Password
                  value={data.login_password}
                  required
                  onChange={(value) => field("login_password", value)}
                />
              </>
            )}
          </>
        )}
        {step === 2 && (
          <>
            {canLink && !modem && (
              <>
                <Wait query={sites} />
                <label>
                  Свободный инвертор или объект
                  <SiteChoice sites={freeSites} value={siteID} onChange={setSiteID} empty="Без оборудования" />
                </label>
                {sites.data && freeSites.length === 0 && <small className="muted">Свободных объектов нет.</small>}
              </>
            )}
            {canAddModem && <label className="inv-check">
              <input
                type="checkbox"
                checked={modem}
                onChange={(e) => {
                  setModem(e.target.checked);
                  if (e.target.checked) setSiteID("");
                }}
              />
              Зарегистрировать новый модем
            </label>}
            {modem && (
              <>
                <label>
                  Серийный номер
                  <input
                    required
                    value={data.modem_serial}
                    onChange={(e) => field("modem_serial", e.target.value)}
                  />
                </label>
                <label>
                  Название модема
                  <input
                    value={data.modem_name}
                    onChange={(e) => field("modem_name", e.target.value)}
                  />
                </label>
                <label className="inv-check">
                  <input
                    type="checkbox"
                    checked={data.has_generator}
                    onChange={(e) => field("has_generator", e.target.checked)}
                  />
                  Есть генератор
                </label>
              </>
            )}
          </>
        )}
        <ApiError err={action.error} />
        <div className="inv-actions">
          {step > 0 && (
            <button
              type="button"
              className="btn"
              disabled={action.busy}
              onClick={() => setStep(step - 1)}
            >
              Назад
            </button>
          )}
          <button className="btn primary" disabled={action.busy || (step === 2 && !!siteID && !selectedSite?.catalog_id)}>
            {action.busy
              ? "Сохранение…"
              : step === 2
                ? "Создать клиента"
                : "Далее"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
function LoginEditor({
  client,
  onClose,
}: {
  client: Client;
  onClose: () => void;
}) {
  const [username, setUsername] = useState(client.username || "");
  const [password, setPassword] = useState("");
  const action = useSave(onClose, ["/clients", "/clients/" + client.id]);
  function submit(e: FormEvent) {
    e.preventDefault();
    void action.save(() =>
      api("/clients/" + client.id, {
        method: "PATCH",
        body: JSON.stringify({
          login_username: username.trim(),
          login_password: password,
        }),
      }),
    );
  }
  return (
    <Sheet
      title={client.user ? "Сбросить пароль" : "Выдать логин"}
      onClose={onClose}
    >
      <form
        noValidate
        onSubmitCapture={validateForm}
        className="inv-form"
        onSubmit={submit}
      >
        <label>
          Логин
          <input
            required
            readOnly={!!client.user}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <Password required value={password} onChange={setPassword} />
        <small>Минимум 6 символов</small>
        <ApiError err={action.error} />
        <button className="btn primary" disabled={action.busy}>
          {action.busy ? "Сохранение…" : "Сохранить доступ"}
        </button>
      </form>
    </Sheet>
  );
}
const workNotes = (work: Work[]) =>
  work.map((w) => ({
    id: "r" + w.id,
    title: w.title,
    meta: (states[w.status] || w.status) + " · " + dateText(w.updated_at),
    to: "/requests?id=" + w.id,
  }));
const alertNotes = (alerts: Alert[]) =>
  alerts.map((a) => ({
    id: "a" + a.id,
    title: a.text,
    meta:
      (a.is_read ? "Прочитано" : "Новое оповещение") +
      " · " +
      dateText(a.created_at),
    to: "/devices/" + a.device,
  }));
function ClientDetails({ id }: { id: string }) {
  const { me, access } = useSession();
  const [tab, setTab] = useState(access.sections.sites ? "Объекты" : "История");
  const [change, setChange] = useState<"edit" | "delete">();
  const [addingDevice, setAddingDevice] = useState(false);
  const [editLogin, setEditLogin] = useState(false);
  const client = useList<Client>("/clients/" + id);
  const sites = useList<Site[]>("/crm/sites", access.sections.sites);
  const devices = useLiveDevices(access.sections.devices);
  const alerts = useList<Alert[]>("/alerts?client=" + id, access.sections.alerts);
  const work = useList<Work[]>("/crm/requests", !!access.requests?.view);
  const ownSites = (sites.data || []).filter((s) => s.client_id === Number(id));
  const ownDevices = ((devices.data || []) as Device[]).filter(
    (d) => d.client === Number(id),
  );
  const ownWork = (work.data || []).filter((w) => w.client_id === Number(id));
  const c = client.data;
  if (!c) return <Wait query={client} />;
  const history = [
    {
      id: "new",
      title: "Клиент добавлен",
      meta: dateText(c.created_at),
      ts: c.created_at,
    },
    ...ownWork.map((w) => ({
      id: "w" + w.id,
      title: "Создана заявка «" + w.title + "»",
      meta: dateText(w.created_at),
      ts: w.created_at,
      to: "/requests?id=" + w.id,
    })),
    ...(alerts.data || []).map((a) => ({
      id: "a" + a.id,
      title: a.text,
      meta: dateText(a.created_at),
      ts: a.created_at,
      to: "/devices/" + a.device,
    })),
  ].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
  const sections = [
    ...(access.sections.sites ? ["Объекты"] : []),
    ...(access.sections.devices ? ["Оборудование"] : []),
    ...(access.sections.alerts ? ["Аварии"] : []),
    ...(access.requests?.view ? ["Заявки"] : []),
    "История",
  ];
  return (
    <div className="inv-page">
      <Subhead
        section="clients"
        title={c.name}
        meta={
          <>
            <span>Станций: {ownSites.length}</span>
            <span>
              В сети: {ownSites.filter((s) => s.status === "normal").length}
            </span>
            <span>
              С проблемами:{" "}
              {
                ownSites.filter((s) =>
                  ["warning", "offline", "problem"].includes(s.status),
                ).length
              }
            </span>
          </>
        }
        action={<div className="actions">
          <a className="btn" href={"/monitoring/?client=" + id} title="Сайт мониторинга глазами клиента">Мониторинг клиента</a>
          <Link className="btn" to={"/chats?client=" + id}>Чат с клиентом</Link>
          {access.data_grants?.clients?.edit && <button className="btn" onClick={() => setChange("edit")}>Изменить клиента</button>}
          {access.data_grants?.clients?.delete && <button className="btn danger" onClick={() => setChange("delete")}>Удалить клиента</button>}
          {access.requests?.create && <RequestLink client={c.id} />}
        </div>}
      />
      <div className="inv-columns">
        <aside className="inv-side card">
          <Person name={c.name} />
          <h2>Контакты</h2>
          <dl className="inv-dl">
            <dt>Телефон</dt>
            <dd>
              <ClientPhone value={c.phone} empty="Не указан" />
            </dd>
            <dt>Адрес</dt>
            <dd>{c.address || "Не указан"}</dd>
            <dt>Логин</dt>
            <dd>{c.username || "Не выдан"}</dd>
            <dt>Тариф</dt>
            <dd>
              {(access.data_grants?.clients?.edit ?? clientEditor(me.role)) ? (
                <TariffSelect client={c} onSaved={() => void client.refetch()} />
              ) : (
                TARIFFS[c.tariff ?? "residential"].label
              )}
            </dd>
          </dl>
          {(access.data_grants?.clients?.edit ?? clientEditor(me.role)) && (
            <button className="inv-mini" onClick={() => setEditLogin(true)}>
              {c.user ? "Сбросить пароль" : "Выдать логин"}
            </button>
          )}
          <h3>Модемы</h3>
          {(c.modems || []).length ? (
            (c.modems || []).map((m) => {
              const site = ownSites.find((s) => s.modem_ids?.includes(m.id));
              return (
                <div key={m.id} className="inv-modem">
                  <Radio size={16} />
                  <div>
                    {site ? (
                      <EntityLink
                        section="sites"
                        id={site.id}
                        label={m.name || m.serial}
                      />
                    ) : (
                      <strong>{m.name || m.serial}</strong>
                    )}
                    <small className="inv-mono">{m.serial}</small>
                    <Badge status={m.status} />
                  </div>
                </div>
              );
            })
          ) : (
            <small>Пока нет модемов</small>
          )}
        </aside>
        <section className="card inv-card">
          <Tabs tabs={sections} tab={tab} set={setTab} />
          {tab === "Объекты" && (
            <>
              <Wait query={sites} />
              {sites.data && <Table columns={siteColumns()} rows={ownSites} />}
            </>
          )}
          {tab === "Оборудование" && (
            <>
              {access.data_grants?.devices?.create && (
                <button className="btn primary" onClick={() => setAddingDevice(true)}>
                  <Plus size={16} /> Добавить оборудование
                </button>
              )}
              <Wait query={devices} />
              {devices.data && (
                <Table
                  columns={deviceColumns(ownSites).filter(
                    (col) => col.name !== "Клиент",
                  )}
                  rows={ownDevices}
                />
              )}
            </>
          )}
          {tab === "Аварии" && (
            <>
              <Wait query={alerts} />
              {!alerts.isLoading && !alerts.error && (
                <Notes items={alertNotes(alerts.data || [])} />
              )}
            </>
          )}
          {tab === "Заявки" && (
            <>
              <Wait query={work} />
              {!work.isLoading && !work.error && (
                <Notes items={workNotes(ownWork)} />
              )}
            </>
          )}
          {tab === "История" && <Notes items={history} />}
        </section>
      </div>
      {change && (
        <CatalogEditor section="clients" entry={c} remove={change === "delete"} close={() => setChange(undefined)}>
          {change === "edit" && access.sections.sites && (access.data_grants?.sites?.edit ?? clientEditor(me.role)) && (
            <ClientSiteEditor clientId={c.id} />
          )}
        </CatalogEditor>
      )}
      {addingDevice && <CatalogEditor section="devices" clientId={c.id} close={() => setAddingDevice(false)} />}
      {editLogin && (
        <LoginEditor client={c} onClose={() => setEditLogin(false)} />
      )}
    </div>
  );
}
function SiteDetails({ id }: { id: string }) {
  return id.startsWith("ems") ? <EmsSiteDetails id={id} /> : <CatalogSiteDetails id={id} />;
}
// Школа (EMS-шлюз): в каталоге объектов её нет (/crm/sites/ems1 → 404) — страницу строим по шлюзу из /crm/sites/live
function EmsSiteDetails({ id }: { id: string }) {
  const { live } = useSiteMetrics();
  const g = live.data?.ems?.find((x) => x.id === id);
  if (!live.data) return <Wait query={live} />;
  if (!g) return <div className="inv-page"><p className="muted">Объект не найден.</p></div>;
  const s = {
    id, name: g.name, status: g.online ? "normal" : "offline", timezone: "Asia/Bishkek", address: "",
    provider_code: "ems", archived: false, client_id: null, client_name: null, modem_ids: [],
  };
  return (
    <div className="inv-page">
      <div className="row between">
        <Link className="small-link" to="/">← Обзор</Link>
      </div>
      <StationDashboard site={s} live={emsToLive(g)} />
    </div>
  );
}
function CatalogSiteDetails({ id }: { id: string }) {
  const { me, access } = useSession();
  const site = useList<Site>("/crm/sites/" + encodeURIComponent(id));
  const local = id.startsWith("m");
  const catalog = useList<Site[]>("/crm/sites", local);
  const cache = useQueryClient();
  const cardOnly = !access.sections.devices || !access.sections.alerts || access.sections.telemetry === false;
  const current = useSiteMetrics(cardOnly && !!access.sections.telemetry);
  const { state } = useLocation();
  const [change, setChange] = useState<"edit" | "delete">();
  const [assign, setAssign] = useState(false);
  const cachedSite = catalog.data?.find((value) => value.id === id);
  const live = (current.live.data ?? cache.getQueryData<SitesLive>([sitesLivePath]))?.items.find((value) => value.id === id);
  const s = useMemo(() => {
    if (!site.data) return site.isPending ? cachedSite : undefined;
    if (local && cachedSite && cachedSite.status !== site.data.status)
      return { ...site.data, status: cachedSite.status };
    return site.data;
  }, [local, site.data, site.isPending, cachedSite]);
  if (!s) return <Wait query={site} />;
  const returnTo = typeof state?.returnTo === "string" && /^\/sites(?:\?|$)/.test(state.returnTo)
    ? state.returnTo
    : "/sites";
  return (
    <div className="inv-page">
      <div className="row between">
        <Link
          className="small-link"
          to={returnTo}
        >
          ← Объекты · {siteProvider(s)}
        </Link>
        <div className="actions">
        {s.external_id?.startsWith("manual:") && access.data_grants?.sites?.edit &&
          <button className="btn" onClick={() => setChange("edit")}>Изменить объект</button>}
        {s.external_id?.startsWith("manual:") && access.data_grants?.sites?.delete &&
          <button className="btn danger" onClick={() => setChange("delete")}>Удалить объект</button>}
        {canAssignSite(s) && access.sections.clients && (access.data_grants?.sites?.edit ?? clientEditor(me.role)) && (
          <button className="btn primary" onClick={() => setAssign(true)}>
            Привязать к клиенту
          </button>
        )}
        </div>
      </div>
      {!cardOnly && !s.external_id?.startsWith("manual:") ? (
        <StationDashboard site={s} live={live} />
      ) : (
        <section className="card">
          <h1>{s.name}</h1>
          {s.address && <p>{s.address}</p>}
          <Badge status={s.status} />
          {s.client_name && <p>{s.client_name}</p>}
          <WeatherButton site={s} />
          {access.sections.telemetry && live && <MiniFlow live={live} on={["normal", "online", "warning"].includes(s.status)} />}
        </section>
      )}
      {change && <CatalogEditor section="sites" entry={s} remove={change === "delete"} close={() => setChange(undefined)} />}
      {assign && <Assignment site={s} onClose={() => setAssign(false)} />}
    </div>
  );
}
const serviceFields = [
  ["installed_on", "Дата установки"],
  ["serviced_on", "Последнее ТО"],
  ["service_due_on", "Следующее ТО"],
  ["warranty_until", "Гарантия до"],
] as const;
function ServiceEditor({
  service,
  id,
  onClose,
}: {
  service: Service;
  id: number;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    model: service.model || "",
    nominal_watts: service.nominal_watts?.toString() || "",
    installed_on: isoDay(service.installed_on),
    serviced_on: isoDay(service.serviced_on),
    service_due_on: isoDay(service.service_due_on),
    warranty_until: isoDay(service.warranty_until),
    maintenance: !!service.maintenance,
  });
  const action = useSave(onClose, ["/crm/equipment", "/crm/equipment/" + id]);
  function submit(e: FormEvent) {
    e.preventDefault();
    void action.save(() =>
      api("/crm/equipment/" + id, {
        method: "PUT",
        body: JSON.stringify({
          ...form,
          nominal_watts: form.nominal_watts ? Number(form.nominal_watts) : null,
          ...Object.fromEntries(
            serviceFields.map(([k]) => [k, form[k] || null]),
          ),
        }),
      }),
    );
  }
  return (
    <Sheet title="Сервисная карточка" onClose={onClose}>
      <form
        noValidate
        onSubmitCapture={validateForm}
        className="inv-form"
        onSubmit={submit}
      >
        <label>
          Модель
          <input
            maxLength={120}
            value={form.model}
            onChange={(e) => setForm({ ...form, model: e.target.value })}
          />
        </label>
        <label>
          Номинальная мощность, Вт
          <input
            type="number"
            step="any"
            min="0.000001"
            max="1000000000"
            value={form.nominal_watts}
            onChange={(e) =>
              setForm({ ...form, nominal_watts: e.target.value })
            }
          />
        </label>
        {serviceFields.map(([k, title]) => (
          <label key={k}>
            {title}
            <input
              type="date"
              value={form[k]}
              min={k === "service_due_on" ? form.serviced_on : undefined}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            />
          </label>
        ))}
        <label className="inv-check">
          <input
            type="checkbox"
            checked={form.maintenance}
            onChange={(e) =>
              setForm({ ...form, maintenance: e.target.checked })
            }
          />
          На обслуживании
        </label>
        <ApiError err={action.error} />
        <button className="btn primary" disabled={action.busy}>
          {action.busy ? "Сохранение…" : "Сохранить"}
        </button>
      </form>
    </Sheet>
  );
}
function ServicePanel({
  service,
  zone,
  edit,
}: {
  service: Service;
  zone?: string;
  edit: () => void;
}) {
  const start = Date.parse(service.installed_on || "");
  const end = Date.parse(service.warranty_until || "");
  const remaining =
    end > start
      ? Math.round(
          Math.min(
            100,
            Math.max(0, ((end - Date.now()) / (end - start)) * 100),
          ),
        )
      : null;
  return (
    <div className="inv-pad">
      <div className="inv-title-action">
        <h2>Сервисная карточка</h2>
        {service.can_edit && (
          <button className="inv-mini" onClick={edit}>
            <Wrench size={15} />
            Изменить
          </button>
        )}
      </div>
      <dl className="inv-service">
        <div>
          <dt>Модель</dt>
          <dd>{service.model || "—"}</dd>
        </div>
        <div>
          <dt>Номинальная мощность</dt>
          <dd>
            {service.nominal_watts === null
              ? "—"
              : formatValue(service.nominal_watts) + " Вт"}
          </dd>
        </div>
        {serviceFields.map(([k, title]) => (
          <div key={k}>
            <dt>{title}</dt>
            <dd>{dateText(service[k], zone)}</dd>
            {k === "warranty_until" && remaining !== null && (
              <progress
                value={remaining}
                max={100}
                aria-label={"Остаток гарантии " + remaining + "%"}
              />
            )}
          </div>
        ))}
        <div>
          <dt>Состояние</dt>
          <dd>
            <Badge
              status={
                service.condition === "normal" ? "normal" : service.condition
              }
            />
          </dd>
        </div>
      </dl>
    </div>
  );
}
function DeviceHistory({ id, zone }: { id: number; zone?: string }) {
  const [period, setPeriod] = useState<Period>("day");
  const path = useMemo(() => {
    const from = new Date(
      Date.now() - { day: 1, week: 7, month: 30 }[period] * 86400000,
    );
    return (
      "/devices/" +
      id +
      "/history?from=" +
      encodeURIComponent(from.toISOString()) +
      "&limit=700"
    );
  }, [id, period]);
  const query = useList<{ points: HistorySample[] }>(path);
  return (
    <section className="card inv-pad">
      <h2>История показаний</h2>
      <TelemetryChart
        points={query.data?.points || []}
        period={period}
        onPeriodChange={setPeriod}
        multiMetric
        timezone={zone}
        loading={query.isLoading}
        error={query.error?.message}
      />
      {query.error && (
        <button className="inv-mini" onClick={() => query.refetch()}>
          Повторить
        </button>
      )}
    </section>
  );
}
const orders: Record<number, string> = {
  0: "В очереди",
  100: "Отправляется",
  300: "Применяется",
  400: "Остановлена",
  500: "Ошибка",
  666: "Исполнена",
};
function DeyeCommandsPanel({ device }: { device: Device }) {
  const path = "/modems/" + device.modem + "/deye";
  const [pattern, setPattern] = useState("");
  const [review, setReview] = useState(false);
  const [order, setOrder] = useState<number>();
  const command = useSave(() => setReview(false), []);
  const result = useList<{ status: number; error: string }>(
    path + "/orders/" + order,
    !!order,
  );
  const label = pattern === "LOAD_FIRST" ? "Потребление дома" : "Заряд батареи";
  return (
    <div className="inv-pad">
      <h2>Команды Deye Cloud</h2>
      <form
        noValidate
        onSubmitCapture={validateForm}
        className="inv-form"
        onSubmit={(e) => {
          e.preventDefault();
          setReview(true);
        }}
      >
        <label>
          Приоритет энергии
          <select
            required
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
          >
            <option value="">Выберите режим</option>
            <option value="LOAD_FIRST">Потребление дома</option>
            <option value="BATTERY_FIRST">Заряд батареи</option>
          </select>
        </label>
        <button className="btn" disabled={!pattern}>
          Изменить режим
        </button>
      </form>
      {review && (
        <Sheet
          title="Изменить режим инвертора?"
          onClose={() => setReview(false)}
        >
          <p>
            Инвертор {device.serial_number || device.device_id} получит команду
            установить приоритет «{label}».
          </p>
          <ApiError err={command.error} />
          <div className="inv-actions">
            <button className="btn" onClick={() => setReview(false)}>
              Отмена
            </button>
            <button
              className="btn primary"
              disabled={command.busy}
              onClick={() =>
                command.save(async () => {
                  const data = await api<{ orderId: number }>(
                    path + "/control/energy-pattern",
                    {
                      method: "POST",
                      body: JSON.stringify({ energyPattern: pattern }),
                    },
                  );
                  setOrder(data.orderId);
                })
              }
            >
              {command.busy ? "Отправка…" : "Отправить команду"}
            </button>
          </div>
        </Sheet>
      )}
      {order && (
        <div className="inv-order">
          <strong>Команда № {order}</strong>
          <Wait query={result} />
          {result.data && (
            <span>
              {orders[result.data.status] || "Неизвестный статус"}{" "}
              {result.data.error}
            </span>
          )}
          <button className="inv-mini" onClick={() => result.refetch()}>
            Проверить выполнение
          </button>
        </div>
      )}
    </div>
  );
}
function DeviceDetails({ id }: { id: string }) {
  const { me, access } = useSession();
  const [tab, setTab] = useState("Сервис");
  const [change, setChange] = useState<"edit" | "delete">();
  const [edit, setEdit] = useState(false);
  const original = useList<Device>("/devices/" + id);
  const live = useLiveDevices();
  const d =
    ((live.data || []) as Device[]).find((v) => String(v.id) === id) ??
    original.data;
  const sites = useList<Site[]>("/crm/sites", access.sections.sites);
  const service = useList<Service>("/crm/equipment/" + id);
  const alerts = useList<Alert[]>(
    "/alerts?client=" + d?.client,
    !!d && access.sections.alerts && tab === "Аварии",
  );
  const work = useList<Work[]>(
    "/crm/requests",
    !!access.requests?.view && tab === "Заявки",
  );
  const modems = useList<
    { id: number; connection: { protocol?: string } | null }[]
  >("/modems", me.role === "admin");
  if (!d) return <Wait query={original} />;
  const site = siteFor(d, sites.data || []);
  const isCloud =
    d.device_type === "inverter" &&
    modems.data?.some(
      (m) => m.id === d.modem && m.connection?.protocol === "deye_cloud",
    );
  const tabs = [
    "Сервис",
    ...(access.sections.alerts ? ["Аварии"] : []),
    ...(access.requests?.view ? ["Заявки"] : []),
    ...(isCloud && me.role === "admin" ? ["Команды"] : []),
  ];
  const readings = [
    { key: "power", title: "Мощность", unit: "Вт", icon: Zap },
    { key: "voltage", title: "Напряжение", unit: "В", icon: Activity },
    { key: "current", title: "Ток", unit: "А", icon: Gauge },
    { key: "temperature", title: "Температура", unit: "°C", icon: Thermometer },
  ];
  return (
    <div className="inv-page">
      <Subhead
        section="devices"
        title={deviceName(d)}
        back={access.sections.clients
          ? { to: "/clients/" + d.client, label: "Карточка клиента" }
          : access.sections.sites
            ? { to: "/sites", label: "Объекты" }
            : { to: "/", label: "Обзор" }}
        meta={
          <>
            <Badge status={d.status} />
            <span>{d.type_display}</span>
            {service.data?.model && <span>{service.data.model}</span>}
            <span className="inv-mono">{d.serial_number || d.device_id}</span>
            <span>
              Связь: <Age value={d.last_seen} zone={site?.timezone} />
            </span>
          </>
        }
        action={
          <div className="actions">
            {access.data_grants?.devices?.edit && <button className="btn" onClick={() => setChange("edit")}>Изменить оборудование</button>}
            {access.data_grants?.devices?.delete && <button className="btn danger" onClick={() => setChange("delete")}>Удалить оборудование</button>}
            {access.requests?.create && <RequestLink client={d.client} device={d.id} />}
          </div>
        }
      />
      <div className="inv-relations">
        <UserRound size={15} />
        <EntityLink
          section="clients"
          id={d.client}
          label={d.client_name || "Клиент"}
        />
        {site && (
          <>
            <MapPin size={15} />
            <EntityLink
              section="sites"
              id={site.id}
              label={site.name}
              preview={site.address}
            />
            <span className="inv-tag">{siteProvider(site)}</span>
          </>
        )}
      </div>
      <div className="inv-readings">
        {readings.map((m) => {
          const v = d.last_data?.[m.key];
          const Icon = m.icon;
          return (
            <div key={m.key} className="card inv-reading">
              <div>
                <Icon size={17} />
                {m.title}
              </div>
              <strong>
                <LiveValue value={v} />{" "}
                {typeof v === "number" && <small>{m.unit}</small>}
              </strong>
              {typeof v !== "number" ? (
                <small>Нет данных</small>
              ) : d.status === "offline" ? (
                <small>Последнее показание</small>
              ) : null}
            </div>
          );
        })}
        {d.device_type === "battery" && (
          <div className="card inv-reading">
            <div>
              <BatteryCharging size={17} />
              Заряд
            </div>
            <BatteryRing
              value={
                typeof d.last_data?.battery_percent === "number"
                  ? d.last_data.battery_percent
                  : null
              }
            />
          </div>
        )}
      </div>
      {access.sections.telemetry !== false && <DeviceHistory id={d.id} zone={site?.timezone} />}
      {change && <CatalogEditor section="devices" entry={d} remove={change === "delete"} close={() => setChange(undefined)} />}
      <section className="card inv-card">
        <Tabs tabs={tabs} tab={tab} set={setTab} />
        {tab === "Сервис" && (
          <>
            <Wait query={service} />
            {service.data && (
              <ServicePanel
                service={service.data}
                zone={site?.timezone}
                edit={() => setEdit(true)}
              />
            )}
          </>
        )}
        {tab === "Аварии" && (
          <>
            <Wait query={alerts} />
            {!alerts.error && !alerts.isLoading && (
              <Notes
                items={alertNotes(
                  (alerts.data || []).filter((a) => a.device === d.id),
                )}
              />
            )}
          </>
        )}
        {tab === "Заявки" && (
          <>
            <Wait query={work} />
            {!work.error && !work.isLoading && (
              <Notes
                items={workNotes(
                  (work.data || []).filter((w) => w.device_id === d.id),
                )}
              />
            )}
          </>
        )}
        {tab === "Команды" && isCloud && me.role === "admin" && (
          <DeyeCommandsPanel device={d} />
        )}
      </section>
      {edit && service.data?.can_edit && (
        <ServiceEditor
          service={service.data}
          id={d.id}
          onClose={() => setEdit(false)}
        />
      )}
    </div>
  );
}
export function InventoryPage({ section }: { section: Section }) {
  const { id } = useParams();
  if (section === "clients")
    return id ? <ClientDetails key={id} id={id} /> : <ClientList />;
  if (section === "sites")
    return id ? <SiteDetails key={id} id={id} /> : <SiteList />;
  return id ? <DeviceDetails key={id} id={id} /> : null;
}

// Тарифы на электроэнергию (как на сервере, types.TariffPrice): по ним в кабинете считается экономия.
const TARIFFS: Record<"residential" | "commercial", { label: string }> = {
  residential: { label: "Простой (свыше 700 кВт·ч/мес) — 2,90 сом/кВт·ч" },
  commercial: { label: "Коммерческий — 4,90 сом/кВт·ч" },
};

function TariffSelect({ client, onSaved }: { client: Client; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <select
      value={client.tariff ?? "residential"}
      disabled={busy}
      aria-label="Тариф клиента"
      onChange={async (e) => {
        setBusy(true);
        try {
          await api("/clients/" + client.id, { method: "PATCH", body: JSON.stringify({ tariff: e.target.value }) });
          toast("Тариф сохранён");
          onSaved();
        } catch (err) {
          toast(err instanceof Error ? err.message : "Не удалось сохранить тариф");
        } finally {
          setBusy(false);
        }
      }}
    >
      {Object.entries(TARIFFS).map(([k, t]) => (
        <option key={k} value={k}>{t.label}</option>
      ))}
    </select>
  );
}
