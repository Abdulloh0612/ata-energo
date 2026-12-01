import { useEffect, useRef, useState } from "react";
import { Film, Play, X } from "lucide-react";
import { api, useList } from "./core";
import { Empty, Failure, Loading } from "./ui";

type AuditEvent = { id: number; at: string; username: string; ip: string; method: string; uri: string; kind: string; summary: string; body: string };
type RecSession = { id: string; username: string; ip: string; ua: string; started_at: string; last_at: string; events: number; bytes: number };

const kindNames: Record<string, string> = {
  command: "Консоль", control: "Управление", config: "Настройки", file: "Файлы", login: "Вход", view: "Страница", other: "Другое",
};
const today = () => new Date().toLocaleDateString("sv-SE");
const time = (s: string) => new Date(s).toLocaleTimeString("ru-RU");
const size = (b: number) => (b > 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} МБ` : `${Math.max(1, Math.round(b / 1024))} КБ`);
function duration(a: string, b: string) {
  const m = Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000));
  return m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч ${m % 60} мин`;
}

// Действия в интерфейсе шлюза через ems.ataenergo.kg: журнал запросов и записи сессий.
export function EmsAudit({ gatewayId }: { gatewayId: number }) {
  const [tab, setTab] = useState<"log" | "rec">("log");
  const [day, setDay] = useState(today());
  const [user, setUser] = useState("");
  const [views, setViews] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [play, setPlay] = useState<RecSession | null>(null);
  const log = useList<AuditEvent[]>(`/crm/ems/gateways/${gatewayId}/audit?day=${day}&views=${views}`, tab === "log", 30000);
  const recs = useList<RecSession[]>(`/crm/ems/gateways/${gatewayId}/sessions?day=${day}`, tab === "rec", 30000);
  const users = Array.from(new Set([...(log.data ?? []).map((e) => e.username), ...(recs.data ?? []).map((r) => r.username)])).filter(Boolean).sort();
  const events = (log.data ?? []).filter((e) => !user || e.username === user);
  const sessions = (recs.data ?? []).filter((r) => !user || r.username === user);

  return (
    <>
      <h3>Действия в интерфейсе шлюза</h3>
      <div className="ems-alarm-tools">
        <div className="ems-tabs">
          <button className={tab === "log" ? "active" : ""} onClick={() => setTab("log")}>Журнал</button>
          <button className={tab === "rec" ? "active" : ""} onClick={() => setTab("rec")}>Записи сессий</button>
        </div>
        <input type="date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="День" />
        <select value={user} onChange={(e) => setUser(e.target.value)} aria-label="Пользователь" className="ems-select">
          <option value="">Все пользователи</option>
          {users.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
        {tab === "log" && (
          <label className="ems-check"><input type="checkbox" checked={views} onChange={(e) => setViews(e.target.checked)} /> Открытия страниц</label>
        )}
      </div>

      {tab === "log" ? (
        log.isLoading ? <Loading /> : log.error ? <Failure message="Не удалось загрузить журнал." retry={() => void log.refetch()} /> : events.length ? (
          <div className="ems-table-wrap">
            <table className="ems-table">
              <thead><tr><th>Время</th><th>Кто</th><th>Тип</th><th>Действие</th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className={"ems-audit-" + e.kind} onClick={() => setOpen(open === e.id ? null : e.id)} style={{ cursor: e.body ? "pointer" : undefined }}>
                    <td>{time(e.at)}</td>
                    <td>{e.username || "—"}<small>{e.ip}</small></td>
                    <td><span className={"ems-kind " + e.kind}>{kindNames[e.kind] ?? e.kind}</span></td>
                    <td>
                      <span className="ems-summary">{e.summary}</span>
                      {open === e.id && e.body && <pre className="ems-body">{e.body}</pre>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>За этот день действий нет.</Empty>
      ) : recs.isLoading ? <Loading /> : recs.error ? <Failure message="Не удалось загрузить записи." retry={() => void recs.refetch()} /> : sessions.length ? (
        <div className="ems-table-wrap">
          <table className="ems-table">
            <thead><tr><th>Начало</th><th>Кто</th><th>Длительность</th><th>Размер</th><th></th></tr></thead>
            <tbody>
              {sessions.map((r) => (
                <tr key={r.id}>
                  <td>{time(r.started_at)}</td>
                  <td>{r.username || "—"}<small>{r.ip}</small></td>
                  <td>{duration(r.started_at, r.last_at)}</td>
                  <td>{size(r.bytes)}</td>
                  <td><button className="button" onClick={() => setPlay(r)}><Play size={15} /> Смотреть</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>За этот день записей нет. Записываются все логины, кроме ata.</Empty>}

      {play && <Player session={play} close={() => setPlay(null)} />}
    </>
  );
}

function Player({ session, close }: { session: RecSession; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");

  useEffect(() => {
    let destroyed = false;
    let player: { $destroy?: () => void } | null = null;
    (async () => {
      try {
        const [{ default: RRWebPlayer }, events] = await Promise.all([
          import("rrweb-player"),
          api<unknown[]>(`/crm/ems/sessions/${session.id}/events`),
          import("rrweb-player/dist/style.css"),
        ]);
        if (destroyed || !box.current) return;
        if (!Array.isArray(events) || events.length < 2) { setState("empty"); return; }
        const width = Math.min(1280, window.innerWidth - 64);
        player = new RRWebPlayer({
          target: box.current,
          props: { events: events as never[], width, height: Math.round(width * 0.56), autoPlay: true, showController: true, skipInactive: true, speedOption: [1, 2, 4, 8, 16] },
        }) as { $destroy?: () => void };
        setState("ready");
      } catch {
        if (!destroyed) setState("error");
      }
    })();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => { destroyed = true; window.removeEventListener("keydown", onKey); player?.$destroy?.(); };
  }, [session.id, close]);

  return (
    <div className="ems-player" role="dialog" aria-modal="true" aria-label="Запись сессии">
      <div className="ems-player-head">
        <Film size={18} />
        <strong>{session.username || "—"}</strong>
        <span className="muted">{new Date(session.started_at).toLocaleString("ru-RU")} · {duration(session.started_at, session.last_at)} · {session.ip}</span>
        <button className="iconbtn" onClick={close} aria-label="Закрыть"><X size={19} /></button>
      </div>
      {state === "loading" && <Loading />}
      {state === "empty" && <Empty>В этой записи пока нет данных.</Empty>}
      {state === "error" && <Failure message="Не удалось открыть запись." retry={close} />}
      <div ref={box} className="ems-player-box" />
    </div>
  );
}
