import { createRoot } from "react-dom/client";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { cache, loginTelegram, logout, Session, useAuth, useList, usePrefs, type Access, type Me } from "./core";
import { Login } from "./login";
import { initializeTelegram, telegram } from "./telegram";
import { Failure, Loading, Toasts } from "./ui-base";
import "./styles.css";
import "./mobile.css";

let workspaceModule: ReturnType<typeof importWorkspace> | undefined;

function importWorkspace() {
  return import("./workspace");
}

function loadWorkspace() {
  return workspaceModule ??= importWorkspace();
}

const Workspace = lazy(loadWorkspace);

function Root() {
  const token = useAuth((s) => !!s.access),
    theme = usePrefs((s) => s.theme);
  const [loginError, setLoginError] = useState("");
  const telegramAttempt = useRef(token);
  const [telegramPending, setTelegramPending] = useState(!!telegram && !token);
  useEffect(() => {
    if (!telegram || telegramAttempt.current) return;
    telegramAttempt.current = true;
    void loginTelegram(telegram.initData)
      .catch((error: unknown) =>
        setLoginError(
          error instanceof Error
            ? error.message
            : "Вход через Telegram недоступен.",
        ),
      )
      .finally(() => setTelegramPending(false));
  }, []);
  useEffect(() => {
    telegram?.ready();
    telegram?.expand();
    if (telegram) document.documentElement.dataset.telegram = "true";
    const updateTheme = () => {
      document.documentElement.dataset.theme = telegram
        ? telegram.colorScheme === "dark"
          ? "night"
          : "solar"
        : theme;
      const color = getComputedStyle(document.documentElement)
        .getPropertyValue("--bg")
        .trim();
      if (color)
        document
          .querySelector('meta[name="theme-color"]')
          ?.setAttribute("content", color);
    };
    updateTheme();
    telegram?.onEvent("themeChanged", updateTheme);
    return () => telegram?.offEvent("themeChanged", updateTheme);
  }, [theme]);
  useEffect(() => {
    if (token) void loadWorkspace().catch(() => { workspaceModule = undefined; });
  }, [token]);
  const me = useList<Me>("/me", token),
    access = useList<Access>("/crm/access", token);
  if (!token) {
    if (telegramPending) {
      return <Loading />;
    }
    return (
      <>
        {loginError && (
          <p className="card session-error" role="alert">
            {loginError}
          </p>
        )}
        <Login />
      </>
    );
  }
  if (me.isError || access.isError)
    return (
      <div className="card session-error">
        <Failure
          retry={() => {
            void me.refetch();
            void access.refetch();
          }}
        />
        <button onClick={logout} className="btn">
          Вернуться ко входу
        </button>
      </div>
    );
  if (!me.data || !access.data) return <Loading />;
  return (
    <Session.Provider value={{ me: me.data, access: access.data }}>
      <Suspense fallback={<Loading />}>
        <Workspace />
      </Suspense>
    </Session.Provider>
  );
}
void initializeTelegram().then(() => {
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={cache}>
      <Root />
      <Toasts />
    </QueryClientProvider>,
  );
});
