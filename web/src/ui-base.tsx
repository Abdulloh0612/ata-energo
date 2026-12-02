import { useEffect, useState } from "react";
import { RotateCw } from "lucide-react";

// Фирменный логотип AtaEnergo (файлы с ataenergo.kg в /brand): в развёрнутом меню — надпись,
// в свёрнутом — значок приложения. На тёмных темах и на фото входа — белая надпись.
export function Brand() {
  return (
    <span className="brand" role="img" aria-label="Ата Энерго">
      <img className="brand-mark brand-app" src="/brand/logo-app.png" alt="" width={37} height={37} />
      <span className="brand-word">
        <img className="on-light" src="/brand/logo.png" alt="" width={720} height={195} />
        <img className="on-dark" src="/brand/logo-white.png" alt="" aria-hidden="true" width={720} height={195} />
      </span>
    </span>
  );
}
export function Toasts() {
  const [message, set] = useState("");
  useEffect(() => {
    let id = 0;
    const cb = (e: Event) => {
      set((e as CustomEvent).detail);
      clearTimeout(id);
      id = window.setTimeout(() => set(""), 5000);
    };
    window.addEventListener("ata:toast", cb);
    return () => {
      window.removeEventListener("ata:toast", cb);
      clearTimeout(id);
    };
  }, []);
  return (
    <div role="status" className={message ? "toast" : ""}>
      {message}
    </div>
  );
}
export function Loading() {
  return (
    <div className="skeleton" role="status" aria-label="Загрузка">
      <i />
      <i />
      <i />
    </div>
  );
}
export function Failure({
  retry,
  message = "Не удалось загрузить данные.",
}: {
  retry?: () => void;
  message?: string;
}) {
  return (
    <div role="alert" className="failure">
      {message}{" "}
      {retry && (
        <button className="btn" onClick={retry}>
          <RotateCw size={15} /> Повторить
        </button>
      )}
    </div>
  );
}
