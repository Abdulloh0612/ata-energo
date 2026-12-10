import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  BrowserRouter,
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Bell,
  House,
  Check,
  ChevronDown,
  ClipboardList,
  LogOut,
  Menu as MenuIcon,
  PanelLeftClose,
  PanelLeftOpen,
  UtilityPole,
  Router as RouterIcon,
  MessagesSquare,
  Warehouse,
  Search,
  ShieldCheck,
  Sun,
  TriangleAlert,
  ChartNoAxesCombined,
  Users,
} from "lucide-react";
import {
  api,
  beep,
  cache,
  logout,
  themes,
  useList,
  usePrefs,
  useSession,
  useStream,
  type AlertItem,
  type Theme,
} from "./core";
import {
  Brand,
  Empty,
  Failure,
  Loading,
  Modal,
  OfflineBanner,
} from "./ui";
import { telegram } from "./telegram";
const Palette = lazy(() => import("./search-palette"));
const Dashboard = lazy(() =>
  import("./dashboard").then((m) => ({ default: m.Dashboard })),
);
const Telemetry = lazy(() => import("./generation").then((m) => ({ default: m.TelemetryPage })));
const Alerts = lazy(() =>
  import("./dashboard").then((m) => ({ default: m.Alerts })),
);
const AlertDetail = lazy(() =>
  import("./dashboard").then((m) => ({ default: m.AlertDetail })),
);
const Inventory = lazy(() =>
  import("./inventory").then((m) => ({ default: m.InventoryPage })),
);
const Work = lazy(() =>
  import("./work").then((m) => ({ default: m.WorkPage })),
);
const Integrations = lazy(() =>
  import("./management").then((m) => ({ default: m.Integrations })),
);
const Admin = lazy(() =>
  import("./management").then((m) => ({ default: m.Admin })),
);
const Portal = lazy(() =>
  import("./portal").then((m) => ({ default: m.Portal })),
);
const Stock = lazy(() => import("./stock"));
const Chats = lazy(() => import("./chats"));
const EmsGateways = lazy(() => import("./ems"));
const nav = [
  { key: "overview", to: "/", label: "Обзор", icon: Sun },
  { key: "clients", to: "/clients", label: "Клиенты", icon: Users },
  { key: "sites", to: "/sites", label: "Объекты", icon: House },
  { key: "telemetry", to: "/telemetry", label: "Телеметрия", icon: ChartNoAxesCombined },
  { key: "alerts", to: "/alerts", label: "Аварии", icon: TriangleAlert },
  { key: "work", to: "/work", label: "Заявки и задачи", icon: ClipboardList },
  { key: "chats", to: "/chats", label: "Чаты", icon: MessagesSquare },
  { key: "integrations", to: "/integrations", label: "Интеграции", icon: UtilityPole },
  { key: "stock", to: "/stock", label: "Склад", icon: Warehouse },
  { key: "ems", to: "/ems", label: "EMS-шлюзы", icon: RouterIcon },
  { key: "admin", to: "/admin", label: "Администрирование", icon: ShieldCheck },
];
function Profile() {
  const telegramStatus = useList<{
    linked: boolean;
    notifications_enabled: boolean;
    notification_preferences: Record<string, boolean>;
  }>("/me/telegram");
  async function updateTelegramSettings(body: object) {
    setLinkPending(true);
    setLinkError("");
    try {
      const settings = await api("/me/telegram", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      cache.setQueryData(["/me/telegram"], settings);
    } catch (error) {
      setLinkError(
        error instanceof Error
          ? error.message
          : "Не удалось сохранить настройки.",
      );
    } finally {
      setLinkPending(false);
    }
  }
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const [linkPending, setLinkPending] = useState(false);
  async function createLink() {
    setLinkOpen(true);
    setLink("");
    setLinkError("");
    setLinkPending(true);
    try {
      setLink(
        (await api<{ url: string }>("/me/telegram/link", { method: "POST" }))
          .url,
      );
    } catch (error) {
      setLinkError(
        error instanceof Error ? error.message : "Не удалось создать ссылку.",
      );
    } finally {
      setLinkPending(false);
    }
  }
  const { me } = useSession(),
    prefs = usePrefs();
  return (
    <>
      <Menu.Root>
        <Menu.Trigger className="profile" aria-label="Профиль и настройки">
          <span className="avatar">
            {(me.first_name || me.username).slice(0, 1).toUpperCase()}
          </span>
          <span>
            <b>{me.first_name || me.username}</b>
            <small>{me.role_display}</small>
          </span>
          <ChevronDown size={14} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content sideOffset={9} className="popover">
            <Menu.Label>{me.username}</Menu.Label>
            <Menu.CheckboxItem
              checked={prefs.notifications}
              onCheckedChange={(notifications) =>
                usePrefs.setState({ notifications })
              }
            >
              Уведомления {prefs.notifications && <Check size={14} />}
            </Menu.CheckboxItem>
            <Menu.CheckboxItem
              checked={prefs.sound}
              onCheckedChange={(sound) => {
                usePrefs.setState({ sound });
                if (sound) beep();
              }}
            >
              Звук аварий {prefs.sound && <Check size={14} />}
            </Menu.CheckboxItem>
            {telegramStatus.data && (
              <Menu.Item
                disabled={linkPending}
                onSelect={() => {
                  if (telegramStatus.data.linked) {
                    setLinkError("");
                    setLinkOpen(true);
                  } else void createLink();
                }}
              >
                {telegramStatus.data.linked
                  ? "Уведомления Telegram"
                  : "Привязать Telegram"}
              </Menu.Item>
            )}
            <Menu.Separator />
            <Menu.Item onSelect={logout}>
              <LogOut size={15} />
              Выйти
            </Menu.Item>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <Modal
        title={
          telegramStatus.data?.linked
            ? "Уведомления Telegram"
            : "Привязка Telegram"
        }
        open={linkOpen}
        onClose={() => {
          setLinkOpen(false);
          void telegramStatus.refetch();
        }}
      >
        {linkPending && !telegramStatus.data?.linked && <Loading />}
        {telegramStatus.data?.linked && (
          <fieldset disabled={linkPending} aria-label="Уведомления Telegram">
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={telegramStatus.data.notifications_enabled}
                  onChange={(e) =>
                    void updateTelegramSettings({
                      notifications_enabled: e.target.checked,
                    })
                  }
                />{" "}
                Получать уведомления
              </label>
            </p>
            {Object.entries({
              incidents: "Аварии",
              work: "Выезды и задачи",
              inventory: "Склад",
              attendance: "Посещаемость",
              chat: "Сообщения клиентов",
            }).map(([key, title]) => (
              <p key={key}>
                <label>
                  <input
                    type="checkbox"
                    checked={
                      telegramStatus.data.notification_preferences[key] ?? false
                    }
                    onChange={(e) =>
                      void updateTelegramSettings({
                        notification_preferences: { [key]: e.target.checked },
                      })
                    }
                  />{" "}
                  {title}
                </label>
              </p>
            ))}
          </fieldset>
        )}
        {linkError && <p role="alert">{linkError}</p>}
        {link && (
          <div>
            <p>
              Откройте Telegram и нажмите «Запустить». Ссылка действует 10
              минут.
            </p>
            <a className="btn" href={link} target="_blank" rel="noreferrer">
              Открыть бота
            </a>
          </div>
        )}
      </Modal>
    </>
  );
}
function ThemePicker() {
  const theme = usePrefs((x) => x.theme);
  return (
    <Menu.Root>
      <Menu.Trigger
        className="iconbtn"
        title="Тема оформления"
        aria-label="Тема оформления"
      >
        <Sun size={19} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="popover" sideOffset={8}>
          <Menu.Label>Тема оформления</Menu.Label>
          <Menu.RadioGroup
            value={theme}
            onValueChange={(t) => usePrefs.setState({ theme: t as Theme })}
          >
            {Object.entries(themes).map(([k, name]) => (
              <Menu.RadioItem value={k} key={k}>
                <i className={"theme-dot " + k} />
                {name}
                <Menu.ItemIndicator>
                  <Check size={14} />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
function Shell() {
  const { me, access } = useSession(),
    customer = me.role === "user",
    loc = useLocation(),
    navigate = useNavigate(),
    compact = usePrefs((s) => s.compact);
  useEffect(() => {
    // клиенты в браузере смотрят станцию на отдельном сайте мониторинга; Telegram Mini App остаётся прежним
    if (customer && !telegram) location.replace("/monitoring/");
  }, [customer]);
  const canMonitor = customer || access.sections.alerts;
  const canStream = customer || (access.live_stream ?? access.sections.overview);
  const stream = useStream(me.role, canStream),
    [palette, setPalette] = useState(false),
    [mobile, setMobile] = useState(false),
    [bell, setBell] = useState(false);
  const alerts = useList<AlertItem[]>("/alerts", canMonitor),
    seq = useRef(0),
    links = nav.filter((n) => (["stock", "ems"].includes(n.key) ? me.role === "admin" : n.key === "work" ? access.requests.view || access.tasks.view : n.key === "chats" ? access.sections.clients : access.sections[n.key]));
  const chatUnread = useList<{ count: number }>("/crm/chats/unread", !customer && !!access.sections.clients, 60000);
  useEffect(() => {
    setMobile(false);
    setBell(false);
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (customer || e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((x) => !x);
        return;
      }
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        document.querySelector("[role=dialog]") ||
        (e.target as HTMLElement).closest(
          "input,select,textarea,[contenteditable=true]",
        )
      )
        return;
      if (e.key.toLowerCase() === "g") seq.current = Date.now();
      if (
        e.key.toLowerCase() === "c" &&
        Date.now() - seq.current < 1200 &&
        access.sections.clients
      )
        navigate("/clients");
      if (e.key.toLowerCase() === "n" && access.requests.create)
        navigate("/requests?new=1");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [access, customer, navigate]);
  const page =
    nav.find((n) => n.to !== "/" && loc.pathname.startsWith(n.to)) ?? nav[0];
  const pageLabel = loc.pathname.startsWith("/devices/") ? "Оборудование" : page.label;
  useEffect(() => {
    document.title =
      (customer ? "Личный кабинет" : pageLabel) + " · Ата Энерго";
  }, [customer, pageLabel]);
  const groups = [
    { title: "Мониторинг", keys: ["overview", "sites", "telemetry", "alerts"] },
    { title: "Работа", keys: ["clients", "chats", "work", "stock"] },
    { title: "Настройки", keys: ["integrations", "ems", "admin"] },
  ];
  const navItems = groups.map(({ title, keys }) => {
    const items = keys.flatMap((key) => links.filter((link) => link.key === key));
    if (!items.length) return null;
    return (
      <div className="nav-group" key={title} role="group" aria-label={title}>
        <span className="nav-heading" aria-hidden="true">{title}</span>
        {items.map((n) => (
          <NavLink key={n.key} to={n.to} end={n.to === "/"} title={n.label} aria-label={n.label} onClick={() => setMobile(false)}>
            <n.icon size={18} aria-hidden="true" />
            <span>{n.label}</span>
            {n.key === "chats" && !!chatUnread.data?.count && (
              <em className="nav-badge" aria-label={"Непрочитанных: " + chatUnread.data.count}>
                {chatUnread.data.count}
              </em>
            )}
          </NavLink>
        ))}
      </div>
    );
  });
  return (
    <div
      className={
        "workspace " +
        (compact ? "compact " : "") +
        (customer ? "customer" : "")
      }
    >
      <a className="skip-link" href="#main-content">
        К содержимому
      </a>
      {!customer && (
        <aside className="sidebar">
          <Link to="/" aria-label="Ата Энерго, обзор">
            <Brand />
          </Link>
          <nav aria-label="Главная навигация">{navItems}</nav>
          <button
            className="collapse"
            onClick={() => usePrefs.setState({ compact: !compact })}
            aria-label={compact ? "Развернуть меню" : "Свернуть меню"}
          >
            {compact ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
            <span>Свернуть меню</span>
          </button>
        </aside>
      )}
      <div className="maincol">
        <header className="topbar">
          {customer ? (
            <Brand />
          ) : (
            <>
              <button
                className="mobilemenu iconbtn"
                aria-label="Открыть меню"
                onClick={() => setMobile(true)}
              >
                <MenuIcon />
              </button>
              <span className="crumb">
                <b>{pageLabel}</b>
              </span>
            </>
          )}
          <div className="top-actions">
            {!customer && (
              <button
                onClick={() => setPalette(true)}
                className="search-trigger"
                aria-label="Поиск по системе"
              >
                <Search size={16} />
                <span>Поиск</span>
                <kbd>Ctrl K</kbd>
              </button>
            )}
            <ThemePicker />
            {canMonitor && (
              <button
                className="iconbtn alarmbell"
                onClick={() => setBell(true)}
                aria-label="Оповещения"
              >
                <Bell size={19} />
                {alerts.data?.some((a) => !a.is_read) && <i />}
              </button>
            )}
            <Profile />
          </div>
        </header>
        {canStream && stream === "offline" && <OfflineBanner />}
        <main className="content" id="main-content" tabIndex={-1}>
          <Suspense fallback={<Loading />}>
            {customer ? (
              <Routes>
                {["/", "/readings", "/appeals"].map((p) => (
                  <Route path={p} key={p} element={<Portal />} />
                ))}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            ) : (
              <Routes>
                <Route
                  path="/"
                  element={
                    access.sections.overview ? <Dashboard /> :
                    links[0] ? <Navigate to={links[0].to} replace /> :
                    <section className="card">
                      <h1>Нет доступных разделов</h1>
                      <p>Обратитесь к администратору, чтобы получить доступ.</p>
                    </section>
                  }
                />
                {(["clients", "sites"] as const).map(
                  (s) =>
                    access.sections[s] && (
                      <Route
                        key={s}
                        path={"/" + s + "/:id?"}
                        element={<Inventory key={s} section={s} />}
                      />
                    ),
                )}
                <Route path="/devices" element={<Navigate replace to={access.sections.sites ? "/sites" : "/"} />} />
                {access.sections.devices && (
                  <Route path="/devices/:id" element={<Inventory section="devices" />} />
                )}
                {access.sections.telemetry && (
                  <Route path="/telemetry" element={<Telemetry />} />
                )}
                {access.sections.alerts && (
                  <>
                    <Route path="/alerts" element={<Alerts />} />
                    <Route path="/alerts/:id" element={<AlertDetail />} />
                  </>
                )}
                {(access.requests.view || access.tasks.view) && (
                  <>
                    <Route path="/work" element={<Work />} />
                    <Route path="/requests" element={<LegacyWork kind="requests" />} />
                    <Route path="/tasks" element={<LegacyWork kind="tasks" />} />
                  </>
                )}
                {access.sections.clients && <Route path="/chats" element={<Chats />} />}
                {access.sections.integrations && (
                  <Route path="/integrations" element={<Integrations />} />
                )}
                {me.role === "admin" && <Route path="/stock" element={<Stock />} />}
                {me.role === "admin" && <Route path="/ems" element={<EmsGateways />} />}
                {access.sections.admin && (
                  <Route path="/admin" element={<Admin />} />
                )}
                <Route
                  path="*"
                  element={
                    <section className="card">
                      <h1>Раздел недоступен</h1>
                      <Link to="/">Вернуться к обзору</Link>
                    </section>
                  }
                />
              </Routes>
            )}
          </Suspense>
        </main>
      </div>
      {!customer && (
        <nav className="bottom-nav" aria-label="Быстрая навигация">
          {links
            .filter((n) =>
              ["overview", "sites", "alerts", "work"].includes(n.key),
            )
            .map((n) => (
              <NavLink key={n.key} to={n.to} end={n.to === "/"}>
                <n.icon size={19} />
                {n.label}
              </NavLink>
            ))}
          <button onClick={() => setMobile(true)}>
            <MenuIcon size={19} />
            Меню
          </button>
        </nav>
      )}
      {palette && (
        <Suspense fallback={<Modal title="Поиск по системе" open onClose={() => setPalette(false)}><Loading /></Modal>}>
          <Palette close={() => setPalette(false)} links={links} />
        </Suspense>
      )}
      <Modal title="Разделы" open={mobile} onClose={() => setMobile(false)}>
        <nav className="mobile-links" aria-label="Главная навигация">
          {navItems}
        </nav>
      </Modal>
      <Modal title="Оповещения" open={bell} onClose={() => setBell(false)}>
        {alerts.isPending ? (
          <Loading />
        ) : alerts.isError ? (
          <Failure retry={alerts.refetch} />
        ) : alerts.data?.length ? (
          alerts.data.slice(0, 8).map((a) => (
            <Link
              className="listing"
              key={a.id}
              to={customer ? "/readings" : access.sections.devices && a.device ? "/devices/" + a.device : "/alerts/" + a.id}
              onClick={() => setBell(false)}
            >
              <TriangleAlert size={16} />
              {a.text}
            </Link>
          ))
        ) : (
          <Empty>Новых оповещений нет</Empty>
        )}
        {!customer && (
          <Link to="/alerts" onClick={() => setBell(false)} className="btn">
            Открыть журнал
          </Link>
        )}
      </Modal>
    </div>
  );
}
function LegacyWork({ kind }: { kind: "requests" | "tasks" }) {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (params.has("id") || params.has("new")) params.set("kind", kind);
  return <Navigate replace to={{ pathname: "/work", search: params.toString() }} />;
}

function TelegramNavigation() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const button = telegram?.BackButton;
    if (!button || (location.pathname === "/" && !location.search)) return;
    const back = () => {
      if (!window.history.state?.idx) void navigate("/", { replace: true });
      else void navigate(-1);
    };
    button.onClick(back);
    button.show();
    return () => {
      button.offClick(back);
      button.hide();
    };
  }, [location.key, location.pathname, location.search, navigate]);
  return null;
}

export default function Workspace() {
  const { me } = useSession();
  return (
    <BrowserRouter>
      <TelegramNavigation />
      <Shell key={me.id} />
    </BrowserRouter>
  );
}
