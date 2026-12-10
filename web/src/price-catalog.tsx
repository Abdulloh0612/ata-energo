import { useEffect, useRef, useState, type FormEvent } from "react";
import { BatteryCharging, ChevronRight, Layers3, LockKeyhole, LogOut, Search, SlidersHorizontal, Sun, X, Zap } from "lucide-react";
import { cache, login, logout, useAuth, useList, type Me } from "./core";
import { PriceDetails } from "./price-details";
import PriceEditor from "./price-editor";
import { number, som, phases, type PriceRecord } from "./price-offer";
import "./price-catalog.css";

const listPath = "/price-offers";
const categories = [{value:"all", label:"Все комплекты"}, {value:"pv", label:"С PV"}, {value:"no-pv", label:"Без PV"}] as const;
type Category = typeof categories[number]["value"];
const matches = (r: PriceRecord, category: Category) => category === "all" || r.offer.pv === (category === "pv");

function AdminLogin({close}: {close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true); setError("");
    try {
      await login(String(form.get("username")).trim(), String(form.get("password")));
      if (cache.getQueryData<Me>(["/me"])?.role === "admin") close();
      else setError("Для редактирования нужна учётная запись администратора.");
    } catch (err) { setError(err instanceof Error ? err.message : "Не удалось войти."); }
    finally { setBusy(false); }
  }
  return <dialog ref={dialog} onClose={close} className="pc-dialog" aria-labelledby="pc-login-title">
    <div className="pc-dialog-head"><h2 id="pc-login-title">Вход администратора</h2><button className="pc-icon" type="button" onClick={close} aria-label="Закрыть"><X size={20}/></button></div>
    <form onSubmit={submit}><label>Логин<input name="username" autoComplete="username" required autoCapitalize="none"/></label>
      <label>Пароль<input name="password" autoComplete="current-password" type="password" required/></label>
      {error && <p className="pc-error" role="alert">{error}</p>}
      <button className="pc-button pc-primary" disabled={busy}>{busy ? "Вход…" : "Войти"}</button>
    </form>
  </dialog>;
}

function Tile({record}: {record: PriceRecord}) {
  const o = record.offer;
  const panels = o.equipment.find(line => line.kind.toLowerCase().includes("панел"));
  const inverter = o.equipment.find(line => line.kind.toLowerCase() === "инвертор");
  return <a className={"pc-tile " + (o.pv ? "pc-pv" : "")} href={"#"+record.id}>
    <div className="pc-tile-top"><span className="pc-tile-icon">{o.pv ? <Sun/> : <BatteryCharging/>}</span>
      <span className="pc-category">{o.pv ? "С PV" : "Без PV"}</span></div>
    <h3>{o.title}</h3><ChevronRight className="pc-mobile-chevron" size={19}/>
    <div className="pc-tile-facts"><span><Zap/>{phases(o.phases)}</span><span><Layers3/>{panels ? panels.quantity.replace(/\s*шт.*/, " панелей") : "Без панелей"}</span></div>
    <p className="pc-model">{inverter?.model || o.description}</p>
    <div className="pc-tile-foot"><div><span>С установкой</span><strong>{som(o.total)}</strong></div><ChevronRight size={19}/></div>
  </a>;
}

export default function PriceCatalog() {
  const records = useList<PriceRecord[]>(listPath);
  const signedIn = useAuth(s => !!s.access);
  const me = useList<Me>("/me", signedIn);
  const admin = signedIn && me.data?.role === "admin";
  const [authOpen, setAuthOpen] = useState(false);
  const [slug, setSlug] = useState(() => location.hash.slice(1));
  const [editing, setEditing] = useState<PriceRecord | null>(null);
  const [notice, setNotice] = useState("");
  const [category, setCategory] = useState<Category>("all"), [kw, setKW] = useState(""), [phase, setPhase] = useState(""), [query, setQuery] = useState("");
  useEffect(() => {
    function navigate() { setSlug(location.hash.slice(1)); setEditing(null); setNotice(""); window.scrollTo(0,0); }
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  const all = records.data ?? [];
  const active = all.find(r => r.id === slug);
  useEffect(() => {
    document.title = (active?.offer.title || "Каталог комплектов") + " — Ата Энерго";
  }, [active?.offer.title]);
  const powers = [...new Set(all.map(r => r.offer.kw))].sort((a,b)=>a-b);
  const search = query.trim().toLocaleLowerCase("ru").replace(/,/g,".");
  const filtered = all.filter(r => matches(r,category) && (!kw || r.offer.kw === Number(kw)) && (!phase || r.offer.phases === Number(phase))
    && (!search || [r.offer.title,r.offer.description,...r.offer.equipment.flatMap(row => [row.kind,row.model])].join(" ").toLocaleLowerCase("ru").replace(/,/g,".").includes(search)))
    .sort((a,b)=>a.offer.kw-b.offer.kw || Number(b.offer.pv)-Number(a.offer.pv) || a.offer.total-b.offer.total);
  const reset = () => {setQuery(""); setCategory("all"); setKW(""); setPhase("");};
  function saved(r: PriceRecord) {
    cache.setQueryData<PriceRecord[]>([listPath], prev => prev?.map(item => item.id===r.id ? r : item));
    setEditing(null); setNotice("Изменения сохранены."); window.scrollTo(0,0);
  }
  return <div className="pc" data-theme="solar">
    <header className="pc-nav"><div className="pc-wrap">
      <a href="/prices" aria-label="Ата Энерго — каталог"><img alt="Ата Энерго" src="/brand/logo.png" width="144" height="39"/></a>
      {admin ? <button className="pc-button" onClick={() => {logout();setEditing(null);}}><LogOut size={16}/>Выйти</button> :
        <button className="pc-button" onClick={() => setAuthOpen(true)}><LockKeyhole size={16}/>Администратор</button>}
    </div></header>
    <main className="pc-wrap pc-main">
      {!slug && <>
        <section className="pc-hero"><div><p>Прайс-лист Ата Энерго</p><h1>Комплекты солнечных станций</h1></div></section>
        <div className="pc-list-head"><h2>Каталог комплектов</h2><label className="pc-search"><Search size={18}/><input type="search" aria-label="Поиск по названию или модели" placeholder="Название или модель" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
        <div className="pc-tools"><div className="pc-tabs" aria-label="Наличие солнечных панелей">{categories.map(c=>
          <button key={c.value} aria-pressed={category===c.value} onClick={()=>setCategory(c.value)}>{c.label}<span>{all.filter(r=>matches(r,c.value)).length}</span></button>)}</div>
          <div className="pc-selects"><SlidersHorizontal size={17} aria-hidden="true"/><select aria-label="Мощность" value={kw} onChange={e=>setKW(e.target.value)}><option value="">Любая мощность</option>{powers.map(k=><option value={k} key={k}>{number.format(k)} кВт</option>)}</select>
          <select aria-label="Фазы" value={phase} onChange={e=>setPhase(e.target.value)}><option value="">Все фазы</option><option value="1">1 фаза</option><option value="3">3 фазы</option></select></div>
        </div>
      </>}
      {slug && <div className="pc-crumb"><a href="#">Каталог комплектов</a><ChevronRight size={15}/><span>{editing ? "Редактирование" : "Комплект"}</span></div>}
      {notice && <p role="status" className="pc-notice">{notice}</p>}
      {records.isPending ? <p className="pc-state">Загрузка предложений…</p> :
        records.isError ? <div className="pc-state" role="alert"><p>Не удалось загрузить прайс-лист.</p><button className="pc-button" onClick={()=>void records.refetch()}>Повторить</button></div> :
        slug ? (active ? (editing && admin ? <PriceEditor key={editing.id + "-" + editing.revision} record={editing} saved={saved} cancel={()=>setEditing(null)} reload={async()=>{
          const result = await records.refetch({throwOnError:true});
          setEditing(result.data?.find(x=>x.id===slug) ?? null);
        }}/> : <PriceDetails record={active} admin={admin} onEdit={()=>{setNotice("");setEditing(structuredClone(active));window.scrollTo(0,0);}}/>) :
        <div className="pc-state">Комплект не найден. <a href="#">К каталогу</a></div>) :
        <><div className="pc-results"><span role="status">Найдено комплектов: {filtered.length}</span>{(query || kw || phase || category!=="all") && <button onClick={reset}>Сбросить фильтры</button>}</div>
        {filtered.length ? <div className="pc-grid">{filtered.map(r=><Tile key={r.id} record={r}/>)}</div> :
          <div className="pc-state"><h3>Комплекты не найдены</h3><p>Измените поиск или фильтры.</p></div>}</>}
    </main>
    {authOpen && <AdminLogin close={()=>setAuthOpen(false)}/>}
  </div>;
}
