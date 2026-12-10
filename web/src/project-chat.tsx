import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Volume2, VolumeX, X } from "lucide-react";
import { VoiceAgent } from "./voice-agent";
import { apiResponse, useAuth, useSession } from "./core";
import "./voice-agent.css";

type Turn = { role: "user" | "assistant"; text: string };
type Pending = {
  confirmation: string;
  name: string;
  args: Record<string, unknown>;
};
async function post(path: string, body: unknown) {
  const r = await apiResponse("/agent/" + path, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error(message(r.status));
  return r;
}
function message(status: number) {
  if (status === 402) return "Исчерпана квота OpenAI API. Проверьте баланс и лимиты проекта.";
  if (status === 429) return "Достигнут лимит запросов или токенов.";
  if (status === 403) return "Доступ запрещён или подтверждение истекло.";
  if (status === 503) return "Ассистент ещё не настроен.";
  return "Запрос не выполнен (" + status + ").";
}
export function ProjectChat() {
  const { me } = useSession();
  const hasInverters = me.role !== "user" && !me.role.startsWith("crm_");
  const [inverters, selectInverters] = useState(false);
  const [open, show] = useState(false),
    [text, edit] = useState("");
  const [history, setHistory] = useState<Turn[]>([]),
    [busy, loading] = useState(false);
  const [pending, propose] = useState<Pending>(),
    [expires, elevate] = useState(0);
  const [auth, challenge] = useState(false),
    [password, pass] = useState("");
  const [speak, voice] = useState(false),
    [recording, record] = useState(false);
  const [error, report] = useState("");
  const mic = useRef<MediaRecorder | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const unsubscribe = useAuth.subscribe((next, previous) => {
      if (next.access !== previous.access) {
        elevate(0);
        propose(undefined);
      }
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      if (mic.current?.state === "recording") mic.current.stop();
      window.speechSynthesis?.cancel();
    };
  }, []);
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(
      () => {
        elevate(0);
        propose(undefined);
      },
      Math.max(0, expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expires]);
  async function run(action: () => Promise<void>) {
    loading(true);
    report("");
    try {
      await action();
    } catch (e) {
      report(e instanceof Error ? e.message : "Ошибка");
    } finally {
      loading(false);
    }
  }
  async function ask(raw: string, spoken = false) {
    const q = raw.trim();
    if (!q) return;
    if (q === "/admin" || q === "/exit") {
      if (spoken) return report("Введите команду с клавиатуры.");
      edit("");
      if (q === "/admin") {
        await post("admin", {});
        challenge(true);
      } else await exit();
      return;
    }
    edit("");
    propose(undefined);
    const turns: Turn[] = [...history.slice(-14), { role: "user", text: q }];
    setHistory(turns);
    const r = await post("chat", { history: turns });
    if (!r.body) throw Error("Пустой ответ");
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "",
      reply = "";
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += chunk.value;
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const part = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (part.error) throw Error(part.error);
        if (part.confirmation) propose(part);
        if (typeof part.text === "string") {
          reply += part.text;
          setHistory([...turns, { role: "assistant", text: reply }]);
        }
      }
    }
    if (reply && speak && mounted.current && window.speechSynthesis) {
      const utterance = new SpeechSynthesisUtterance(reply);
      utterance.lang = /[а-яё]/i.test(reply) ? "ru-RU" : "en-US";
      window.speechSynthesis.speak(utterance);
    }
  }
  async function exit() {
    await post("exit", {});
    elevate(0);
    propose(undefined);
  }
  async function listen() {
    if (mic.current?.state === "recording") {
      mic.current.stop();
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (!mounted.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
    mic.current = recorder;
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const timer = setTimeout(() => {
      if (recorder.state === "recording") recorder.stop();
    }, 30000);
    recorder.onstop = () => {
      clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      record(false);
      if (!mounted.current) return;
      void run(async () => {
        const r = await apiResponse("/agent/transcribe", {
          method: "POST",
          headers: { "Content-Type": recorder.mimeType },
          body: new Blob(chunks),
        });
        if (!r.ok) throw Error(message(r.status));
        const transcript = (await r.json()).text;
        if (mounted.current) await ask(transcript, true);
      });
    };
    recorder.start();
    record(true);
  }
  return (
    <>
      {hasInverters && (
        <VoiceAgent
          open={open && inverters}
          onClose={() => show(false)}
          onChat={() => selectInverters(false)}
        />
      )}
      {!open ? (
        <button
          className={"va-fab" + (expires ? " agent-elevated" : "")}
          onClick={() => show(true)}
          aria-label="Открыть ассистента"
        >
          <Mic size={22} />
        </button>
      ) : (
        !(hasInverters && inverters) && (
          <section className="va-panel project-chat" aria-label="ИИ-чат">
            <header className="va-head">
              <strong>Чат CRM</strong>
              {hasInverters && (
                <button
                  className="btn"
                  disabled={busy || recording || auth || !!expires}
                  onClick={() => selectInverters(true)}
                >
                  Инверторы
                </button>
              )}
              {expires > 0 && (
                <button
                  className="agent-elevated"
                  onClick={() => void run(exit)}
                >
                  Супер-админ · Выйти
                </button>
              )}
              <button
                className="va-icon"
                aria-label={speak ? "Выключить озвучку" : "Включить озвучку"}
                aria-pressed={speak}
                onClick={() => {
                  voice(!speak);
                  window.speechSynthesis?.cancel();
                }}
              >
                {speak ? <Volume2 size={16} /> : <VolumeX size={16} />}
              </button>
              <button
                className="va-icon"
                aria-label="Закрыть"
                disabled={recording}
                onClick={() => {
                  show(false);
                  challenge(false);
                  pass("");
                }}
              >
                <X size={16} />
              </button>
            </header>
            <div className="va-log" aria-live="polite">
              {!history.length && (
                <p>Спросите о проекте или последних авариях.</p>
              )}
              {history.map((t, i) => (
                <div className={"va-msg " + t.role} key={i}>
                  {t.text}
                </div>
              ))}
              {busy && <small>Обработка…</small>}
              {error && <p role="alert">{error}</p>}
              {auth && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const value = password;
                    pass("");
                    void run(async () => {
                      const r = await post("admin", { password: value });
                      elevate((await r.json()).expires);
                      challenge(false);
                    });
                  }}
                >
                  <label>
                    Пароль для режима супер-админа{" "}
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => pass(e.target.value)}
                    />
                  </label>
                  <button disabled={busy || recording || !password}>
                    Войти
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      challenge(false);
                      pass("");
                    }}
                  >
                    Отмена
                  </button>
                </form>
              )}
              {pending && (
                <div>
                  <strong>Подтвердить действие?</strong>
                  <pre>
                    {pending.name} {JSON.stringify(pending.args, null, 2)}
                  </pre>
                  <button
                    disabled={busy || recording}
                    onClick={() =>
                      void run(async () => {
                        const id = pending.confirmation;
                        propose(undefined);
                        await post("confirm", { id });
                        setHistory((h) => [
                          ...h,
                          { role: "assistant", text: "Действие выполнено." },
                        ]);
                      })
                    }
                  >
                    Подтвердить
                  </button>
                  <button onClick={() => propose(undefined)}>Отмена</button>
                </div>
              )}
            </div>
            <form
              className="va-input"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => ask(text));
              }}
            >
              <button
                type="button"
                className={"va-mic" + (recording ? " on" : "")}
                aria-label={recording ? "Остановить запись" : "Сказать"}
                disabled={busy || auth}
                onClick={() => void run(listen)}
              >
                {recording ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
              <input
                placeholder={recording ? "Слушаю…" : "Спросите или попросите"}
                aria-label="Сообщение"
                value={text}
                onChange={(e) => edit(e.target.value)}
                disabled={busy || recording || auth}
              />
              <button
                className="va-icon"
                aria-label="Отправить"
                disabled={busy || recording || auth || !text.trim()}
              >
                <Send size={16} />
              </button>
            </form>
          </section>
        )
      )}
    </>
  );
}
