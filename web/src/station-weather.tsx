import { useState } from "react";
import {
  Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow,
  CloudSun, Droplets, Moon, Sun, Wind,
} from "lucide-react";
import { useList } from "./core";
import { Failure, Loading, Modal } from "./ui";
import "./station-weather.css";

type Step = {
  time: string;
  temperature: number | null;
  humidity?: number;
  wind?: number;
  cloud?: number;
  rain?: number;
  symbol: string;
  period: number;
};
type Forecast = { updated: string; steps: Step[] };

export function useStationWeather(site: { id: string; latitude?: number | null; longitude?: number | null }) {
  const located = typeof site.latitude === "number" && Number.isFinite(site.latitude) &&
    typeof site.longitude === "number" && Number.isFinite(site.longitude) &&
    Math.abs(site.latitude) <= 90 && Math.abs(site.longitude) <= 180;
  const query = useList<Forecast>("/crm/sites/" + encodeURIComponent(site.id) + "/weather", located, 15 * 60_000);
  return { ...query, located };
}

function condition(step: Step) {
  const code = step.symbol;
  if (code.includes("thunder")) return { label: "Гроза", Icon: CloudLightning, tone: "storm", rank: 6 };
  if (code.includes("sleet")) return { label: "Дождь со снегом", Icon: CloudSnow, tone: "wet", rank: 5 };
  if (code.includes("snow")) return { label: "Снег", Icon: CloudSnow, tone: "wet", rank: 5 };
  if (code.includes("rain"))
    return code.startsWith("light") ? { label: "Слабый дождь", Icon: CloudDrizzle, tone: "wet", rank: 3 }
      : { label: "Дождь", Icon: CloudRain, tone: "wet", rank: 4 };
  if (code === "fog") return { label: "Туман", Icon: CloudFog, tone: "cloud", rank: 2 };
  if (code.startsWith("partlycloudy")) return { label: "Переменная облачность", Icon: CloudSun, tone: "sun", rank: 1 };
  if (code.startsWith("cloudy")) return { label: "Пасмурно", Icon: Cloud, tone: "cloud", rank: 2 };
  if (code.startsWith("clearsky") || code.startsWith("fair"))
    return { label: code.endsWith("_night") ? "Ясно" : "Солнечно", Icon: code.endsWith("_night") ? Moon : Sun, tone: "sun", rank: 0 };
  return { label: "Нет описания", Icon: Cloud, tone: "cloud", rank: -1 };
}

function temp(value: number | null) {
  return value == null ? "—" : String(Math.round(value)) + " °C";
}

function currentStep(forecast?: Forecast) {
  const now = Date.now();
  return forecast?.steps.find((item) => {
    const at = Date.parse(item.time);
    return at <= now && now < at + item.period * 3600_000;
  }) ?? forecast?.steps.find((item) => Date.parse(item.time) > now);
}

export function weatherSummary(weather: ReturnType<typeof useStationWeather>) {
  const current = currentStep(weather.data);
  if (current) {
    const { label, tone } = condition(current);
    return { temperature: temp(current.temperature), label, tone };
  }
  return {
    temperature: "",
    label: !weather.located ? "Нет координат" : weather.isPending ? "Загрузка…" : "Прогноз недоступен",
    tone: "cloud",
  };
}

export function WeatherDialog({ open, close, name, timezone, weather }: {
  open: boolean;
  close: () => void;
  name: string;
  timezone: string;
  weather: ReturnType<typeof useStationWeather>;
}) {
  const format = (options: Intl.DateTimeFormatOptions) => {
    try {
      return new Intl.DateTimeFormat("ru-RU", { ...options, timeZone: timezone });
    } catch {
      return new Intl.DateTimeFormat("ru-RU", { ...options, timeZone: "UTC" });
    }
  };
  const dayFormat = format({ weekday: "short", day: "numeric", month: "long" });
  const hourFormat = format({ hour: "2-digit", minute: "2-digit" });
  const dateTime = format({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const current = currentStep(weather.data);
  const present = current && condition(current);
  const now = Date.now();
  const steps = weather.data?.steps ?? [];
  const hours = steps.filter((item) => {
    const at = Date.parse(item.time);
    return item.period === 1 && at > now && at <= now + 24 * 3600_000;
  });
  const days = new Map<string, Step[]>();
  for (const item of steps) {
    const date = new Date(item.time);
    const at = date.getTime();
    if (at < now || at > now + 7 * 24 * 3600_000) continue;
    const day = dayFormat.format(date);
    const points = days.get(day) ?? [];
    points.push(item);
    days.set(day, points);
  }
  return (
    <Modal title="Погода на станции" open={open} onClose={close} className="station-weather-dialog">
      <div className="station-weather-content">
        <p className="muted">{name}</p>
        {!weather.located ? <p>Для прогноза нужны координаты объекта.</p> :
          weather.isPending ? <Loading /> :
          !current || !present ? <Failure message="Прогноз временно недоступен." retry={weather.refetch} /> : (
          <>
            <div className="weather-current">
              <present.Icon size={36} className={"weather-" + present.tone} aria-hidden="true" />
              <div><strong>{temp(current.temperature)}</strong><p>{present.label}</p></div>
              <div className="weather-facts">
                {current.humidity != null && <span><Droplets size={15} /> Влажность {Math.round(current.humidity)}%</span>}
                {current.wind != null && <span><Wind size={15} /> Ветер {current.wind.toLocaleString("ru-RU")} м/с</span>}
                {current.cloud != null && <span><Cloud size={15} /> Облачность {Math.round(current.cloud)}%</span>}
              </div>
            </div>
            {hours.length > 0 && (
              <section>
                <h3>Ближайшие 24 часа</h3>
                <ul className="weather-hours" tabIndex={0} aria-label="Почасовой прогноз">
                  {hours.map((item) => {
                    const { label, Icon, tone } = condition(item);
                    const date = new Date(item.time);
                    return (
                      <li key={item.time}>
                        <time dateTime={item.time} title={dateTime.format(date)}>{hourFormat.format(date)}</time>
                        <Icon size={22} className={"weather-" + tone} aria-hidden="true" />
                        <strong>{temp(item.temperature)}</strong>
                        <small>{label}</small>
                        {item.rain != null && item.rain > 0 && <small>{item.rain.toLocaleString("ru-RU")} мм</small>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {days.size > 0 && (
              <section>
                <h3>Прогноз по дням</h3>
                <ul className="weather-days">
                  {[...days].slice(0, 7).map(([day, points]) => {
                    const temperatures = points.flatMap((item) => item.temperature == null ? [] : [item.temperature]);
                    const representative = points.reduce((best, item) => condition(item).rank > condition(best).rank ? item : best, points[Math.floor(points.length / 2)]);
                    const { label, Icon, tone } = condition(representative);
                    return (
                      <li key={day}>
                        <span>{day}</span>
                        <span><Icon size={18} className={"weather-" + tone} aria-hidden="true" /> {label}</span>
                        <strong>{temperatures.length ? temp(Math.min(...temperatures)) + " / " + temp(Math.max(...temperatures)) : "—"}</strong>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </>
        )}
        <small className="weather-source">
          Прогноз на основе данных <a href="https://api.met.no/" target="_blank" rel="noreferrer">MET Norway</a>
          {weather.data?.updated && " · обновлён " + dateTime.format(new Date(weather.data.updated))}
        </small>
      </div>
    </Modal>
  );
}


export function WeatherButton({ site }: { site: { id: string; latitude?: number | null; longitude?: number | null; name: string; timezone: string } }) {
  const weather = useStationWeather(site);
  const [open, setOpen] = useState(false);
  const current = currentStep(weather.data);
  const Icon = current ? condition(current).Icon : Cloud;
  const summary = weatherSummary(weather);
  return (
    <>
      <button className="btn weather-inline" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon size={18} aria-hidden="true" />
        {summary.temperature && <strong>{summary.temperature}</strong>}
        <span>{summary.label}</span>
      </button>
      {open && <WeatherDialog name={site.name} timezone={site.timezone} weather={weather} open close={() => setOpen(false)} />}
    </>
  );
}
