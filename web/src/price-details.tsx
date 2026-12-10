import { FileDown, Pencil } from "lucide-react";
import { equipmentLabels, extraLabels, workLabels, number, som, phases, quoted, type PriceRecord } from "./price-offer";

function PriceTable<T extends object>({ title, rows, labels }: { title: string; rows: T[]; labels: Record<keyof T, string> }) {
  const keys = Object.keys(labels) as (keyof T)[];
  if (!rows.length) return null;
  return <section className="pc-section">
    <h2>{title}</h2>
    <table className="pc-table" aria-label={title}>
      <thead><tr>{keys.map(key => <th key={String(key)} scope="col">{labels[key]}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>{keys.map(key =>
        <td key={String(key)}><span className="pc-cell-label">{labels[key]}</span><span>{quoted(String(row[key])) || "—"}</span></td>
      )}</tr>)}</tbody>
    </table>
  </section>;
}

export function PriceDetails({ record, admin, onEdit }: {record: PriceRecord; admin: boolean; onEdit: () => void}) {
  const o = record.offer;
  return <article className="pc-detail">
    <div className="pc-detail-head">
      <div><div className="pc-meta">{o.pv ? "С панелями PV" : "Без панелей PV"} · {phases(o.phases)} · {number.format(o.kw)} кВт</div>
        <h1>{o.title}</h1><p>{o.description}</p></div>
      {admin && <button className="pc-button pc-primary" onClick={onEdit}><Pencil size={17}/>Редактировать</button>}
    </div>
    <div className="pc-totals">
      <div><span>Оборудование</span><strong>{som(o.equipmentTotal)}</strong>{o.equipmentUSD > 0 && <small>{number.format(o.equipmentUSD)} USD</small>}</div>
      <div><span>Установка</span><strong>{som(o.installationTotal)}</strong></div>
      <div><span>Цена с установкой</span><strong>{som(o.total)}</strong>{o.totalUSD > 0 && <small>{number.format(o.totalUSD)} USD</small>}</div>
    </div>
    <PriceTable title="Оборудование" rows={o.equipment} labels={equipmentLabels}/>
    <PriceTable title="Дополнительно" rows={o.extras} labels={extraLabels}/>
    <PriceTable title="Монтаж и настройка" rows={o.installation} labels={workLabels}/>
    <section className="pc-section"><h2>Условия предложения</h2><p className="pc-terms">{o.terms || "Условия не указаны."}</p>
      <a className="pc-button" href={"/price-documents/" + encodeURIComponent(record.id) + ".pdf"} target="_blank" rel="noreferrer"><FileDown size={18}/>Исходное предложение · PDF</a>
    </section>
  </article>;
}
