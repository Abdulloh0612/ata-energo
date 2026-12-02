import { useEffect } from "react";

type TelegramButton = {
  show(): void;
  hide(): void;
  onClick(handler: () => void): void;
  offClick(handler: () => void): void;
};

type TelegramWebApp = {
  initData: string;
  colorScheme: "light" | "dark";
  ready(): void;
  expand(): void;
  onEvent(event: "themeChanged", handler: () => void): void;
  offEvent(event: "themeChanged", handler: () => void): void;
  BackButton?: TelegramButton;
  MainButton?: TelegramButton & {
    setText(text: string): void;
    enable(): void;
    disable(): void;
  };
};

function getTelegramApp() {
  return (window as Window & { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
}

export let telegram: TelegramWebApp | undefined;

export async function initializeTelegram() {
  const app = getTelegramApp();
  if (app?.initData) {
    telegram = app;
    return;
  }

  const hash = location.hash.slice(1);
  let launchedFromTelegram = new URLSearchParams(hash.slice(hash.indexOf("?") + 1)).has("tgWebAppData");
  if (!launchedFromTelegram) {
    try {
      const stored: { tgWebAppData?: string } | null =
        JSON.parse(sessionStorage.getItem("__telegram__initParams") ?? "null");
      launchedFromTelegram = !!stored?.tgWebAppData;
    } catch {
      // Session storage may be unavailable in private or sandboxed contexts.
    }
  }
  if (!launchedFromTelegram) return;

  await new Promise<void>((resolve) => {
    const sdk = document.createElement("script");
    sdk.src = "https://telegram.org/js/telegram-web-app.js";
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(() => {
      sdk.remove();
      finish();
    }, 8000);
    sdk.addEventListener("load", finish, { once: true });
    sdk.addEventListener("error", finish, { once: true });
    document.head.append(sdk);
  });
  const loaded = getTelegramApp();
  if (loaded?.initData) telegram = loaded;
}

export function useTelegramMainButton(
  form: React.RefObject<HTMLFormElement | null>,
  visible: boolean,
  pending: boolean,
  label: string,
) {
  useEffect(() => {
    const button = telegram?.MainButton;
    if (!button || !visible) return;
    const submit = () => form.current?.requestSubmit();
    button.setText(label);
    if (pending) button.disable();
    else button.enable();
    button.onClick(submit);
    button.show();
    return () => {
      button.offClick(submit);
      button.hide();
    };
  }, [form, label, pending, visible]);
}
