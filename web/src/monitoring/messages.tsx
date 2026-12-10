import { useLayoutEffect, useRef, useState } from "react";
import { CheckCheck, Check, Send } from "lucide-react";
import "./messages.css";

// Лента и поле ввода чата без привязки к API: общие для кабинета клиента и CRM.
export type ChatMessage = {
  id: number;
  client_id: number;
  from_client: boolean;
  author_name: string;
  body: string;
  via: string;
  created_at: string;
  read_at: string | null;
};

function dayTitle(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Сегодня";
  if (d.toDateString() === y.toDateString()) return "Вчера";
  return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
}

/** Лента сообщений, общая для кабинета и CRM. mine — сообщение «моей» стороны. */
export function MessageList({
  messages,
  mine,
  onEarlier,
  hasEarlier,
  emptyText,
}: {
  messages: ChatMessage[];
  mine: (m: ChatMessage) => boolean;
  onEarlier?: () => void;
  hasEarlier?: boolean;
  emptyText: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const last = messages.at(-1)?.id;
  const prevLast = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    // прокрутка вниз только при новом последнем сообщении, не при подгрузке старых
    if (last !== prevLast.current && box.current)
      box.current.scrollTop = box.current.scrollHeight;
    prevLast.current = last;
  }, [last]);
  let day = "";
  return (
    <div className="msgs" ref={box} aria-live="polite">
      {hasEarlier && (
        <button type="button" className="earlier" onClick={onEarlier}>
          Показать более ранние
        </button>
      )}
      {!messages.length && <p className="msgs-empty">{emptyText}</p>}
      {messages.map((m) => {
        const title = dayTitle(m.created_at);
        const sep = title !== day;
        day = title;
        const own = mine(m);
        return (
          <div key={m.id}>
            {sep && <div className="msgs-day">{title}</div>}
            <div className={"msg " + (own ? "own" : "other")}>
              {!own && <div className="msg-author">{m.author_name || "Поддержка"}</div>}
              <div className="msg-body">{m.body}</div>
              <div className="msg-meta">
                {new Date(m.created_at).toLocaleTimeString("ru-RU", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {own &&
                  (m.read_at ? (
                    <CheckCheck size={14} aria-label="Прочитано" />
                  ) : (
                    <Check size={14} aria-label="Доставлено" />
                  ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Composer({
  onSend,
  placeholder,
  autoFocus,
}: {
  onSend: (text: string) => Promise<void>;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  async function submit() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSend(body);
      setText("");
      area.current?.focus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отправить");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {error && <p className="form-error" role="alert">{error}</p>}
      <textarea
        ref={area}
        rows={1}
        autoFocus={autoFocus}
        value={text}
        maxLength={4000}
        placeholder={placeholder}
        aria-label="Сообщение"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <button className="send" disabled={busy || !text.trim()} aria-label="Отправить">
        <Send size={18} />
      </button>
    </form>
  );
}

