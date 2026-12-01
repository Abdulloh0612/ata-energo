import { PiggyBank, Sun, Zap } from "lucide-react";
import { relative, useList } from "./core";
import { CardHead, Empty, Loading } from "./ui";
import { MiniFlow, type Live } from "./site-tiles";
import "./my-energy.css";

// Кабинет клиента: потоки энергии станций, выработка по периодам и экономия в сомах
// (выработка солнца × тариф, который задаёт администратор). Данные — /my/overview.

type Periods = { today_kwh: number; week_kwh: number; month_kwh: number; year_kwh: number; total_kwh: number };
type Overview = {
  sites: { id: string; name: string; provider: string; live: Live | null; energy: Periods | null }[];
  energy?: Periods;
  savings?: { today: number; week: number; month: number; year: number; total: number };
  tariff?: { som_per_kwh: number; name?: string };
};

const kwh = (v: number) =>
  Math.abs(v) >= 1000
    ? { n: (v / 1000).toLocaleString("ru-RU", { maximumFractionDigits: 2 }), u: "МВт·ч" }
    : { n: v.toLocaleString("ru-RU", { maximumFractionDigits: 1 }), u: "кВт·ч" };
const som = (v: number) => v.toLocaleString("ru-RU", { maximumFractionDigits: 0 });
const ts = (v: string) => (/^\d{9,}(\.\d+)?$/.test(v) ? new Date(Number(v) * 1000).toISOString() : v);
const PERIODS: [keyof Periods, string, "today" | "week" | "month" | "year" | "total"][] = [
  ["today_kwh", "Сегодня", "today"],
  ["week_kwh", "Неделя", "week"],
  ["month_kwh", "Месяц", "month"],
  ["year_kwh", "Год", "year"],
  ["total_kwh", "За всё время", "total"],
];

export function MyEnergy() {
  const q = useList<Overview>("/my/overview", true, 60000);
  if (q.isPending) return <Loading />;
  const d = q.data;
  if (!d?.sites.length) return null;
  const pvNow = d.sites.reduce((s, x) => s + (x.live?.pv_w ?? 0), 0);
  return (
    <>
      <div className="portal-power my-now">
        <Sun size={30} />
        <span>Сейчас вырабатывается</span>
        <strong>
          {(pvNow / 1000).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} <small>кВт</small>
        </strong>
        {d.savings && (
          <p className="my-saved-line">
            <PiggyBank size={16} /> Сэкономлено за всё время: <b>{som(d.savings.total)} сом</b>
          </p>
        )}
      </div>

      {d.sites.map((s) => (
        <section className="card my-site" key={s.id}>
          <CardHead title={s.name} />
          {s.live && !s.live.error ? (
            <div className="my-flow">
              <MiniFlow live={s.live} on />
              <small className="muted">
                {s.live.soc != null && <>Батарея {Math.round(s.live.soc)} % · </>}
                обновлено {relative(ts(s.live.updated_at))}
              </small>
            </div>
          ) : (
            <Empty>Станция сейчас не передаёт данные</Empty>
          )}
        </section>
      ))}

      {d.energy && (
        <section className="card">
          <CardHead title="Выработка солнечной энергии" />
          <div className="my-grid">
            {PERIODS.map(([k, label]) => {
              const v = kwh(d.energy![k]);
              return (
                <div className={"my-cell" + (k === "total_kwh" ? " all" : "")} key={k}>
                  <span>{label}</span>
                  <strong>
                    {v.n} <small>{v.u}</small>
                  </strong>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="card">
        <CardHead title="Сэкономлено" />
        {d.savings ? (
          <>
            <div className="my-grid">
              {PERIODS.map(([k, label, s]) => (
                <div className={"my-cell money" + (s === "total" ? " all" : "")} key={k}>
                  <span>{label}</span>
                  <strong>
                    {som(d.savings![s])} <small>сом</small>
                  </strong>
                </div>
              ))}
            </div>
            <p className="muted my-note">
              <Zap size={13} /> Энергия солнца, которую не пришлось покупать из сети, по тарифу
              {d.tariff?.name ? " «" + d.tariff.name + "»" : ""}: {d.tariff?.som_per_kwh.toLocaleString("ru-RU", { minimumFractionDigits: 2 })} сом за кВт·ч.
            </p>
          </>
        ) : (
          <p className="muted">Расчёт экономии появится, когда администратор укажет тариф на электроэнергию.</p>
        )}
      </section>
    </>
  );
}
