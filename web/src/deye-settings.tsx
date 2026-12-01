import { useEffect, useState } from "react";
import { BatteryCharging, CheckCircle2, Clock, History, Pencil, RefreshCw, XCircle } from "lucide-react";
import { api, toast, useSession } from "./core";
import { Empty, Failure, Loading, Modal } from "./ui";
import "./deye-settings.css";

// Удалённые настройки инвертора Deye: чтение текущих значений и команды через Deye Cloud.
// Менять может только админ; каждое изменение пишется в журнал (кто, когда, было → стало).

type TouItem = { time: string; power: number; soc?: number | null; voltage?: number | null; enableGeneration: boolean; enableGridCharge: boolean; enableSell?: boolean | null };
type Settings = {
  device_sn: string;
  system?: { systemWorkMode?: string; energyPattern?: string; maxSellPower?: number | null; maxSolarPower?: number | null; zeroExportPower?: number | null };
  battery?: { battCapacity?: number | null; battLowCapacity?: number | null; battShutDownCapacity?: number | null; maxChargeCurrent?: number | null; maxDischargeCurrent?: number | null };
  tou?: { touAction?: string; timeUseSettingItems?: TouItem[] };
  errors?: Record<string, string>;
};
type LogRow = { id: number; command: string; request: Record<string, unknown>; before: Record<string, unknown> | null; ok: boolean; order_id: number | null; order_status: number | null; result: string; created_at: string; user_name: string };
type Change = { title: string; command: string; params: Record<string, unknown>; before: string; after: string; beforeRaw?: unknown };

const WORK_MODES: Record<string, string> = {
  SELLING_FIRST: "Продажа в сеть",
  ZERO_EXPORT_TO_LOAD: "Нулевой экспорт: только в нагрузку",
  ZERO_EXPORT_TO_CT: "Нулевой экспорт: по датчику CT",
};
const PATTERNS: Record<string, string> = { BATTERY_FIRST: "Сначала батарея", LOAD_FIRST: "Сначала нагрузка" };
const COMMANDS: Record<string, string> = {
  "work-mode": "Режим работы", "energy-pattern": "Приоритет энергии", power: "Мощность", "solar-sell": "Продажа солнца",
  "battery-parameter": "Параметр батареи", "battery-mode": "Заряд от сети", tou: "Расписание TOU", "tou-switch": "TOU вкл/выкл",
};
function orderState(s: number | null | undefined): { text: string; cls: string } {
  if (s === 666) return { text: "выполнено", cls: "ok" };
  if (s === 500 || s === 400) return { text: s === 500 ? "ошибка инвертора" : "прервано", cls: "bad" };
  if (s === 100 || s === 300) return { text: "выполняется", cls: "wait" };
  return { text: s == null ? "отправлено" : "статус " + s, cls: "wait" };
}
const v = (x: unknown) => (x === null || x === undefined || x === "" ? "—" : String(x));

export function DeyeSettings({ base }: { base: string }) {
  const { me } = useSession();
  const admin = me.role === "admin";
  const [data, setData] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [log, setLog] = useState<LogRow[]>([]);
  const [change, setChange] = useState<Change | null>(null);
  const [sending, setSending] = useState(false);
  const [order, setOrder] = useState<{ id: number; status: number | null; title: string } | null>(null);

  async function load() {
    setBusy(true); setError("");
    try {
      const [s, l] = await Promise.all([api<Settings>(base + "/settings"), api<LogRow[]>(base + "/control-log").catch(() => [])]);
      setData(s); setLog(l);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось прочитать настройки инвертора");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void load(); }, [base]); // eslint-disable-line react-hooks/exhaustive-deps

  // Опрос статуса отправленной команды до результата (до 3 минут)
  useEffect(() => {
    if (!order || order.status === 666 || order.status === 500 || order.status === 400) return;
    let n = 0;
    const t = setInterval(async () => {
      n++;
      try {
        const r = await api<{ status: number }>(base + "/orders/" + order.id);
        setOrder((o) => (o ? { ...o, status: r.status } : o));
        if (r.status === 666) { toast(order.title + ": выполнено"); clearInterval(t); void load(); }
        if (r.status === 500 || r.status === 400) { toast(order.title + ": инвертор не выполнил команду"); clearInterval(t); void load(); }
      } catch { /* повторим */ }
      if (n >= 36) clearInterval(t);
    }, 5000);
    return () => clearInterval(t);
  }, [order?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send() {
    if (!change) return;
    setSending(true);
    try {
      const r = await api<{ order_id: number; success: boolean; pending?: boolean; msg: string }>(base + "/control/" + change.command, {
        method: "POST",
        body: JSON.stringify({ params: change.params, before: change.beforeRaw ?? { value: change.before } }),
      });
      if (r.pending) {
        // Deye не дал orderId — перечитываем настройки через 20 с, чтобы увидеть, применилось ли
        toast(change.title + ": передано инвертору, проверяю значение…");
        setChange(null);
        setTimeout(() => void load(), 20000);
        void api<LogRow[]>(base + "/control-log").then(setLog).catch(() => undefined);
        return;
      }
      if (!r.success && !r.order_id) throw new Error(r.msg || "Deye Cloud не принял команду");
      setOrder({ id: r.order_id, status: null, title: change.title });
      toast(change.title + ": команда отправлена");
      setChange(null);
      void api<LogRow[]>(base + "/control-log").then(setLog).catch(() => undefined);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Команда не отправлена");
    } finally {
      setSending(false);
    }
  }

  if (busy && !data) return <Loading />;
  if (error) return <Failure message={error} retry={() => void load()} />;
  if (!data) return <Empty>Нет данных</Empty>;
  const sys = data.system ?? {}, bat = data.battery ?? {}, tou = data.tou ?? {};

  return (
    <section className="card inverter-section deye-settings">
      <header className="ds-head">
        <div>
          <h2>Удалённые настройки</h2>
          <p className="muted">Инвертор {data.device_sn} · через Deye Cloud{admin ? "" : " · изменять может только администратор"}</p>
        </div>
        <button className="btn" onClick={() => void load()} disabled={busy}><RefreshCw size={15} /> Перечитать</button>
      </header>

      {order && (
        <div className={"ds-order " + orderState(order.status).cls}>
          {orderState(order.status).cls === "ok" ? <CheckCircle2 size={17} /> : orderState(order.status).cls === "bad" ? <XCircle size={17} /> : <Clock size={17} />}
          <span>{order.title}: {orderState(order.status).text}</span>
          <small className="muted">заказ №{order.id}</small>
        </div>
      )}

      <div className="ds-grid">
        <article className="ds-card">
          <h3>Система</h3>
          {data.errors?.system ? <p className="ds-err">{data.errors.system}</p> : (
            <dl>
              <Row label="Режим работы" value={WORK_MODES[sys.systemWorkMode ?? ""] ?? v(sys.systemWorkMode)} admin={admin} edit={(set) => set(<SelectEdit options={WORK_MODES} current={sys.systemWorkMode} onPick={(x) => setChange({ title: "Режим работы", command: "work-mode", params: { workMode: x }, before: WORK_MODES[sys.systemWorkMode ?? ""] ?? v(sys.systemWorkMode), after: WORK_MODES[x] })} />)} />
              <Row label="Приоритет энергии" value={PATTERNS[sys.energyPattern ?? ""] ?? v(sys.energyPattern)} admin={admin} edit={(set) => set(<SelectEdit options={PATTERNS} current={sys.energyPattern} onPick={(x) => setChange({ title: "Приоритет энергии", command: "energy-pattern", params: { energyPattern: x }, before: PATTERNS[sys.energyPattern ?? ""] ?? v(sys.energyPattern), after: PATTERNS[x] })} />)} />
              <NumRow label="Макс. продажа в сеть" unit="Вт" value={sys.maxSellPower} admin={admin} onSet={(x) => setChange({ title: "Макс. продажа в сеть", command: "power", params: { powerType: "MAX_SELL_POWER", value: x }, before: v(sys.maxSellPower) + " Вт", after: x + " Вт" })} />
              <NumRow label="Макс. мощность солнца" unit="Вт" value={sys.maxSolarPower} admin={admin} onSet={(x) => setChange({ title: "Макс. мощность солнца", command: "power", params: { powerType: "MAX_SOLAR_POWER", value: x }, before: v(sys.maxSolarPower) + " Вт", after: x + " Вт" })} />
              <NumRow label="Порог нулевого экспорта" unit="Вт" value={sys.zeroExportPower} admin={admin} onSet={(x) => setChange({ title: "Порог нулевого экспорта", command: "power", params: { powerType: "ZERO_EXPORT_POWER", value: x }, before: v(sys.zeroExportPower) + " Вт", after: x + " Вт" })} />
              <Row label="Продажа солнца в сеть" value="вкл / выкл" admin={admin} edit={(set) => set(<SelectEdit options={{ on: "Включить", off: "Выключить" }} onPick={(x) => setChange({ title: "Продажа солнца в сеть", command: "solar-sell", params: { action: x }, before: "—", after: x === "on" ? "включена" : "выключена" })} />)} />
            </dl>
          )}
        </article>

        <article className="ds-card">
          <h3>Батарея</h3>
          {data.errors?.battery ? <p className="ds-err">{data.errors.battery}</p> : (
            <dl>
              <div><dt>Ёмкость</dt><dd>{v(bat.battCapacity)} А·ч</dd></div>
              <NumRow label="Нижний порог SOC" unit="%" value={bat.battLowCapacity} admin={admin} min={0} max={100} onSet={(x) => setChange({ title: "Нижний порог SOC", command: "battery-parameter", params: { paramterType: "BATT_LOW", value: x }, before: v(bat.battLowCapacity) + " %", after: x + " %" })} />
              <div><dt>Порог отключения</dt><dd>{v(bat.battShutDownCapacity)} %</dd></div>
              <NumRow label="Макс. ток заряда" unit="А" value={bat.maxChargeCurrent} admin={admin} min={0} max={300} onSet={(x) => setChange({ title: "Макс. ток заряда", command: "battery-parameter", params: { paramterType: "MAX_CHARGE_CURRENT", value: x }, before: v(bat.maxChargeCurrent) + " А", after: x + " А" })} />
              <NumRow label="Макс. ток разряда" unit="А" value={bat.maxDischargeCurrent} admin={admin} min={0} max={300} onSet={(x) => setChange({ title: "Макс. ток разряда", command: "battery-parameter", params: { paramterType: "MAX_DISCHARGE_CURRENT", value: x }, before: v(bat.maxDischargeCurrent) + " А", after: x + " А" })} />
              <Row label="Заряд от сети" value="вкл / выкл" admin={admin} edit={(set) => set(<SelectEdit options={{ on: "Включить", off: "Выключить" }} onPick={(x) => setChange({ title: "Заряд батареи от сети", command: "battery-mode", params: { batteryModeType: "GRID_CHARGE", action: x }, before: "—", after: x === "on" ? "включён" : "выключен" })} />)} />
            </dl>
          )}
        </article>
      </div>

      {!data.errors?.tou && (
        <QuickCharge tou={tou} log={log} admin={admin} onChange={setChange} />
      )}

      <article className="ds-card">
        <div className="ds-tou-head">
          <h3>Расписание TOU (по времени)</h3>
          <span className={"ds-pill " + (tou.touAction === "on" ? "on" : "")}>{tou.touAction === "on" ? "включено" : tou.touAction === "off" ? "выключено" : "—"}</span>
          {admin && tou.touAction && (
            <button className="btn" onClick={() => setChange({ title: "Расписание TOU", command: "tou-switch", params: { action: tou.touAction === "on" ? "off" : "on" }, before: tou.touAction === "on" ? "включено" : "выключено", after: tou.touAction === "on" ? "выключено" : "включено" })}>
              {tou.touAction === "on" ? "Выключить TOU" : "Включить TOU"}
            </button>
          )}
        </div>
        {data.errors?.tou ? <p className="ds-err">{data.errors.tou}</p> : (
          <TouTable items={tou.timeUseSettingItems ?? []} admin={admin} onSave={(items) => setChange({
            title: "Расписание TOU", command: "tou", params: { timeUseSettingItems: items },
            before: touText(tou.timeUseSettingItems ?? []), after: touText(items), beforeRaw: tou.timeUseSettingItems,
          })} />
        )}
      </article>

      <article className="ds-card">
        <h3><History size={16} /> Журнал изменений</h3>
        {log.length ? (
          <div className="ds-log">
            {log.map((l) => {
              const st = l.order_status != null || l.ok || l.order_id ? orderState(l.order_status) : { text: "не принято", cls: "bad" };
              return (
                <div key={l.id} className="ds-log-row">
                  <time>{new Date(l.created_at).toLocaleString("ru-RU")}</time>
                  <span>{l.user_name || "—"}</span>
                  <strong>{COMMANDS[l.command] ?? l.command}</strong>
                  <code>{JSON.stringify(l.request)}</code>
                  <span className={"ds-st " + st.cls}>{st.text}</span>
                </div>
              );
            })}
          </div>
        ) : <p className="muted">Изменений ещё не было.</p>}
      </article>

      {change && (
        <Modal title={change.title} open onClose={() => setChange(null)}>
          <div className="ds-confirm">
            <p>Инвертор <b>{data.device_sn}</b></p>
            <div className="ds-diff"><span>Было</span><b>{change.before}</b><span>Станет</span><b>{change.after}</b></div>
            <p className="muted">Команда уйдёт через Deye Cloud на логгер инвертора. Выполнение обычно занимает до минуты.</p>
            <div className="ds-actions">
              <button className="btn" onClick={() => setChange(null)}>Отмена</button>
              <button className="btn primary" disabled={sending} onClick={() => void send()}>{sending ? "Отправляем…" : "Отправить"}</button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

function touText(items: TouItem[]) {
  return items.map((i) => `${toHuman(i.time)} ${i.power}Вт SOC ${v(i.soc)}%${i.enableGridCharge ? " сеть" : ""}`).join("; ") || "—";
}

function Row({ label, value, admin, edit }: { label: string; value: string; admin: boolean; edit: (set: (n: React.ReactNode) => void) => void }) {
  const [editor, setEditor] = useState<React.ReactNode>(null);
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {editor ?? value}
        {admin && !editor && <button className="ds-edit" aria-label={"Изменить: " + label} onClick={() => edit(setEditor)}><Pencil size={13} /></button>}
        {editor && <button className="ds-edit" onClick={() => setEditor(null)}>✕</button>}
      </dd>
    </div>
  );
}

function SelectEdit({ options, current, onPick }: { options: Record<string, string>; current?: string; onPick: (x: string) => void }) {
  const [val, setVal] = useState(current ?? Object.keys(options)[0]);
  return (
    <span className="ds-inline">
      <select value={val} onChange={(e) => setVal(e.target.value)}>
        {Object.entries(options).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <button className="btn primary" onClick={() => onPick(val)}>Далее</button>
    </span>
  );
}

function NumRow({ label, unit, value, admin, onSet, min = 0, max = 100000 }: { label: string; unit: string; value: number | null | undefined; admin: boolean; onSet: (x: number) => void; min?: number; max?: number }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(value != null ? String(value) : "");
  const n = Number(val), valid = val !== "" && Number.isInteger(n) && n >= min && n <= max;
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {edit ? (
          <span className="ds-inline">
            <input type="number" value={val} min={min} max={max} step={1} onChange={(e) => setVal(e.target.value)} />
            <span className="muted">{unit}</span>
            <button className="btn primary" disabled={!valid} onClick={() => { onSet(n); setEdit(false); }}>Далее</button>
            <button className="ds-edit" onClick={() => setEdit(false)}>✕</button>
          </span>
        ) : (
          <>
            {v(value)} {unit}
            {admin && <button className="ds-edit" aria-label={"Изменить: " + label} onClick={() => setEdit(true)}><Pencil size={13} /></button>}
          </>
        )}
      </dd>
    </div>
  );
}

// Deye читает время интервала как «0100», а записывать требует «01:00» (шаг 5 минут) — шлём «01:00».
const toHuman = (t: string) => (/^\d{4}$/.test(t) ? t.slice(0, 2) + ":" + t.slice(2) : t);
const toDeye = (t: string) => toHuman(t);
const minutes = (t: string) => { const h = toHuman(t); return Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5)); };

// Текущий интервал TOU: последний, чьё начало ≤ сейчас (по времени инвертора, UTC+6); до первого — последний (через полночь).
function currentSlot(items: TouItem[]): number {
  if (!items.length) return -1;
  const now = new Date(Date.now() + 6 * 3600_000), m = now.getUTCHours() * 60 + now.getUTCMinutes();
  let idx = -1, best = -1;
  items.forEach((x, i) => { const t = minutes(x.time); if (t <= m && t > best) { best = t; idx = i; } });
  if (idx >= 0) return idx;
  let last = 0;
  items.forEach((x, i) => { if (minutes(x.time) > minutes(items[last].time)) last = i; });
  return last;
}
function slotEnd(items: TouItem[], i: number): string {
  const start = minutes(items[i].time);
  const later = items.map((x) => minutes(x.time)).filter((t) => t > start).sort((a, b) => a - b);
  const end = later[0] ?? Math.min(...items.map((x) => minutes(x.time)));
  return String(Math.floor(end / 60)).padStart(2, "0") + ":" + String(end % 60).padStart(2, "0");
}

// Быстрая зарядка от сети: в текущем интервале TOU включаем «заряд от сети» и цель SOC.
// «Остановить» возвращает интервал к значениям до последнего быстрого включения (из журнала).
function QuickCharge({ tou, log, admin, onChange }: { tou: NonNullable<Settings["tou"]>; log: LogRow[]; admin: boolean; onChange: (c: Change) => void }) {
  const items = tou.timeUseSettingItems ?? [];
  const [target, setTarget] = useState("90");
  if (!items.length) return null;
  const i = currentSlot(items), slot = items[i];
  const span = `${toHuman(slot.time)}–${slotEnd(items, i)}`;
  const touOn = tou.touAction === "on";
  const charging = slot.enableGridCharge;
  const send = (list: TouItem[], quick: "start" | "stop", after: string) =>
    onChange({
      title: quick === "start" ? "Зарядка от сети" : "Остановка зарядки от сети", command: "tou",
      params: { timeUseSettingItems: list.map((x) => ({ ...x, time: toDeye(x.time) })), quick, slot: i },
      before: `интервал ${span}: SOC ${v(slot.soc)} %, заряд от сети ${slot.enableGridCharge ? "да" : "нет"}`, after, beforeRaw: items,
    });
  const t = Number(target), valid = Number.isInteger(t) && t >= 10 && t <= 100;
  const start = () => send(items.map((x, j) => (j === i ? { ...x, enableGridCharge: true, soc: t } : x)), "start", `интервал ${span}: SOC ${t} %, заряд от сети да`);
  const stop = () => {
    // исходный интервал — из последнего успешного быстрого включения для этого же интервала
    const prev = log.find((l) => l.command === "tou" && l.request?.quick === "start" && l.request?.slot === i && l.order_status !== 500);
    const orig = Array.isArray(prev?.before) ? (prev!.before as unknown as TouItem[])[i] : undefined;
    const back = { ...slot, enableGridCharge: orig ? orig.enableGridCharge : false, soc: orig ? orig.soc : slot.soc };
    send(items.map((x, j) => (j === i ? back : x)), "stop", `интервал ${span}: SOC ${v(back.soc)} %, заряд от сети ${back.enableGridCharge ? "да" : "нет"}`);
  };
  return (
    <article className="ds-card ds-quick">
      <h3><BatteryCharging size={16} /> Зарядка от сети</h3>
      <p className="muted">
        Сейчас интервал TOU <b>{span}</b>: {charging ? <>заряд от сети <b>включён</b>, до SOC {v(slot.soc)} %</> : <>заряд от сети выключен, SOC {v(slot.soc)} %</>}.
        {!touOn && " Расписание TOU выключено — сначала включите его ниже."}
      </p>
      {admin && touOn && (
        <div className="ds-inline">
          {!charging || slot.soc !== t ? (
            <>
              <span>Заряжать до</span>
              <input type="number" min={10} max={100} value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Цель SOC" />
              <span className="muted">%</span>
              <button className="btn primary" disabled={!valid} onClick={start}><BatteryCharging size={15} /> Зарядить от сети</button>
            </>
          ) : null}
          {charging && <button className="btn" onClick={stop}>Остановить</button>}
        </div>
      )}
      <p className="muted ds-note">Зарядка идёт до конца интервала ({slotEnd(items, i)}) или до цели SOC; скорость — «ток заряда от сети» инвертора.</p>
    </article>
  );
}
function TouTable({ items, admin, onSave }: { items: TouItem[]; admin: boolean; onSave: (items: TouItem[]) => void }) {
  const human = (list: TouItem[]) => list.map((x) => ({ ...x, time: toHuman(x.time) }));
  const [rows, setRows] = useState<TouItem[]>(human(items));
  const [edit, setEdit] = useState(false);
  useEffect(() => setRows(human(items)), [items]);
  if (!items.length) return <p className="muted">Deye не передал интервалы расписания.</p>;
  const upd = (i: number, patch: Partial<TouItem>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const validTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  const ok = rows.every((r) => validTime(r.time) && r.power >= 0 && (r.soc == null || (r.soc >= 0 && r.soc <= 100)));
  return (
    <>
      <div className="ds-tou">
        <div className="ds-tou-row head"><span>Начало</span><span>Мощность, Вт</span><span>SOC, %</span><span>Заряд от сети</span><span>Генератор</span></div>
        {rows.map((r, i) => (
          <div className="ds-tou-row" key={i}>
            {edit ? (
              <>
                <input value={r.time} onChange={(e) => upd(i, { time: e.target.value })} aria-label="Начало интервала" />
                <input type="number" value={r.power} onChange={(e) => upd(i, { power: Number(e.target.value) })} aria-label="Мощность" />
                <input type="number" value={r.soc ?? ""} onChange={(e) => upd(i, { soc: e.target.value === "" ? null : Number(e.target.value) })} aria-label="SOC" />
                <input type="checkbox" checked={r.enableGridCharge} onChange={(e) => upd(i, { enableGridCharge: e.target.checked })} aria-label="Заряд от сети" />
                <input type="checkbox" checked={r.enableGeneration} onChange={(e) => upd(i, { enableGeneration: e.target.checked })} aria-label="Генератор" />
              </>
            ) : (
              <>
                <span>{r.time}</span><span>{r.power}</span><span>{v(r.soc)}</span><span>{r.enableGridCharge ? "да" : "нет"}</span><span>{r.enableGeneration ? "да" : "нет"}</span>
              </>
            )}
          </div>
        ))}
      </div>
      {admin && (
        <div className="ds-actions">
          {edit ? (
            <>
              <button className="btn" onClick={() => { setRows(human(items)); setEdit(false); }}>Отмена</button>
              <button className="btn primary" disabled={!ok} onClick={() => { onSave(rows.map((x) => ({ ...x, time: toDeye(x.time) }))); setEdit(false); }}>Далее</button>
            </>
          ) : <button className="btn" onClick={() => setEdit(true)}><Pencil size={14} /> Изменить расписание</button>}
        </div>
      )}
    </>
  );
}
