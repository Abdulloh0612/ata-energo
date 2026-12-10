import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Mic, MicOff, Send, Volume2, VolumeX, X, Sparkles } from "lucide-react";
import { api, toast, useSession } from "./core";
import "./voice-agent.css";

// Голосовой ассистент диспетчерской на «Обзоре».
// Речь → текст делает браузер (Web Speech API, ru-RU), ответ читается вслух (speechSynthesis).
// Ассистент только предлагает изменения; команды на инвертор уходят после «Подтвердить» —
// по одной, со ждём результата заказа Deye перед следующей.

type Turn = { role: "user" | "assistant"; text: string };
type Proposal = {
  site_id: string;
  site_name: string;
  device_id: number;
  device_sn: string;
  command: string;
  params: Record<string, unknown>;
  before?: unknown;
  title: string;
  change: string;
};
type Card = Proposal & { state: "new" | "sending" | "done" | "failed" | "skipped"; note?: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Recognition: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

type VoiceAgentProps = {
  open?: boolean;
  onClose?: () => void;
  onChat?: () => void;
};

export function VoiceAgent({ open: controlledOpen, onClose, onChat }: VoiceAgentProps) {
  const { me } = useSession();
  const admin = me.role === "admin";
  const [localOpen, setOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speak, setSpeak] = useState(() => {
    try { return localStorage.getItem("ata-agent-speak") !== "0"; } catch { return true; }
  });
  const rec = useRef<{ stop: () => void } | null>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [turns, cards, busy]);
  useEffect(() => {
    try { localStorage.setItem("ata-agent-speak", speak ? "1" : "0"); } catch { /* приватный режим */ }
  }, [speak]);

  function say(t: string) {
    if (!speak || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t);
    u.lang = "ru-RU";
    window.speechSynthesis.speak(u);
  }

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const history = [...turns, { role: "user" as const, text: q }];
    setTurns(history);
    setText("");
    setBusy(true);
    try {
      const r = await api<{ reply: string; proposals: Proposal[] }>("/crm/agent/chat", {
        method: "POST",
        body: JSON.stringify({ history }),
      });
      const reply = r.reply || (r.proposals.length ? "Подготовил изменения, подтвердите." : "Готово.");
      setTurns((t) => [...t, { role: "assistant", text: reply }]);
      if (r.proposals.length) setCards(r.proposals.map((p) => ({ ...p, state: "new" })));
      say(reply);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Ассистент не ответил";
      setTurns((t) => [...t, { role: "assistant", text: msg }]);
    } finally {
      setBusy(false);
    }
  }

  function listen() {
    if (!Recognition) {
      toast("Браузер не умеет распознавать речь — откройте в Chrome или пишите текстом");
      return;
    }
    if (listening) {
      rec.current?.stop();
      return;
    }
    window.speechSynthesis?.cancel();
    const r = new Recognition();
    r.lang = "ru-RU";
    r.interimResults = true;
    r.continuous = false;
    let finalText = "";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onresult = (e: any) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      setText(finalText + interim);
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onerror = (e: any) => {
      if (e.error === "not-allowed") toast("Разрешите доступ к микрофону в браузере");
      else if (e.error !== "no-speech" && e.error !== "aborted") toast("Микрофон: " + e.error);
    };
    r.onend = () => {
      setListening(false);
      rec.current = null;
      if (finalText.trim()) void ask(finalText);
    };
    rec.current = r;
    setListening(true);
    r.start();
  }

  // Отправка подтверждённых карточек по очереди: следующая — только после ответа инвертора на предыдущую.
  async function confirmAll() {
    for (let i = 0; i < cards.length; i++) {
      if (cards[i].state !== "new") continue;
      const c = cards[i];
      const set = (patch: Partial<Card>) => setCards((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
      set({ state: "sending", note: "отправляем…" });
      const base = "/crm/sites/" + encodeURIComponent(c.site_id) + "/devices/" + c.device_id;
      try {
        const r = await api<{ order_id: number; success: boolean; pending?: boolean; msg: string }>(base + "/control/" + c.command, {
          method: "POST",
          body: JSON.stringify({ params: c.params, before: c.before ?? { value: c.change } }),
        });
        if (!r.order_id) {
          set({ state: r.pending ? "done" : "failed", note: r.msg || "Deye не принял команду" });
          if (!r.pending) break;
          continue;
        }
        let status = 0;
        for (let n = 0; n < 24; n++) {
          await new Promise((res) => setTimeout(res, 5000));
          try {
            status = (await api<{ status: number }>(base + "/orders/" + r.order_id)).status;
          } catch { /* повторим */ }
          if (status === 666 || status === 500 || status === 400) break;
          set({ note: "инвертор выполняет…" });
        }
        if (status === 666) set({ state: "done", note: "выполнено" });
        else {
          set({ state: "failed", note: status === 500 ? "инвертор отклонил команду" : "нет ответа инвертора — проверьте в журнале" });
          break;
        }
      } catch (e) {
        set({ state: "failed", note: e instanceof Error ? e.message : "ошибка отправки" });
        break;
      }
    }
    setCards((all) => {
      const ok = all.every((c) => c.state === "done" || c.state === "skipped");
      const msg = ok ? "Изменения применены." : "Не все изменения применились, смотрите карточки.";
      setTurns((t) => [...t, { role: "assistant", text: msg }]);
      say(msg);
      return all;
    });
  }

  const pending = cards.some((c) => c.state === "new");
  const sending = cards.some((c) => c.state === "sending");

  if (!open && controlledOpen !== undefined) return null;
  if (!open)
    return (
      <button className="va-fab" onClick={() => setOpen(true)} aria-label="Голосовой ассистент">
        <Mic size={22} />
      </button>
    );
  return (
    <section className="va-panel" aria-label="Голосовой ассистент">
      <header className="va-head">
        <Sparkles size={16} />
        <strong>Ассистент</strong>
        <span className="muted">голосом или текстом</span>
        <button className="va-icon" onClick={() => setSpeak((s) => !s)} aria-label={speak ? "Не читать ответы вслух" : "Читать ответы вслух"}>
          {speak ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        {onChat && <button className="btn" onClick={() => { rec.current?.stop(); onChat(); }}>Чат CRM</button>}
        <button className="va-icon" onClick={() => { rec.current?.stop(); onClose ? onClose() : setOpen(false); }} aria-label="Закрыть"><X size={16} /></button>
      </header>
      <div className="va-log" ref={log}>
        {!turns.length && (
          <p className="muted va-hint">
            Например: «Сколько сейчас заряд у Арчабешика?» или «Заряди Арчабешик от сети до 70 процентов, как на Алатоо».
            Изменения я только подготовлю — применяете их вы кнопкой «Подтвердить».
          </p>
        )}
        {turns.map((t, i) => (
          <div key={i} className={"va-msg " + t.role}>{t.text}</div>
        ))}
        {busy && <div className="va-msg assistant"><Loader2 size={14} className="va-spin" /> смотрю данные…</div>}
        {cards.length > 0 && (
          <div className="va-cards">
            {cards.map((c, i) => (
              <div key={i} className={"va-card " + c.state}>
                <div><b>{c.title}</b> <span className="muted">· {c.site_name} · инвертор {c.device_sn}</span></div>
                <div className="va-change">{c.change}</div>
                {c.note && <div className="va-note">{c.note}</div>}
              </div>
            ))}
            {pending && (
              admin ? (
                <div className="va-actions">
                  <button className="btn" disabled={sending} onClick={() => setCards((all) => all.map((c) => (c.state === "new" ? { ...c, state: "skipped", note: "отменено" } : c)))}>Отменить</button>
                  <button className="btn primary" disabled={sending} onClick={() => void confirmAll()}><Check size={15} /> Подтвердить</button>
                </div>
              ) : <p className="muted">Применить изменения может только администратор.</p>
            )}
          </div>
        )}
      </div>
      <form className="va-input" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
        <button type="button" className={"va-mic" + (listening ? " on" : "")} onClick={listen} aria-label={listening ? "Остановить запись" : "Сказать"}>
          {listening ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={listening ? "Слушаю…" : "Спросите или попросите"} disabled={busy} />
        <button type="submit" className="va-icon" disabled={busy || !text.trim()} aria-label="Отправить"><Send size={16} /></button>
      </form>
    </section>
  );
}
