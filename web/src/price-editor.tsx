import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, ApiError } from "./core";
import { equipmentLabels, extraLabels, workLabels, type PriceOffer, type PriceRecord } from "./price-offer";

function Lines<T extends object>({ heading, labels, rows, blank, onChange }: {
  heading: string; labels: Record<keyof T, string>; rows: T[]; blank: T; onChange: (rows: T[]) => void;
}) {
  const keys = Object.keys(labels) as (keyof T)[];
  return <fieldset className="pc-fieldset"><legend>{heading}</legend>
    {rows.map((row, i) => <div className="pc-edit-row" key={i}>
      {keys.map(key => <label key={String(key)}>{labels[key]}
        <input value={String(row[key])} required={!["spec","model","description"].includes(String(key))}
          onChange={e => onChange(rows.map((r, j) => j === i ? {...r, [key]: e.target.value} : r))}/>
      </label>)}
      <button className="pc-icon" type="button" aria-label={"Убрать строку " + (i+1) + ", " + heading} onClick={() => onChange(rows.filter((_, j) => i !== j))}><Trash2 size={17}/></button>
    </div>)}
    <button type="button" className="pc-button" onClick={() => onChange([...rows, {...blank}])}><Plus size={16}/>Добавить строку</button>
  </fieldset>;
}

const totals = {
  equipmentTotal: "Оборудование, сом", installationTotal: "Установка, сом", total: "Цена с установкой, сом",
  equipmentUSD: "Оборудование, USD", totalUSD: "Цена с установкой, USD",
} as const;

export default function PriceEditor({record, saved, cancel, reload}: {record: PriceRecord; saved: (r: PriceRecord) => void; cancel: () => void; reload: () => Promise<void>}) {
  const [draft, setDraft] = useState<PriceOffer>(() => structuredClone(record.offer));
  const [error, setError] = useState(""), [conflict, setConflict] = useState(false), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || conflict) return;
    const fields = new FormData(e.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? "").trim();
    const offer = {...draft, title: value("title"), description: value("description"), terms: value("terms"),
      kw: Number(value("kw")), phases: Number(value("phases")), pv: value("pv")==="yes"};
    for (const key of Object.keys(totals) as (keyof typeof totals)[]) offer[key] = Number(value(key));
    if (!offer.equipment.length) { setError("Добавьте хотя бы одну позицию оборудования."); return; }
    setBusy(true); setError("");
    try {
      const result = await api<PriceRecord>("/price-offers/" + record.id, {method:"PUT", body: JSON.stringify({revision:record.revision, offer})});
      saved(result);
    } catch (err) {
      setConflict(err instanceof ApiError && err.status===409);
      setError(err instanceof Error ? err.message : "Не удалось сохранить.");
    } finally { setBusy(false); }
  }
  async function latest() {
    setBusy(true);
    try { await reload(); } catch { setError("Не удалось загрузить актуальную версию. Повторите попытку."); }
    finally { setBusy(false); }
  }
  return <form className="pc-editor" onSubmit={submit}>
    <h1>Редактирование комплекта</h1>
    <fieldset disabled={busy} className="pc-edit-body">
      <fieldset className="pc-fieldset"><legend>Карточка комплекта</legend>
        <label>Название<input name="title" required defaultValue={draft.title}/></label>
        <label>Описание<textarea name="description" defaultValue={draft.description}/></label>
        <div className="pc-edit-fields">
          <label>Мощность, кВт<input name="kw" type="number" min="0.01" max="1000000" step="0.01" required defaultValue={draft.kw}/></label>
          <label>Солнечные панели<select name="pv" defaultValue={draft.pv ? "yes" : "no"}><option value="yes">С PV</option><option value="no">Без PV</option></select></label>
          <label>Количество фаз<select name="phases" defaultValue={draft.phases}><option value="1">1 фаза</option><option value="3">3 фазы</option></select></label>
        </div>
      </fieldset>
      <Lines heading="Оборудование" labels={equipmentLabels} rows={draft.equipment} blank={{kind:"",model:"",spec:"",quantity:"",unitPrice:"",amount:""}} onChange={equipment => setDraft({...draft,equipment})}/>
      <Lines heading="Дополнительно" labels={extraLabels} rows={draft.extras} blank={{name:"",price:""}} onChange={extras => setDraft({...draft,extras})}/>
      <Lines heading="Монтаж и настройка" labels={workLabels} rows={draft.installation} blank={{name:"",description:"",price:""}} onChange={installation => setDraft({...draft,installation})}/>
      <fieldset className="pc-fieldset"><legend>Итоги и условия</legend>
        <p>Итоги задаются отдельно. При изменении строк проверьте итоговые суммы предложения.</p>
        <div className="pc-edit-fields">{(Object.keys(totals) as (keyof typeof totals)[]).map(key =>
          <label key={key}>{totals[key]}<input name={key} type="number" min="0" max="1000000000000" step="0.01" required={!key.endsWith("USD")} defaultValue={draft[key] || (key.endsWith("USD") ? "" : 0)}/></label>)}</div>
        <label>Условия доставки и монтажа<textarea name="terms" rows={4} defaultValue={draft.terms}/></label>
      </fieldset>
      {error && <p role="alert" className="pc-error">{error}</p>}
      <div className="pc-actions">
        {conflict ? <button className="pc-button pc-primary" type="button" onClick={() => void latest()}>Открыть актуальную версию</button>
          : <button className="pc-button pc-primary">{busy ? "Сохранение…" : "Сохранить изменения"}</button>}
        <button className="pc-button" type="button" onClick={cancel}>Отмена</button>
      </div>
    </fieldset>
  </form>;
}
