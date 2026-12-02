import { useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Activity,
  AlarmClock,
  ArrowUpRight,
  TriangleAlert,
  Sun,
  ClipboardList,
  CloudOff,
  CheckCheck,
  Check,
  Plus,
} from "lucide-react";
import {
  api,
  cache,
  relative,
  toast,
  useLiveDevices,
  useSession,
  useList,
  type Site,
  type AlertItem,
} from "./core";
import { CardHead, Empty, Failure, Loading, PageHead } from "./ui";
import { SiteTiles } from "./site-tiles";
import { VoiceAgent } from "./voice-agent";
import { Generation } from "./generation";
import { SiteMap } from "./visuals";

export interface Job {
  kind: "requests" | "tasks";
  id: number;
  title: string;
  due_at: string | null;
  status: string;
  assignee_id: number | null;
  priority: string;
}
function AlertFeed({ items }: { items: AlertItem[] }) {
  return items.length ? (
    <div className="feed">
      {items.map((a) => (
        <Link
          to={a.device ? "/devices/" + a.device : "/alerts/" + a.id}
          className={
            "feed-line " +
            (Date.now() - Date.parse(a.created_at) < 2200 ? "fresh" : "")
          }
          key={a.id}
        >
          <span
            className={"feed-icon " + (a.kind === "offline" ? "amber" : "red")}
          >
            {a.kind === "offline" ? (
              <CloudOff size={18} />
            ) : (
              <TriangleAlert size={18} />
            )}
          </span>
          <span>
            <strong>
              {a.kind === "offline" ? "Потеря связи" : "Ошибка оборудования"}
            </strong>
            <small>
              {a.client_name} · {a.device_code}
            </small>
          </span>
          <time title={new Date(a.created_at).toLocaleString("ru-RU")}>
            {relative(a.created_at)}
          </time>
        </Link>
      ))}
    </div>
  ) : (
    <Empty>Оповещений пока нет</Empty>
  );
}
const overviewDate = new Intl.DateTimeFormat("ru-RU", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export function Dashboard() {
  const { me, access } = useSession(),
    navigate = useNavigate();
  const sites = useList<Site[]>("/crm/sites", access.sections.sites),
    devices = useLiveDevices(access.sections.devices),
    alerts = useList<AlertItem[]>("/alerts", access.sections.alerts);
  const jobs = useList<Job[]>("/crm/tasks", access.tasks.view),
    requests = useList<Job[]>("/crm/requests", access.requests.view);
  const activeAlerts = useList<AlertItem[]>("/crm/active-alerts", access.sections.alerts, 30000);
  const activeSites = sites.data?.filter((s) => !s.archived);
  const stats = [
    ...(access.sections.sites ? [{
      name: "Станции в сети",
      value: activeSites?.filter((s) => ["normal", "online"].includes(s.status))
        .length,
      url: "/sites?status=online",
      icon: Sun,
      tone: "green",
    },
    {
      name: "Станции без связи",
      value: activeSites?.filter((s) => s.status === "offline").length,
      url: "/sites?status=offline",
      icon: CloudOff,
      tone: "gray",
    }] : []),
    ...(access.sections.alerts ? [{
      name: "Активные аварии",
      value: activeAlerts.data?.length,
      url: "/alerts?read=active",
      icon: TriangleAlert,
      tone: "red",
    }] : []),
    ...(access.requests.view
      ? [
          {
            name: "Открытые заявки",
            value: requests.data?.filter((r) => r.status !== "closed").length,
            url: "/requests?status=active",
            icon: ClipboardList,
            tone: "violet",
          },
        ]
      : []),
  ];
  const mine = [...(access.tasks.view ? jobs.data ?? [] : []), ...(access.requests.view ? requests.data ?? [] : [])]
    .filter((j) => j.assignee_id === me.id && j.status !== "closed")
    .sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"))
    .slice(0, 5);
  const offline = (devices.data ?? [])
    .filter((d) => d.status === "offline")
    .sort((a, b) => (a.last_seen ?? "").localeCompare(b.last_seen ?? ""))
    .slice(0, 5);
  return (
    <>
      <PageHead
        title="Обзор станций"
        subtitle={overviewDate.format(new Date())}
        action={
          access.requests.create && (
            <Link className="btn primary" to="/requests?new=1">
              <Plus size={17} />
              Создать заявку
            </Link>
          )
        }
      />
      <div className="stats">
        {stats.map((s) => (
          <Link to={s.url} className={"stat " + s.tone} key={s.name}>
            <span className="stat-icons">
              <span className="stat-icon"><s.icon size={19} aria-hidden="true" /></span>
              <ArrowUpRight className="stat-arrow" size={16} aria-hidden="true" />
            </span>
            <span className="stat-number">{s.value ?? "—"}</span>
            <span>{s.name}</span>
          </Link>
        ))}
      </div>
      {[
        sites,
        devices,
        alerts,
        activeAlerts,
        ...(access.tasks.view ? [jobs] : []),
        ...(access.requests.view ? [requests] : []),
      ].some((q) => q.isError) && (
        <Failure retry={() => void cache.invalidateQueries()} />
      )}
      {access.sections.sites && access.sections.telemetry && <SiteTiles sites={activeSites ?? []} loading={sites.isPending} />}
      {!me.role.startsWith("crm_") && <VoiceAgent />}
      <div className="dashgrid">
        {access.sections.telemetry && <Generation />}
        {access.sections.alerts && <section className="card">
          <CardHead title="Последние аварии" href="/alerts" />
          {alerts.isPending ? (
            <Loading />
          ) : (
            <AlertFeed items={(alerts.data ?? []).slice(0, 4)} />
          )}
        </section>}
        {access.sections.sites && <section className="card">
          <CardHead title="Карта объектов" href="/sites?view=map" />
          <SiteMap
            sites={activeSites ?? []}
            compact
            onOpen={(id) => navigate("/sites/" + id)}
          />
        </section>}
        {access.sections.devices && <section className="card">
          <CardHead
            title="Устройства без связи"
            href="/devices?status=offline"
          />
          {devices.isPending ? (
            <Loading />
          ) : offline.length ? (
            offline.map((d) => (
              <Link className="listing" key={d.id} to={"/devices/" + d.id}>
                <CloudOff size={17} />
                <span>
                  {d.name || d.device_id}
                  <small>{d.client_name}</small>
                </span>
                <time title={d.last_seen ?? ""}>{relative(d.last_seen)}</time>
              </Link>
            ))
          ) : (
            <Empty>Устройств без связи нет</Empty>
          )}
        </section>}
        {(access.tasks.view || access.requests.view) && (
          <section className="card">
            <CardHead title="Мои заявки и задачи" href="/work?mine=1" />
            {(access.tasks.view && jobs.isPending || access.requests.view && requests.isPending) ? (
              <Loading />
            ) : mine.length ? (
              mine.map((j) => (
                <Link key={j.id} className="listing" to={"/work?kind=" + j.kind + "&id=" + j.id}>
                  <AlarmClock size={18} />
                  <span>{j.title}</span>
                  <time
                    className={
                      j.due_at && Date.parse(j.due_at) < Date.now()
                        ? "danger"
                        : ""
                    }
                  >
                    {j.due_at
                      ? new Date(j.due_at).toLocaleDateString("ru-RU")
                      : "Без срока"}
                  </time>
                </Link>
              ))
            ) : (
              <Empty>У вас нет открытых заявок и задач</Empty>
            )}
          </section>
        )}
      </div>
    </>
  );
}
export function Alerts() {
  const { access, me } = useSession(),
    [params, set] = useSearchParams(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const active = params.get("read") === "active";
  const q = useList<AlertItem[]>(
      active ? "/crm/active-alerts" : "/alerts",
      true,
      active ? 30000 : undefined,
    ),
    d = useLiveDevices(access.sections.devices),
    s = useList<Site[]>("/crm/sites", access.sections.sites);
  const mayRead = access.data_grants?.alerts?.edit ?? ["admin", "it_head", "dispatcher"].includes(me.role);
  const prov = new Map(
    (s.data ?? []).flatMap((site) =>
      (site.modem_ids ?? []).map((id) => [id, site.provider_code] as const),
    ),
  );
  const source = new Map(
    (d.data ?? []).map((dev) => [dev.id, dev.modem ? prov.get(dev.modem) : ""]),
  );
  const items = (q.data ?? []).filter(
    (a) =>
      (!params.get("kind") || a.kind === params.get("kind")) &&
      (!params.get("source") ||
        source.get(a.device) === params.get("source")) &&
      (active ||
        !params.get("read") ||
        a.is_read === (params.get("read") === "read")),
  );
  function filter(key: string, val: string) {
    const next = new URLSearchParams(params);
    if (val) next.set(key, val);
    else next.delete(key);
    set(next, { replace: true });
  }
  async function mark(id?: number) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(id ? "/alerts/" + id + "/read" : "/alerts/read_all", {
        method: "POST",
      });
      await Promise.all([
        q.refetch(),
        cache.invalidateQueries({ queryKey: ["/alerts"] }),
      ]);
      toast("Оповещения отмечены прочитанными");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHead
        title="Аварии"
        subtitle={
          active
            ? "События, для которых проблема сохраняется"
            : "Журнал последних 200 оповещений оборудования"
        }
        action={
          mayRead && (
            <button className="btn" disabled={busy} onClick={() => mark()}>
              <CheckCheck size={17} />
              Прочитать все
            </button>
          )
        }
      />
      <section className="card">
        <div className="toolbar">
          {[
            [
              "kind",
              "Уровень",
              [
                ["error", "Критические · ошибка"],
                ["offline", "Предупреждения · без связи"],
              ],
            ],
            [
              "read",
              "Статус",
              [
                ["active", "Активные"],
                ["unread", "Непрочитанные"],
                ["read", "Прочитанные"],
              ],
            ],
            [
              "source",
              "Источник",
              [
                ["deye", "Deye Cloud"],
                ["local", "Локальный модем"],
                ["eybond", "Eybond"],
              ],
            ],
          ].map((entry) => {
            const [k, label, options] = entry as [string, string, string[][]];
            return (
              <select
                key={k}
                aria-label={label}
                value={params.get(k) ?? ""}
                onChange={(e) => filter(k, e.target.value)}
              >
                <option value="">{label} · все</option>
                {options.map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
            );
          })}
        </div>
        {error && <Failure message={error} />}
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <Failure retry={q.refetch} />
        ) : !items.length ? (
          <Empty>По этим условиям оповещений нет</Empty>
        ) : (
          items.map((a) => (
            <article className="alert-row" key={a.id}>
              <span
                className={
                  "feed-icon " + (a.kind === "offline" ? "amber" : "red")
                }
              >
                <Activity size={18} />
              </span>
              <div>
                <b>{a.text}</b>
                <small>
                  {a.client_id && <><Link to={"/clients/" + a.client_id}>{a.client_name}</Link> ·{" "}</>}
                  {new Date(a.created_at).toLocaleString("ru-RU")} ·{" "}
                  {a.is_read ? "Прочитано" : "Новое"}
                </small>
                <div className="actions">
                  {a.device ? <Link to={"/devices/" + a.device}>Открыть устройство</Link> : null}
                  {access.requests.create && (
                    <Link
                      to={
                        "/requests?new=1&device=" +
                        a.device +
                        "&client=" +
                        a.client_id
                      }
                    >
                      Создать заявку
                    </Link>
                  )}
                  {mayRead && !a.is_read && (
                    <button disabled={busy} onClick={() => mark(a.id)}>
                      <Check size={14} />
                      Прочитано
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))
        )}
      </section>
    </>
  );
}

const incidentActions = {
  open: { label: "Открыта", next: "accepted", action: "Принял в работу" },
  accepted: { label: "Принята в работу", next: "onsite", action: "На объекте" },
  onsite: { label: "На объекте", next: "resolved", action: "Устранено" },
  resolved: { label: "Устранена", next: "", action: "" },
};

export function AlertDetail() {
  const { id } = useParams();
  const { me } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = "/alerts/" + id;
  const alert = useList<
    AlertItem & {
      client_name: string;
      response_status: keyof typeof incidentActions;
      response_user_id: number | null;
    }
  >(path, true, 15000);
  if (alert.isPending) return <Loading />;
  if (alert.isError) return <Failure retry={alert.refetch} />;
  const item = alert.data;
  const step = incidentActions[item.response_status];
  const mayRespond =
    ["admin", "it_head"].includes(me.role) ||
    (me.role === "technician" &&
      (item.response_status === "open" || item.response_user_id === me.id));
  async function advance() {
    if (busy || !step?.next) return;
    setBusy(true);
    setError("");
    try {
      await api(path + "/response", {
        method: "POST",
        body: JSON.stringify({ status: step.next }),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось обновить статус.");
    } finally {
      await alert.refetch();
      setBusy(false);
    }
  }
  return (
    <>
      <PageHead title="Авария" subtitle={item.client_name} />
      <section className="card chartcard">
        <CardHead title={step?.label || "Авария"} />
        <p>{item.text}</p>
        {error && <p role="alert">{error}</p>}
        {mayRespond && step?.next && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => void advance()}
          >
            {busy ? "Обновление…" : step.action}
          </button>
        )}
      </section>
      <Link className="btn" to="/alerts">
        Журнал аварий
      </Link>
    </>
  );
}
