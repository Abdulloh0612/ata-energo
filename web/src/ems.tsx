import { useState } from "react";
import { Clock, Cpu, ExternalLink, Pencil, Plus, Power, RefreshCw, RotateCcw, Router } from "lucide-react";
import { api, cache, relative, toast, useList } from "./core";
import { Empty, Failure, Loading, Modal, PageHead, StatusBadge } from "./ui";
import { EmsAudit } from "./ems-audit";
import "./ems.css";

type Process = { name: string; running: boolean; cpu?: string; mem?: string };
type Status = {
  version?: string; project?: string; device_id?: string; device_name?: string; device_type?: string;
  cpu?: string; cpu_temp?: string; mem_used?: string; mem_total?: string; disk?: string; processes?: Process[]; checked_at?: string;
};
type Gateway = {
  id: number; name: string; base_url: string; ui_url: string; note: string; is_active: boolean; online: boolean;
  last_seen_at: string | null; last_error: string; status: Status; created_at: string;
};
type Action = { id: number; action: string; ok: boolean; result: string; created_at: string; user_name: string; username: string };
type Alarm = { time: string; ts: number; type: number; type_name: string; group: string; object: string; text: string; value: number };
type Command = "reboot" | "restart_fert" | "sync_time";

const commands: Record<Command, { title: string; text: string; danger?: boolean }> = {
  sync_time: { title: "Синхронизировать время", text: "Часы шлюза будут выставлены по серверу времени. Работа станции не прерывается." },
  restart_fert: { title: "Перезапустить Fert", text: "Перезапустится основная программа шлюза. Опрос PCS и BMS прервётся примерно на минуту." },
  reboot: { title: "Перезагрузить шлюз", text: "Шлюз полностью перезагрузится. Мониторинг и управление станцией будут недоступны 2–3 минуты, затем туннель поднимется сам.", danger: true },
};
const actionNames: Record<string, string> = { reboot: "Перезагрузка", restart_fert: "Перезапуск Fert", sync_time: "Синхронизация времени" };
const percentFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

function displayPercent(value?: string) {
  if (!value) return "—";
  const match = /^([+-]?\d+(?:[.,]\d+)?)\s*%$/u.exec(value.trim());
  if (!match) return value;
  return `${percentFormat.format(Number(match[1].replace(",", ".")))}\u00a0%`;
}

const today = () => new Date().toLocaleDateString("sv-SE");

export default function EmsGateways() {
  const list = useList<Gateway[]>("/crm/ems/gateways", true, 30000);
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState<Gateway | "new" | null>(null);
  const current = list.data?.find((g) => g.id === selected) ?? (list.data?.length === 1 ? list.data[0] : undefined);
  const reload = () => void cache.invalidateQueries({ queryKey: ["/crm/ems/gateways"] });

  return (
    <main className="page ems-page">
      <PageHead
        title="EMS-шлюзы"
        subtitle="Шлюзы на объектах через защищённый туннель: состояние, аварии, перезагрузка"
        action={<button className="btn primary" onClick={() => setEditing("new")}><Plus size={16} /> Добавить шлюз</button>}
      />
      {list.isLoading ? <Loading /> : list.error ? <Failure message="Не удалось загрузить шлюзы." retry={() => void list.refetch()} /> : !list.data?.length ? (
        <Empty>Шлюзов пока нет. Добавьте первый: нужен адрес его туннеля на сервере.</Empty>
      ) : (
        <>
          <div className="ems-grid">
            {list.data.map((g) => (
              <button key={g.id} className={"ems-card" + (current?.id === g.id ? " active" : "")} aria-pressed={current?.id === g.id} onClick={() => setSelected(g.id)}>
                <div className="ems-card-head">
                  <Router size={18} />
                  <strong>{g.name}</strong>
                  <StatusBadge status={!g.is_active ? "nodata" : g.online ? "online" : "offline"} />
                </div>
                <small>{g.status.project || "Проект неизвестен"}{g.status.version ? ` · ${g.status.version}` : ""}</small>
                <dl className="ems-metrics">
                  <div><dt>CPU</dt><dd>{displayPercent(g.status.cpu)}</dd></div>
                  <div><dt>Температура</dt><dd>{g.status.cpu_temp || "—"}</dd></div>
                  <div><dt>Диск</dt><dd>{g.status.disk || "—"}</dd></div>
                </dl>
                <small className="muted">{g.online ? `На связи · ${relative(g.last_seen_at)}` : g.last_seen_at ? `Нет связи · был ${relative(g.last_seen_at)}` : "Ещё не выходил на связь"}</small>
              </button>
            ))}
          </div>
          {current && <Detail key={current.id} gateway={current} edit={() => setEditing(current)} reload={reload} />}
        </>
      )}
      {editing && <Editor gateway={editing === "new" ? null : editing} close={() => setEditing(null)} done={() => { setEditing(null); reload(); }} />}
    </main>
  );
}

function Detail({ gateway: g, edit, reload }: { gateway: Gateway; edit: () => void; reload: () => void }) {
  const detail = useList<Gateway & { actions: Action[] }>(`/crm/ems/gateways/${g.id}`, true, 30000);
  const [kind, setKind] = useState<"active" | "log">("active");
  const [day, setDay] = useState(today());
  const alarms = useList<{ day: string; items: Alarm[] }>(`/crm/ems/gateways/${g.id}/alarms?kind=${kind}&day=${day}`, g.online);
  const [confirm, setConfirm] = useState<Command | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    setBusy("refresh");
    try { await api(`/crm/ems/gateways/${g.id}/refresh`, { method: "POST" }); toast("Состояние обновлено"); }
    catch (e) { toast(e instanceof Error ? e.message : "Шлюз не отвечает"); }
    finally { setBusy(null); reload(); void detail.refetch(); }
  }
  async function run(cmd: Command) {
    setConfirm(null); setBusy(cmd);
    try {
      const r = await api<{ result: string }>(`/crm/ems/gateways/${g.id}/actions/${cmd}`, { method: "POST" });
      toast(`${commands[cmd].title}: выполнено${r.result ? ` (${r.result})` : ""}`);
    } catch (e) { toast(e instanceof Error ? e.message : "Команда не выполнена"); }
    finally { setBusy(null); void detail.refetch(); }
  }
  const s = g.status;
  return (
    <section className="card ems-detail">
      <div className="ems-detail-head">
        <div>
          <h2>{g.name}</h2>
          <p className="muted">{[s.device_type, s.device_name, s.device_id && `ID ${s.device_id}`].filter(Boolean).join(" · ") || "Данные об устройстве появятся после первого опроса"}</p>
          {!g.online && g.last_error && <p className="ems-error">Нет связи: {g.last_error}</p>}
          {g.note && <p className="muted">{g.note}</p>}
        </div>
        <div className="ems-actions">
          <button className="btn" onClick={() => void refresh()} disabled={!!busy}><RefreshCw size={16} /> {busy === "refresh" ? "Опрос…" : "Обновить"}</button>
          {g.ui_url && <a className="btn" href={g.ui_url} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Интерфейс шлюза</a>}
          <button className="btn" onClick={edit}><Pencil size={16} /> Изменить</button>
        </div>
      </div>

      <div className="ems-commands">
        <button className="btn" disabled={!g.online || !!busy} onClick={() => setConfirm("sync_time")}><Clock size={16} /> {busy === "sync_time" ? "Выполняется…" : "Синхронизировать время"}</button>
        <button className="btn" disabled={!g.online || !!busy} onClick={() => setConfirm("restart_fert")}><RotateCcw size={16} /> {busy === "restart_fert" ? "Выполняется…" : "Перезапустить Fert"}</button>
        <button className="btn danger" disabled={!g.online || !!busy} onClick={() => setConfirm("reboot")}><Power size={16} /> {busy === "reboot" ? "Выполняется…" : "Перезагрузить шлюз"}</button>
        {!g.online && <span className="muted">Команды доступны, когда шлюз на связи</span>}
      </div>

      <div className="ems-columns">
        <div>
          <h3>Ресурсы</h3>
          <dl className="ems-metrics wide">
            <div><dt>CPU</dt><dd>{displayPercent(s.cpu)}</dd></div>
            <div><dt>Температура CPU</dt><dd>{s.cpu_temp || "—"}</dd></div>
            <div><dt>Память</dt><dd>{s.mem_used && s.mem_total ? `${s.mem_used} из ${s.mem_total}` : "—"}</dd></div>
            <div><dt>Диск</dt><dd>{s.disk || "—"}</dd></div>
            <div><dt>Версия ПО</dt><dd>{s.version || "—"}</dd></div>
            <div><dt>Опрошен</dt><dd>{relative(g.last_seen_at)}</dd></div>
          </dl>
        </div>
        <div>
          <h3>Процессы</h3>
          {s.processes?.length ? (
            <ul className="ems-processes">
              {s.processes.map((p) => (
                <li key={p.name} className={p.running ? "ok" : "bad"}>
                  <Cpu size={14} /> <span>{p.name}</span>
                  <small>{p.running ? `работает${p.cpu ? ` · CPU ${p.cpu}%` : ""}` : "остановлен"}</small>
                </li>
              ))}
            </ul>
          ) : <p className="muted">Нет данных</p>}
        </div>
      </div>

      <h3>Аварии и события</h3>
      <div className="ems-alarm-tools">
        <div className="ems-tabs">
          <button className={kind === "active" ? "active" : ""} onClick={() => setKind("active")}>Текущие</button>
          <button className={kind === "log" ? "active" : ""} onClick={() => setKind("log")}>Журнал за день</button>
        </div>
        <input type="date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="День" />
        <small className="muted">Время указано по часам шлюза</small>
      </div>
      {!g.online ? <p className="muted">Шлюз не на связи — аварии недоступны.</p> : alarms.isLoading ? <Loading /> : alarms.error ? (
        <Failure message="Шлюз не отдал аварии." retry={() => void alarms.refetch()} />
      ) : alarms.data?.items.length ? (
        <div className="ems-table-wrap">
          <table className="ems-table">
            <thead><tr><th>Время</th><th>Тип</th><th>Группа</th><th>Объект</th><th>Событие</th></tr></thead>
            <tbody>
              {alarms.data.items.slice(0, 300).map((a, i) => (
                <tr key={i}><td>{a.time}</td><td>{a.type_name || a.type}</td><td>{a.group}</td><td>{a.object}</td><td>{a.text}</td></tr>
              ))}
            </tbody>
          </table>
          {alarms.data.items.length > 300 && <p className="muted">Показаны 300 из {alarms.data.items.length}. Полный журнал — в интерфейсе шлюза.</p>}
        </div>
      ) : <Empty>{kind === "active" ? "Текущих аварий нет." : "За этот день событий нет."}</Empty>}

      <h3>Журнал команд</h3>
      {detail.data?.actions.length ? (
        <div className="ems-table-wrap">
          <table className="ems-table">
            <thead><tr><th>Когда</th><th>Команда</th><th>Кто</th><th>Результат</th></tr></thead>
            <tbody>
              {detail.data.actions.map((a) => (
                <tr key={a.id}>
                  <td>{new Date(a.created_at).toLocaleString("ru-RU")}</td>
                  <td>{actionNames[a.action] ?? a.action}</td>
                  <td>{a.user_name || a.username || "—"}</td>
                  <td className={a.ok ? "" : "ems-error"}>{a.ok ? "Выполнено" : "Ошибка"}{a.result && <small>{a.result}</small>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">Команд ещё не было.</p>}

      <EmsAudit gatewayId={g.id} />

      {confirm && (
        <Modal title={commands[confirm].title} open onClose={() => setConfirm(null)}>
          <p>{commands[confirm].text}</p>
          <p className="muted">Шлюз: {g.name}</p>
          <div className="ems-confirm">
            <button className="btn" onClick={() => setConfirm(null)}>Отмена</button>
            <button className={"btn " + (commands[confirm].danger ? "danger" : "primary")} onClick={() => void run(confirm)}>{commands[confirm].title}</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function Editor({ gateway, close, done }: { gateway: Gateway | null; close: () => void; done: () => void }) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [remove, setRemove] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError("");
    const f = new FormData(e.currentTarget);
    const body = JSON.stringify({ name: f.get("name"), base_url: f.get("base_url"), ui_url: f.get("ui_url"), note: f.get("note"), is_active: f.get("is_active") === "on" });
    try {
      if (gateway) await api(`/crm/ems/gateways/${gateway.id}`, { method: "PATCH", body });
      else await api("/crm/ems/gateways", { method: "POST", body });
      done();
    } catch (err) { setError(err instanceof Error ? err.message : "Не удалось сохранить."); }
    finally { setBusy(false); }
  }
  async function del() {
    if (!gateway) return;
    setBusy(true);
    try { await api(`/crm/ems/gateways/${gateway.id}`, { method: "DELETE" }); done(); }
    catch (err) { setError(err instanceof Error ? err.message : "Не удалось удалить."); setBusy(false); }
  }
  return (
    <Modal title={gateway ? "Шлюз" : "Новый шлюз"} open onClose={close}>
      <form className="ems-form" onSubmit={submit}>
        <label>Название<input name="name" defaultValue={gateway?.name} placeholder="Например, BCT 175 кВт · Арча-Бешик" required /></label>
        <label>Адрес туннеля на сервере<input name="base_url" defaultValue={gateway?.base_url ?? "http://172.17.0.1:"} placeholder="http://172.17.0.1:20001" required /></label>
        <label>Ссылка на интерфейс шлюза<input name="ui_url" defaultValue={gateway?.ui_url} placeholder="https://ems.ataenergo.kg" /></label>
        <label>Заметка<textarea name="note" defaultValue={gateway?.note} /></label>
        {gateway && <label className="ems-check"><input type="checkbox" name="is_active" defaultChecked={gateway.is_active} /> Опрашивать шлюз</label>}
        {!gateway && <input type="hidden" name="is_active" value="on" />}
        {error && <p className="ems-error">{error}</p>}
        <div className="ems-confirm">
          {gateway && (remove
            ? <button type="button" className="btn danger" disabled={busy} onClick={() => void del()}>Точно удалить</button>
            : <button type="button" className="btn" onClick={() => setRemove(true)}>Удалить</button>)}
          <button className="btn primary" disabled={busy}>{busy ? "Сохранение…" : "Сохранить"}</button>
        </div>
      </form>
    </Modal>
  );
}
