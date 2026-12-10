import { createRoot } from "react-dom/client";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  LogOut,
  MessageCircle,
  Moon,
  RefreshCw,
  SunMedium,
  Wrench,
  Zap,
} from "lucide-react";
import "@fontsource-variable/inter";
import { ago, api, ApiError, cache, dateInZone, kwh, login, logout, num, useApi, useAuth, useStream, type EnergyReport, type Me } from "./api";
import { cloudPath, isCloud, sitePath, sitesPath, useDayPower, useEnergy, useNow, useTotals, type SiteInfo, type Viewer } from "./data";
import { EnergyChart, hasEnergyBars, PowerChart } from "./charts";
import { FlowDiagram } from "./flow";
import { ChatPanel, useChat } from "./chat";
import "./monitoring.css";

// ─── Тема ───────────────────────────────────────────────────────────────────

type Theme = "light" | "dark";
function useTheme() {
  const [theme, setTheme] = useState<Theme>(
    () =>
      (localStorage.getItem("ata-monitoring-theme") as Theme | null) ??
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
  );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("ata-monitoring-theme", theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0b1322" : "#fbf8f3");
  }, [theme]);
  return [theme, setTheme] as const;
}

function Brand({ theme }: { theme: Theme }) {
  return <img className="brand" src={theme === "dark" ? "/brand/logo-white.png" : "/brand/logo.png"} alt="Ата Энерго" />;
}

// ─── Вход ───────────────────────────────────────────────────────────────────

function LoginScreen({ theme }: { theme: Theme }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await login(String(f.get("username")).trim(), String(f.get("password")));
    } catch (err) {
      setError(err instanceof ApiError && err.status < 500 ? "Неверный логин или пароль" : "Сервер недоступен, попробуйте позже");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <Brand theme={theme} />
        <h1>Мониторинг станции</h1>
        <p className="muted">Выработка вашей солнечной станции в реальном времени</p>
        <label>
          Логин
          <input name="username" autoComplete="username" required autoFocus />
        </label>
        <label>
          Пароль
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? "Входим…" : "Войти"}
        </button>
        <p className="muted small">Логин и пароль выдаёт менеджер Ата Энерго при подключении станции.</p>
      </form>
    </main>
  );
}

// ─── Сводка ─────────────────────────────────────────────────────────────────

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="kpi">
      <span className="kpi-label">
        {tone && <i style={{ background: tone }} />}
        {label}
      </span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function selfSufficiency(consumption: number | null, purchased: number | null) {
  if (consumption === null || consumption <= 0.05 || purchased === null) return null;
  return Math.max(0, Math.min(100, Math.round((1 - purchased / consumption) * 100)));
}

const STALE_MINUTES = 30;

function Summary({ v, site }: { v: Viewer; site: SiteInfo }) {
  const now = useNow(v, site);
  const { totals } = useTotals(v, site, now.data);
  const updated = now.data?.updated ?? null;
  const fresh = !!updated && Date.now() - updated.getTime() < STALE_MINUTES * 60000;
  const online = fresh || (!updated && (site.status === "normal" || site.status === "warning") && !!now.data);
  const today = totals.today;
  const self = selfSufficiency(today.consumption, today.purchased);
  const capacity = now.data?.capacity ?? site.installed_capacity_kwp;
  return (
    <>
      <section className="card hero">
        <div className="hero-head">
          <div>
            <h2>Сейчас</h2>
            <p className={"status " + (now.isPending ? "wait" : online ? "ok" : "off")}>
              <i />
              {now.isPending
                ? "Получаем данные станции…"
                : now.error
                  ? "Облако производителя не ответило"
                  : online
                    ? "Станция на связи" + (updated ? " · обновлено " + ago(updated) : "")
                    : updated
                      ? "Нет свежих данных · последние " + ago(updated)
                      : "Ожидаем данные станции"}
            </p>
          </div>
          {capacity ? <span className="chip">Мощность станции {num(capacity)} кВт</span> : null}
        </div>
        {now.isPending ? (
          <div className="skeleton flow-skeleton" />
        ) : (
          <FlowDiagram flow={now.data?.flow ?? null} online={online} />
        )}
        {now.error && (
          <p className="note">
            <CircleAlert size={16} /> {now.error.message}{" "}
            <button className="link" onClick={now.refetch}>
              Повторить
            </button>
          </p>
        )}
        {!now.error && !now.isPending && !online && updated && (
          <p className="note">
            <CircleAlert size={16} /> Показаны последние полученные значения. Если станция не выходит на связь больше часа,
            проверьте интернет на объекте или напишите нам.
          </p>
        )}
      </section>
      <section className="card">
        <h2>Сегодня</h2>
        <div className="kpis">
          <Kpi label="Выработано" value={kwh(today.production)} tone="var(--c-pv)" />
          <Kpi label="Потреблено" value={kwh(today.consumption)} tone="var(--c-load)" />
          <Kpi
            label="Из сети"
            value={kwh(today.purchased)}
            hint={typeof today.feed_in === "number" && today.feed_in > 0.05 ? "отдано в сеть " + kwh(today.feed_in) : undefined}
            tone="var(--c-grid)"
          />
          <Kpi label="Самообеспечение" value={self === null ? "—" : self + "%"} hint="доля потребления без покупки из сети" />
        </div>
        <div className="kpis secondary">
          <Kpi label="За месяц" value={kwh(totals.month.production)} hint="выработано" />
          <Kpi label="За год" value={kwh(totals.year.production)} hint="выработано" />
          <Kpi label="За всё время" value={kwh(totals.total.production)} hint="выработано" />
        </div>
      </section>
    </>
  );
}

// ─── Графики ────────────────────────────────────────────────────────────────

function shiftDate(date: string, days: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function exportHistory(name: string, header: string[], rows: (number | string | null)[][]) {
  const csv = [header, ...rows].map((row) => row.join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PowerSection({ v, site }: { v: Viewer; site: SiteInfo }) {
  const today = dateInZone(new Date(), site.timezone);
  const [date, setDate] = useState(today);
  const q = useDayPower(v, site, date);
  const label =
    date === today
      ? "Сегодня"
      : date === shiftDate(today, -1)
        ? "Вчера"
        : new Date(date + "T12:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  const e = q.data?.energy;
  const points = q.data?.points ?? [];
  function download() {
    exportHistory("power-" + date, ["Время UTC", "Солнце (кВт)", "Потребление (кВт)", "Сеть (кВт)", "Батарея (кВт)", "Заряд (%)"],
      points.map((p) => [new Date(p.t).toISOString(), p.pv, p.load, p.grid, p.battery, p.soc]));
  }
  return (
    <section className="card history-card">
      <div className="card-head">
        <h2>Профиль мощности</h2>
        <div className="history-controls">
          <button type="button" className="btn history-export" aria-label="Скачать профиль мощности в CSV" disabled={!points.length} onClick={download}>
            <Download size={15} /> CSV
          </button>
          <div className="pager">
            <button className="icon-btn" onClick={() => setDate(shiftDate(date, -1))} aria-label="Предыдущий день">
              <ChevronLeft size={18} />
            </button>
            <label className="pager-label">
              {label}
              <input type="date" value={date} max={today} onChange={(ev) => ev.target.value && setDate(ev.target.value)} aria-label="Выбрать дату" />
            </label>
            <button className="icon-btn" disabled={date >= today} onClick={() => setDate(shiftDate(date, 1))} aria-label="Следующий день">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>
      {q.isPending ? (
        <div className="skeleton" style={{ height: 300 }} />
      ) : q.isError ? (
        <Failure retry={() => void q.refetch()} error={q.error} />
      ) : (
        <>
          {e && (e.production !== null || e.consumption !== null) && (
            <div className="mini-kpis">
              <span>
                <i style={{ background: "var(--c-pv)" }} />
                Выработано <b>{kwh(e.production)}</b>
              </span>
              <span>
                <i style={{ background: "var(--c-load)" }} />
                Потреблено <b>{kwh(e.consumption)}</b>
              </span>
              {typeof e.purchased === "number" && (
                <span>
                  <i style={{ background: "var(--c-grid)" }} />
                  Из сети <b>{kwh(e.purchased)}</b>
                </span>
              )}
              {typeof e.feed_in === "number" && e.feed_in > 0.05 && (
                <span>
                  В сеть <b>{kwh(e.feed_in)}</b>
                </span>
              )}
            </div>
          )}
          {q.data.points.length ? (
            <PowerChart data={q.data} zone={site.timezone} />
          ) : (
            <div className="empty">
              <Zap size={28} />
              <p>{site.provider_code === "isolar" ? "Облако i.Solar не отдаёт график мощности." : "За этот день графика нет."}</p>
              <small>
                {site.provider_code === "isolar"
                  ? "Выработка за день показана выше."
                  : date === today
                    ? "Точки появятся, как только станция передаст данные."
                    : "Станция в этот день не передавала данные."}
              </small>
            </div>
          )}
        </>
      )}
    </section>
  );
}

type Mode = EnergyReport["mode"];
function EnergySection({ v, site }: { v: Viewer; site: SiteInfo }) {
  const today = dateInZone(new Date(), site.timezone);
  const [mode, setMode] = useState<Mode>("month");
  const [period, setPeriod] = useState({ month: today.slice(0, 7), year: today.slice(0, 4) });
  const date = mode === "month" ? period.month : mode === "year" ? period.year : "";
  const q = useEnergy(v, site, mode, date);
  if (!isCloud(site)) return null; // у локальных модемов нет истории энергии
  function step(dir: number) {
    if (mode === "month") {
      const d = new Date(period.month + "-15T12:00:00Z");
      d.setUTCMonth(d.getUTCMonth() + dir);
      setPeriod({ ...period, month: d.toISOString().slice(0, 7) });
    } else setPeriod({ ...period, year: String(Number(period.year) + dir) });
  }
  const atEnd = mode === "month" ? period.month >= today.slice(0, 7) : period.year >= today.slice(0, 4);
  const title =
    mode === "month"
      ? new Date(period.month + "-15T12:00:00").toLocaleDateString("ru-RU", { month: "long", year: "numeric" })
      : mode === "year"
        ? period.year
        : "Все годы";
  const t = q.data?.total;
  const archive = ["wattseek", "isolar"].includes(site.provider_code);
  function download() {
    const bars = q.data?.bars ?? [];
    exportHistory("energy-" + (date || mode), ["Период", "Выработка (кВт·ч)", "Потребление (кВт·ч)", "Из сети (кВт·ч)",
      "В сеть (кВт·ч)", "Заряд батареи (кВт·ч)", "Разряд батареи (кВт·ч)"],
      bars.map((b) => [b.label, b.production, b.consumption, b.purchased, b.feed_in, b.charge, b.discharge]));
  }
  return (
    <section className="card history-card">
      <div className="card-head">
        <h2>История генерации и потребления</h2>
        <div className="history-controls">
          <button type="button" className="btn history-export" aria-label="Скачать историю энергии в CSV" disabled={!q.data || !hasEnergyBars(q.data)} onClick={download}>
            <Download size={15} /> CSV
          </button>
          <div className="segmented" role="tablist" aria-label="Период">
            {(
              [
                ["month", "Месяц"],
                ["year", "Год"],
                ["total", "Всё время"],
              ] as [Mode, string][]
            ).map(([m, l]) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}>
                {l}
              </button>
            ))}
          </div>
        </div>
      </div>
      {mode !== "total" && (
        <div className="pager inline">
          <button className="icon-btn" onClick={() => step(-1)} aria-label="Предыдущий период">
            <ChevronLeft size={18} />
          </button>
          <span className="pager-label">{title}</span>
          <button className="icon-btn" disabled={atEnd} onClick={() => step(1)} aria-label="Следующий период">
            <ChevronRight size={18} />
          </button>
        </div>
      )}
      {q.isPending ? (
        <div className="skeleton" style={{ height: 290 }} />
      ) : q.isError ? (
        <Failure retry={() => void q.refetch()} error={q.error} />
      ) : (
        <>
          <div className="mini-kpis">
            <span>
              <i style={{ background: "var(--c-pv)" }} />
              Выработано <b>{kwh(t?.production)}</b>
            </span>
            {typeof t?.consumption === "number" && (
              <span>
                <i style={{ background: "var(--c-load)" }} />
                Потреблено <b>{kwh(t.consumption)}</b>
              </span>
            )}
            {typeof t?.purchased === "number" && (
              <span>
                <i style={{ background: "var(--c-grid)" }} />
                Из сети <b>{kwh(t.purchased)}</b>
              </span>
            )}
            {typeof t?.feed_in === "number" && t.feed_in > 0.05 && (
              <span>
                В сеть <b>{kwh(t.feed_in)}</b>
              </span>
            )}
          </div>
          {hasEnergyBars(q.data) ? (
            <EnergyChart report={q.data} />
          ) : (
            <div className="empty">
              <Zap size={28} />
              <p>За этот период данных пока нет.</p>
              {archive && <small>История по дням собирается автоматически и дополняется в течение суток.</small>}
            </div>
          )}
          <details className="table-view">
            <summary>Таблица</summary>
            <table>
              <thead>
                <tr>
                  <th>Период</th>
                  <th>Выработано</th>
                  <th>Потреблено</th>
                  <th>Из сети</th>
                  <th>В сеть</th>
                  <th>Заряд батареи</th>
                  <th>Разряд батареи</th>
                </tr>
              </thead>
              <tbody>
                {q.data.bars.map((b) => (
                  <tr key={b.label}>
                    <td>{b.label}</td>
                    <td>{num(b.production)}</td>
                    <td>{num(b.consumption)}</td>
                    <td>{num(b.purchased)}</td>
                    <td>{num(b.feed_in)}</td>
                    <td>{num(b.charge)}</td>
                    <td>{num(b.discharge)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

type AlertItem = { alertName?: string; alertStartTime?: number; name?: string; time?: string | number };
function Events({ v, site }: { v: Viewer; site: SiteInfo }) {
  const enabled = site.id.startsWith("s") && ["deye", "valueclouds"].includes(site.provider_code);
  const q = useApi<{ stationAlertItems?: AlertItem[] }>(enabled ? cloudPath(v, site, "alerts") : null);
  const items = (q.data?.stationAlertItems ?? []).slice(0, 8);
  if (!items.length) return null;
  return (
    <section className="card">
      <h2>События оборудования</h2>
      <ul className="events">
        {items.map((e, i) => {
          const t = e.alertStartTime ?? e.time;
          const date = typeof t === "number" ? new Date(t > 1e12 ? t : t * 1000) : t ? new Date(t) : null;
          return (
            <li key={i} className="error">
              <CircleAlert size={16} />
              <div>
                <span>{e.alertName ?? e.name ?? "Событие"}</span>
                {date && Number.isFinite(date.getTime()) && (
                  <small>
                    {date.toLocaleString("ru-RU", { timeZone: site.timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </small>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Appeal = { id: number; title: string; status: string; created_at: string };
const APPEAL_STATUS: Record<string, string> = { open: "Принята", progress: "В работе", closed: "Выполнена" };

function Help({ openChat, canWrite }: { openChat: () => void; canWrite: boolean }) {
  const requests = useApi<Appeal[]>(canWrite ? "/my/requests" : null);
  const [form, setForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await api("/my/requests", { method: "POST", body: JSON.stringify({ title: f.get("title"), description: f.get("description") }) });
      setForm(false);
      setSent(true);
      void requests.refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отправить");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card help">
      <h2>Нужна помощь?</h2>
      <p className="muted">
        Если показания кажутся странными или оборудование ведёт себя необычно, напишите нам. Инженеры видят данные вашей станции
        и ответят в чате.
      </p>
      {canWrite ? (
        <div className="help-actions">
          <button className="btn primary" onClick={openChat}>
            <MessageCircle size={18} /> Написать в чат
          </button>
          <button className="btn" onClick={() => setForm((x) => !x)} aria-expanded={form}>
            <Wrench size={18} /> Вызвать специалиста
          </button>
        </div>
      ) : (
        <p className="muted small">Режим просмотра: чат и заявки доступны только клиенту.</p>
      )}
      {sent && <p className="success">Заявка принята. Мы свяжемся с вами для согласования времени.</p>}
      {form && (
        <form className="request-form" onSubmit={submit}>
          <label>
            Что случилось?
            <input name="title" required maxLength={160} placeholder="Например: инвертор показывает ошибку" />
          </label>
          <label>
            Подробности
            <textarea name="description" rows={4} required maxLength={5000} placeholder="Когда началось, что видно на экране инвертора" />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button className="btn primary" disabled={busy}>
            {busy ? "Отправляем…" : "Отправить заявку"}
          </button>
        </form>
      )}
      {!!requests.data?.length && (
        <>
          <h3 className="subhead">Мои заявки</h3>
          <ul className="appeals">
            {requests.data.slice(0, 5).map((r) => (
              <li key={r.id}>
                <span>{r.title}</span>
                <small>{new Date(r.created_at).toLocaleDateString("ru-RU")}</small>
                <em className={r.status}>{APPEAL_STATUS[r.status] ?? r.status}</em>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Failure({ retry, error }: { retry: () => void; error: Error }) {
  return (
    <div className="empty">
      <CircleAlert size={26} />
      <p>{error.message || "Не удалось загрузить данные"}</p>
      <button className="btn" onClick={retry}>
        <RefreshCw size={16} /> Повторить
      </button>
    </div>
  );
}

function SiteView({ v, id, openChat, canWrite }: { v: Viewer; id: string; openChat: () => void; canWrite: boolean }) {
  const q = useApi<SiteInfo>(sitePath(v, id));
  if (q.isPending)
    return (
      <section className="card">
        <div className="skeleton" style={{ height: 380 }} />
      </section>
    );
  if (q.isError)
    return (
      <section className="card">
        <Failure retry={() => void q.refetch()} error={q.error} />
      </section>
    );
  const site = { ...q.data, modem_ids: q.data.modem_ids ?? [] };
  return (
    <>
      <Summary v={v} site={site} />
      <div className="history-grid" key={site.id}>
        <PowerSection v={v} site={site} />
        <EnergySection v={v} site={site} />
      </div>
      <Events v={v} site={site} />
      <Help openChat={openChat} canWrite={canWrite} />
    </>
  );
}

// ─── Приложение ─────────────────────────────────────────────────────────────

function App() {
  const [theme, setTheme] = useTheme();
  const token = useAuth((s) => !!s.access);
  const me = useApi<Me>(token ? "/me" : null);
  if (!token) return <LoginScreen theme={theme} />;
  if (me.isPending)
    return (
      <main className="center">
        <div className="spinner" aria-label="Загрузка" />
      </main>
    );
  if (me.isError)
    return (
      <main className="center">
        <section className="card narrow">
          <Failure retry={() => void me.refetch()} error={me.error} />
          <button className="btn" onClick={logout}>
            Выйти
          </button>
        </section>
      </main>
    );
  return <Monitoring me={me.data} theme={theme} setTheme={setTheme} />;
}

type SiteRow = { id: string; name: string; address: string; client_id?: number | null; client_name?: string | null };

function Monitoring({ me, theme, setTheme }: { me: Me; theme: Theme; setTheme: (t: Theme) => void }) {
  const qc = useQueryClient();
  const params = new URLSearchParams(location.search);
  const isClient = me.role === "user";
  const preview = !isClient ? Number(params.get("client")) || null : null;
  const v: Viewer = useMemo(() => ({ preview }), [preview]);
  const list = useApi<SiteRow[]>(isClient || preview ? sitesPath(v) : null);
  const sites = useMemo(
    () => (preview ? list.data?.filter((s) => s.client_id === preview) : list.data),
    [list.data, preview],
  );
  const [siteId, setSiteId] = useState<string | null>(() => params.get("site") ?? localStorage.getItem("ata-monitoring-site"));
  const site = sites?.find((s) => s.id === siteId) ?? sites?.[0];
  useEffect(() => {
    if (site) {
      if (isClient) localStorage.setItem("ata-monitoring-site", site.id);
      document.title = site.name + " · Ата Энерго";
    }
  }, [site, isClient]);

  const [chatOpen, setChatOpen] = useState(false);
  const chat = useChat("/my/chat", isClient);
  const unread = useApi<{ count: number }>(isClient ? "/my/chat/unread" : null);
  const markRead = useCallback(() => {
    void api("/my/chat/read", { method: "POST" }).then(() => qc.setQueryData(["/my/chat/unread"], { count: 0 }));
  }, [qc]);
  useEffect(() => {
    if (chatOpen && (unread.data?.count ?? 0) > 0) markRead();
  }, [chatOpen, unread.data?.count, markRead]);

  const live = useStream((e) => {
    if (e.type === "chat" && "message" in e) {
      chat.add(e.message);
      if (!e.message.from_client) {
        if (chatOpen) markRead();
        else qc.setQueryData<{ count: number }>(["/my/chat/unread"], (o) => ({ count: (o?.count ?? 0) + 1 }));
      }
    }
    if (e.type === "chat_read") void chat.reload();
  }, isClient);

  return (
    <div className="app">
      <header className="top">
        <Brand theme={theme} />
        {sites && sites.length > 1 ? (
          <select className="site-select" value={site?.id} onChange={(e) => setSiteId(e.target.value)} aria-label="Станция">
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="site-name">{site?.name}</span>
        )}
        <div className="top-actions">
          <button
            className="icon-btn"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={theme === "dark" ? "Светлая тема" : "Тёмная тема"}
          >
            {theme === "dark" ? <SunMedium size={20} /> : <Moon size={20} />}
          </button>
          {isClient && (
            <button className="icon-btn" onClick={logout} aria-label="Выйти">
              <LogOut size={20} />
            </button>
          )}
        </div>
      </header>
      {!isClient && (
        <div className="preview-bar">
          Просмотр глазами клиента{site?.client_name ? " · " + site.client_name : ""}. <a href="/">Вернуться в CRM</a>
        </div>
      )}
      {isClient && !live && <div className="offline-bar">Нет соединения с сервером. Переподключаемся…</div>}
      <main className="page">
        {isClient && (
          <div className="greeting">
            <h1>Здравствуйте{me.first_name ? ", " + me.first_name : ""}!</h1>
            {site && <p className="muted">{site.address || site.name}</p>}
          </div>
        )}
        {!isClient && !preview ? (
          <section className="card narrow">
            <h2>Это сайт мониторинга для клиентов</h2>
            <p className="muted">Откройте его из карточки клиента в CRM, чтобы увидеть данные глазами клиента.</p>
            <a className="btn" href="/">
              Перейти в CRM
            </a>
          </section>
        ) : list.isPending ? (
          <section className="card">
            <div className="skeleton" style={{ height: 380 }} />
          </section>
        ) : list.isError ? (
          <section className="card">
            <Failure retry={() => void list.refetch()} error={list.error} />
          </section>
        ) : !site ? (
          <section className="card narrow">
            <h2>Станция ещё не подключена</h2>
            <p className="muted">
              Как только инженер подключит оборудование к мониторингу, здесь появятся данные. Если подключение уже было, напишите
              нам.
            </p>
            {isClient && (
              <button className="btn primary" onClick={() => setChatOpen(true)}>
                <MessageCircle size={18} /> Написать в чат
              </button>
            )}
          </section>
        ) : (
          <SiteView key={site.id} v={v} id={site.id} openChat={() => setChatOpen(true)} canWrite={isClient} />
        )}
        <footer className="foot">© Ата Энерго · данные обновляются автоматически</footer>
      </main>
      {isClient && (
        <>
          <button className="chat-fab" onClick={() => setChatOpen(true)} aria-label="Чат с поддержкой">
            <MessageCircle size={24} />
            <span>Поддержка</span>
            {!!unread.data?.count && <em aria-label={"Непрочитанных: " + unread.data.count}>{unread.data.count}</em>}
          </button>
          <ChatPanel open={chatOpen} onClose={() => setChatOpen(false)} chat={chat} />
        </>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={cache}>
    <App />
  </QueryClientProvider>,
);
