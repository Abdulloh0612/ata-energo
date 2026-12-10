import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { QueryClient, useQuery } from "@tanstack/react-query";
import type { ChatMessage } from "./messages";

// Сессия общая с CRM (тот же ключ localStorage и тот же домен): клиент, вошедший на основном сайте,
// попадает сюда уже авторизованным, и наоборот.
type Tokens = { access: string; refresh: string };
export const useAuth = create(
  persist((): Tokens => ({ access: "", refresh: "" }), {
    name: "ata-session",
    storage: createJSONStorage(() => localStorage),
  }),
);

export const cache = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 60000, refetchOnWindowFocus: true },
    mutations: { retry: false },
  },
});

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function parse<T>(r: Response): Promise<T> {
  const text = await r.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!r.ok) {
    const detail = (data as { detail?: string; message?: string } | null);
    throw new ApiError(
      detail?.detail ||
        detail?.message ||
        (r.status >= 500
          ? "Сервер временно недоступен. Попробуйте чуть позже."
          : "Запрос не выполнен (" + r.status + ")."),
      r.status,
    );
  }
  return data as T;
}

export function logout() {
  useAuth.setState({ access: "", refresh: "" });
  cache.clear();
}

export async function login(username: string, password: string) {
  const res = await parse<{ access: string; refresh: string }>(
    await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    }),
  );
  cache.clear();
  useAuth.setState({ access: res.access, refresh: res.refresh });
}

let refreshing: Promise<void> | undefined;
function refreshAccess() {
  if (refreshing) return refreshing;
  const token = useAuth.getState().refresh;
  refreshing = (async () => {
    const r = await fetch("/api/auth/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh: token }),
    });
    if (r.status === 401 || r.status === 400) {
      if (token === useAuth.getState().refresh) logout();
      throw new ApiError("Сеанс завершён. Войдите ещё раз.", 401);
    }
    const data = await parse<{ access: string; refresh?: string }>(r);
    if (token === useAuth.getState().refresh)
      useAuth.setState({ access: data.access, ...(data.refresh ? { refresh: data.refresh } : {}) });
  })().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = () =>
    fetch("/api" + path, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + useAuth.getState().access,
        ...init.headers,
      },
    });
  let r = await send();
  if (r.status === 401 && useAuth.getState().refresh) {
    await refreshAccess();
    r = await send();
  }
  if (r.status === 401) logout();
  return parse<T>(r);
}

export function useApi<T>(path: string | null, refetchInterval?: number) {
  return useQuery({
    queryKey: [path],
    queryFn: ({ signal }) => api<T>(path!, { signal }),
    enabled: !!path,
    refetchInterval,
  });
}

// ─── Типы ───────────────────────────────────────────────────────────────────

export type Me = {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  role: string;
  client_id: number | null;
  client: { id: number; name: string; phone: string; address: string } | null;
};
export type Flow = {
  pv: number | null;
  load: number | null;
  grid: number | null;
  battery: number | null;
  soc: number | null;
  /** Значения, восстановленные по балансу, а не измеренные. */
  estimated: ("pv" | "load" | "grid")[];
};
export type Energy = {
  production: number | null;
  consumption: number | null;
  purchased: number | null;
  feed_in: number | null;
  charge: number | null;
  discharge: number | null;
};
export type PowerPoint = {
  t: number;
  pv: number | null;
  load: number | null;
  grid: number | null;
  battery: number | null;
  soc: number | null;
};
export type DayPower = { date: string; points: PowerPoint[]; energy: Energy };
export type EnergyReport = {
  mode: "month" | "year" | "total";
  date: string;
  bars: (Energy & { label: string })[];
  total: Energy;
};
export type { ChatMessage };

// ─── Живые события (WebSocket) ──────────────────────────────────────────────

export type StreamEvent =
  | { type: "chat"; message: ChatMessage }
  | { type: "chat_read"; client_id: number; by_client: boolean }
  | { type: string };

/** Одно подключение на вкладку; при обрыве — переподключение с паузой до 30 с. */
export function useStream(onEvent: (e: StreamEvent) => void, enabled = true) {
  const token = useAuth((s) => s.access);
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });
  const [online, setOnline] = useState(true);
  useEffect(() => {
    if (!token || !enabled) return;
    let stop = false,
      retries = 0,
      timer = 0,
      ws: WebSocket | undefined;
    function connect() {
      if (stop) return;
      ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws/telemetry?token=" +
          encodeURIComponent(useAuth.getState().access),
      );
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data) as StreamEvent;
          if (msg.type === "hello") {
            // после обрыва могли пропустить сообщения — перечитываем
            if (retries) void cache.invalidateQueries();
            retries = 0;
            setOnline(true);
          }
          handler.current(msg);
        } catch {
          /* посторонний кадр */
        }
      };
      ws.onclose = async (e) => {
        if (stop) return;
        setOnline(false);
        if (e.code === 4003) return;
        if (e.code === 4001) {
          try {
            await refreshAccess();
          } catch {
            return;
          }
        }
        timer = window.setTimeout(connect, Math.min(30000, 1000 * 2 ** retries++));
      };
    }
    connect();
    // держим соединение живым через прокси
    const ping = window.setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" }));
    }, 45000);
    return () => {
      stop = true;
      clearTimeout(timer);
      clearInterval(ping);
      ws?.close();
    };
  }, [token, enabled]);
  return online;
}

// ─── Форматирование ─────────────────────────────────────────────────────────

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
export function num(v: number | null | undefined, digits = 1) {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  const f = digits === 2 ? nf2 : nf;
  return f.format(Math.abs(v) < 0.05 && digits < 2 ? 0 : v);
}
/** Вт → «1,2 кВт» или «350 Вт». */
export function watts(v: number | null | undefined) {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  return a >= 1000 ? nf2.format(a / 1000) + " кВт" : Math.round(a) + " Вт";
}
/** кВт·ч с переходом в МВт·ч. */
export function kwh(v: number | null | undefined) {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  return v >= 10000 ? nf2.format(v / 1000) + " МВт·ч" : nf.format(v) + " кВт·ч";
}
export function dateInZone(d: Date, zone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}
export function ago(t: Date | null) {
  if (!t) return "";
  const s = (Date.now() - t.getTime()) / 1000;
  if (s < 90) return "только что";
  if (s < 3600) return Math.round(s / 60) + " мин назад";
  if (s < 86400) return Math.round(s / 3600) + " ч назад";
  return t.toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}
