import { useCallback, useEffect, useState } from "react";
import { X, Headset } from "lucide-react";
import { api, ApiError } from "./api";
import { Composer, MessageList, type ChatMessage } from "./messages";

/** Держит ленту сообщений: первая загрузка, «более ранние», новые из WebSocket. */
export function useChat(base: string, enabled: boolean) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const list = await api<ChatMessage[]>(base + "?limit=50");
      setMessages(list);
      setHasEarlier(list.length === 50);
      setState("ready");
    } catch {
      setState("error");
    }
  }, [base, enabled]);
  useEffect(() => {
    setMessages([]);
    setState("loading");
    void load();
  }, [load]);
  const earlier = useCallback(async () => {
    const first = messages[0]?.id;
    if (!first) return;
    const list = await api<ChatMessage[]>(base + "?limit=50&before=" + first);
    setHasEarlier(list.length === 50);
    setMessages((m) => [...list, ...m]);
  }, [base, messages]);
  const add = useCallback((m: ChatMessage) => {
    setMessages((list) =>
      list.some((x) => x.id === m.id)
        ? list
        : [...list, m]
            .map((x) =>
              // ответ другой стороны означает, что она прочитала всё раньше
              x.from_client !== m.from_client && !x.read_at ? { ...x, read_at: m.created_at } : x,
            )
            .sort((a, b) => a.id - b.id),
    );
  }, []);
  const send = useCallback(
    async (body: string) => {
      const m = await api<ChatMessage>(base, {
        method: "POST",
        body: JSON.stringify({ body }),
      });
      add(m);
    },
    [base, add],
  );
  return { messages, hasEarlier, earlier, add, send, state, reload: load, setMessages };
}

export function ChatPanel({
  open,
  onClose,
  chat,
}: {
  open: boolean;
  onClose: () => void;
  chat: ReturnType<typeof useChat>;
}) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="drawer-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="drawer" role="dialog" aria-modal="true" aria-label="Чат с поддержкой">
        <header className="drawer-head">
          <span className="drawer-icon">
            <Headset size={20} />
          </span>
          <div>
            <b>Поддержка Ата Энерго</b>
            <small>Отвечаем в рабочее время, обычно в течение часа</small>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть чат">
            <X size={20} />
          </button>
        </header>
        {chat.state === "error" ? (
          <div className="msgs">
            <p className="msgs-empty">
              Не удалось загрузить переписку.{" "}
              <button className="link" onClick={() => void chat.reload()}>
                Повторить
              </button>
            </p>
          </div>
        ) : (
          <MessageList
            messages={chat.messages}
            mine={(m) => m.from_client}
            hasEarlier={chat.hasEarlier}
            onEarlier={() => void chat.earlier()}
            emptyText={
              chat.state === "loading"
                ? "Загружаем переписку…"
                : "Напишите, если что-то не так с оборудованием или есть вопрос по данным. Мы ответим здесь же."
            }
          />
        )}
        <Composer
          autoFocus
          placeholder="Ваше сообщение…"
          onSend={async (t) => {
            try {
              await chat.send(t);
            } catch (e) {
              throw e instanceof ApiError ? e : new Error("Нет связи с сервером");
            }
          }}
        />
      </section>
    </div>
  );
}
