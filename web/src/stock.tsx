import { useState } from "react";
import { Plus, ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { api, useList, cache, fmtNumber } from "./core";
import { Empty, Failure, Loading, PageHead, Modal } from "./ui";
import "./stock.css";

type Item = { id:number; sku:string; name:string; category:string; unit:string; qty:number; min_qty:number; buy_price:number; sell_price:number; location:string; archived:boolean };
type Move = { id:number; item_name:string; sku:string; kind:string; qty_delta:number; qty_after:number; reason:string; note:string; user_name:string; created_at:string };
const money = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

export default function Stock() {
  const [tab,setTab]=useState<"items"|"moves">("items"), [q,setQ]=useState(""), [operation,setOperation]=useState<"item"|"in"|"out"|"adjust"|null>(null);
  const items=useList<Item[]>(`/crm/stock/items?q=${encodeURIComponent(q)}`), moves=useList<Move[]>("/crm/stock/movements",tab==="moves");
  const refresh=()=>{void cache.invalidateQueries({queryKey:[`/crm/stock/items?q=${encodeURIComponent(q)}`]});void cache.invalidateQueries({queryKey:["/crm/stock/movements"]});};
  return (
    <section className="page stock-page">
      <PageHead
        title="Склад"
        subtitle="Остатки и движения"
        action={
          <div className="stock-actions">
            <button className="btn" onClick={() => setOperation("in")}>
              <ArrowDownToLine size={16} /> Приход
            </button>
            <button className="btn" onClick={() => setOperation("out")}>
              <ArrowUpFromLine size={16} /> Списание
            </button>
            <button
              className="btn primary"
              onClick={() => setOperation("item")}
            >
              <Plus size={16} /> Новая позиция
            </button>
          </div>
        }
      />
      <div className="stock-tabs">
        <button
          aria-pressed={tab === "items"}
          className={tab === "items" ? "active" : ""}
          onClick={() => setTab("items")}
        >
          Остатки
        </button>
        <button
          aria-pressed={tab === "moves"}
          className={tab === "moves" ? "active" : ""}
          onClick={() => setTab("moves")}
        >
          Движения
        </button>
      </div>
      {tab === "items" ? (
        <>
          <label className="stock-search">
            Поиск по названию или артикулу
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Например, кабель PV"
            />
          </label>
          {items.isLoading ? (
            <Loading />
          ) : items.error ? (
            <Failure
              message="Не удалось загрузить склад."
              retry={() => void items.refetch()}
            />
          ) : items.data?.length ? (
            <div className="stock-table-wrap">
              <table className="stock-table">
                <thead>
                  <tr>
                    <th>Название / артикул</th>
                    <th>Остаток</th>
                    <th>Мин.</th>
                    <th>Закупка</th>
                    <th>Продажа</th>
                    <th>Стоимость</th>
                    <th>Место</th>
                  </tr>
                </thead>
                <tbody>
                  {items.data.map((i) => (
                    <tr key={i.id}>
                      <td data-label="Название / артикул">
                        <div>
                          <strong>{i.name}</strong>
                          <small>
                            {i.sku}
                            {i.category ? ` · ${i.category}` : ""}
                          </small>
                        </div>
                      </td>
                      <td data-label="Остаток">
                        <div>
                          {fmtNumber(i.qty, 3)} {i.unit}
                          <small>
                            {i.qty <= 0
                              ? "Нет в наличии"
                              : i.qty <= i.min_qty
                                ? "Заканчивается"
                                : "В норме"}
                          </small>
                        </div>
                      </td>
                      <td data-label="Мин.">
                        <div>{fmtNumber(i.min_qty, 3)}</div>
                      </td>
                      <td data-label="Закупка">
                        <div>{money.format(i.buy_price)} сом</div>
                      </td>
                      <td data-label="Продажа">
                        <div>{money.format(i.sell_price)} сом</div>
                      </td>
                      <td data-label="Стоимость">
                        <div>{money.format(i.qty * i.buy_price)} сом</div>
                      </td>
                      <td data-label="Место">
                        <div>{i.location || "—"}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>Склад пока пуст. Добавьте первую позицию.</Empty>
          )}
        </>
      ) : moves.isLoading ? (
        <Loading />
      ) : moves.error ? (
        <Failure
          message="Не удалось загрузить движения."
          retry={() => void moves.refetch()}
        />
      ) : moves.data?.length ? (
        <div className="stock-table-wrap">
          <table className="stock-table">
            <thead>
              <tr>
                <th>Дата</th>
                <th>Позиция</th>
                <th>Тип</th>
                <th>Изменение</th>
                <th>Остаток</th>
                <th>Кто</th>
                <th>Основание</th>
              </tr>
            </thead>
            <tbody>
              {moves.data.map((m) => (
                <tr key={m.id}>
                  <td data-label="Дата">
                    <div>{new Date(m.created_at).toLocaleString("ru-RU")}</div>
                  </td>
                  <td data-label="Позиция">
                    <div>
                      {m.item_name}
                      <small>{m.sku}</small>
                    </div>
                  </td>
                  <td data-label="Тип">
                    <div>
                      {m.kind === "in"
                        ? "Приход"
                        : m.kind === "out"
                          ? "Списание"
                          : "Пересчёт"}
                    </div>
                  </td>
                  <td data-label="Изменение">
                    <div>
                      {m.qty_delta > 0 ? "+" : ""}
                      {fmtNumber(m.qty_delta, 3)}
                    </div>
                  </td>
                  <td data-label="Остаток">
                    <div>{fmtNumber(m.qty_after, 3)}</div>
                  </td>
                  <td data-label="Кто">
                    <div>{m.user_name}</div>
                  </td>
                  <td data-label="Основание">
                    <div>
                      {m.reason}
                      {m.note && <small>{m.note}</small>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Движений пока нет.</Empty>
      )}
      {operation && (
        <Operation
          kind={operation}
          items={items.data ?? []}
          close={() => setOperation(null)}
          done={() => {
            setOperation(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}

function Operation({kind,items,close,done}:{kind:"item"|"in"|"out"|"adjust";items:Item[];close:()=>void;done:()=>void}) {
  const [error,setError]=useState(""), [busy,setBusy]=useState(false);
  async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError("");const f=new FormData(e.currentTarget);try{if(kind==="item")await api("/crm/stock/items",{method:"POST",body:JSON.stringify({sku:f.get("sku"),name:f.get("name"),category:f.get("category"),unit:f.get("unit")||"шт",min_qty:Number(f.get("min_qty")||0),buy_price:Number(f.get("buy_price")||0),sell_price:Number(f.get("sell_price")||0),location:f.get("location")})});else await api("/crm/stock/movements",{method:"POST",body:JSON.stringify({item_id:Number(f.get("item_id")),kind,quantity:Number(f.get("quantity")),reason:f.get("reason"),note:f.get("note"),unit_price:f.get("unit_price")?Number(f.get("unit_price")):null})});done()}catch(err){setError(err instanceof Error?err.message:"Не удалось сохранить.")}finally{setBusy(false)}}
  return <Modal title={kind==="item"?"Новая позиция":kind==="in"?"Приход":kind==="out"?"Списание":"Пересчёт"} open onClose={close}><form className="stock-form" onSubmit={submit}>{kind==="item"?<><input name="name" placeholder="Название" required/><input name="sku" placeholder="Артикул" required/><input name="category" placeholder="Категория"/><input name="unit" placeholder="Единица измерения" defaultValue="шт"/><input name="min_qty" type="number" min="0" step="0.001" placeholder="Минимальный остаток"/><input name="buy_price" type="number" min="0" step="0.01" placeholder="Закупка, сом"/><input name="sell_price" type="number" min="0" step="0.01" placeholder="Продажа, сом"/><input name="location" placeholder="Место хранения"/></>:<><select name="item_id" required defaultValue=""><option value="" disabled>Выберите позицию</option>{items.map(i=><option key={i.id} value={i.id}>{i.name} · {i.sku} ({fmtNumber(i.qty,3)} {i.unit})</option>)}</select><input name="quantity" type="number" min="0.001" step="0.001" placeholder={kind==="adjust"?"Фактическое количество":"Количество"} required/>{kind==="in"&&<input name="unit_price" type="number" min="0" step="0.01" placeholder="Закупочная цена, сом"/>}<input name="reason" placeholder="Основание" required/><textarea name="note" placeholder="Комментарий"/></>}{error&&<p className="stock-error">{error}</p>}<button className="btn primary" disabled={busy}>{busy?"Сохранение…":"Сохранить"}</button></form></Modal>;
}
