import { validateForm } from "./form";
import { RoleEditor, type Role } from "./role-editor";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  RefreshCw,
  Plug,
  RadioTower,
  UserPlus,
  Plus,
  UsersRound,
  Shield,
  ShieldCheck,
  Pencil,
  Trash2,
  CircleCheck,
  CircleMinus,
} from "lucide-react";
import { api, cache, toast, useList, useSession } from "./core";
import {
  PageHead,
  CardHead,
  Empty,
  Failure,
  Loading,
  Modal,
  StatusBadge,
} from "./ui";

interface Agent {
  id: number;
  name: string;
  version: string;
  online: boolean;
  hostname: string;
}
interface Account {
  id: number;
  name: string;
  provider_code: string;
  is_active: boolean;
  last_success_at: string | null;
  catalog_error: string;
  last_error: string;
}
interface Provider {
  code: string;
  name: string;
  mock: boolean;
  devices_count: number;
  sites_count: number;
}
interface Found {
  id: number;
  name: string;
  connection_type: string;
  model: string;
}
interface Task {
  id: number;
  status: string;
  method: string;
  log: string;
  error: string;
}
function AgentLog({ agent }: { agent: Agent }) {
  const paths = [
    "/discovery/devices?agent=" + agent.id,
    "/crm/agent-tasks?agent=" + agent.id,
  ];
  const found = useQuery({
    queryKey: [paths[0]],
    queryFn: ({ signal }) => api<Found[]>(paths[0], { signal }),
    refetchInterval: 5000,
  });
  const tasks = useQuery({
    queryKey: [paths[1]],
    queryFn: ({ signal }) => api<Task[]>(paths[1], { signal }),
    refetchInterval: 3000,
  });
  return (
    <div className="stack">
      <h3>Найденное оборудование</h3>
      {found.isPending ? (
        <Loading />
      ) : found.isError ? (
        <Failure retry={found.refetch} />
      ) : found.data?.length ? (
        found.data.map((f) => (
          <p key={f.id}>
            {f.name || f.model} · {f.connection_type}
          </p>
        ))
      ) : (
        <Empty>Обнаруженных устройств пока нет</Empty>
      )}
      <h3>Журнал поиска</h3>
      {tasks.isPending ? (
        <Loading />
      ) : tasks.isError ? (
        <Failure retry={tasks.refetch} />
      ) : tasks.data?.length ? (
        tasks.data.map((t) => (
          <details key={t.id} open={t.status === "running"}>
            <summary>
              #{t.id} · {t.method} ·{" "}
              {
                (
                  {
                    done: "Завершён",
                    error: "Ошибка",
                    pending: "В очереди",
                    running: "Выполняется",
                  } as Record<string, string>
                )[t.status]
              }
            </summary>
            <pre>{t.error || t.log || "Записей пока нет"}</pre>
          </details>
        ))
      ) : (
        <Empty>Поиски ещё не выполнялись</Empty>
      )}
    </div>
  );
}
type CloudProvider = "deye" | "valueclouds" | "isolar" | "wattseek";

function ProviderConnect({ code, name, onConnect }: {
  code: CloudProvider;
  name: string;
  onConnect: (code: CloudProvider) => void;
}) {
  return (
    <div className="provider-connect">
      <button type="button" className="btn" aria-label={"Подключить " + name} onClick={() => onConnect(code)}>
        <Plus size={16} aria-hidden="true" /> Подключить аккаунт
      </button>
    </div>
  );
}

export function Integrations() {
  const admin = useSession().me.role === "admin",
    providers = useList<Provider[]>("/crm/providers");
  const ac = useList<Account[]>("/crm/integrations/accounts", admin),
    agents = useList<Agent[]>("/agents");
  const [agent, setAgent] = useState<Agent | null>(null),
    [add, setAdd] = useState<CloudProvider | null>(null);
  const [showSecrets, setShowSecrets] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const sync = useMutation({
    mutationFn: (id: number) =>
      api("/crm/integrations/accounts/" + id + "/sync", { method: "POST" }),
    onSuccess: () => {
      toast("Каталог синхронизирован");
      void cache.invalidateQueries();
    },
  });
  const save = useMutation({
    mutationFn: (data: FormData) =>
      api<Account>(
        "/" + add + "/accounts" + (editing ? "/" + editing.id : ""),
        {
          method: editing ? "PATCH" : "POST",
          body: JSON.stringify(
            Object.fromEntries(
              [...data].filter(
                ([key, value]) => !editing || key === "name" || value !== "",
              ),
            ),
          ),
        },
      ),
    onSuccess: (account) => {
      setAdd(null);
      setEditing(null);
      setShowSecrets(false);
      toast("Аккаунт сохранён");
      if (add === "valueclouds") sync.mutate(account.id);
      // i.Solar: сначала проверяем вход (облако может требовать подпись запросов), затем каталог
      if (add === "wattseek")
        void api<{ ok: boolean; plants: number }>("/wattseek/accounts/" + account.id + "/test", { method: "POST" })
          .then((r) => {
            toast("WattSeek: вход выполнен, станций: " + r.plants);
            sync.mutate(account.id);
          })
          .catch((e) => toast(e instanceof Error ? e.message : "WattSeek не пустил"));
      if (add === "isolar")
        void api<{ ok: boolean; devices: number }>("/isolar/accounts/" + account.id + "/test", { method: "POST" })
          .then((r) => {
            toast("i.Solar: вход выполнен, инверторов: " + r.devices);
            sync.mutate(account.id);
          })
          .catch((e) => toast(e instanceof Error ? e.message : "i.Solar не пустил"));
      void cache.invalidateQueries();
    },
  });
  return (
    <>
      <PageHead
        title="Интеграции"
        subtitle="Источники данных и связь с оборудованием"
      />
      <div className="provider-grid">
        {providers.isError ? (
          <Failure retry={providers.refetch} />
        ) : providers.isPending ? (
          <Loading />
        ) : (
          (providers.data ?? []).map((p) => (
            <section className="card provider" key={p.code}>
              <div className="row between">
                <span className="feed-icon amber">
                  {p.code === "local" ? (
                    <RadioTower size={20} />
                  ) : (
                    <Plug size={20} />
                  )}
                </span>
                {p.mock && <span className="badge warn">Демо</span>}
              </div>
              <h2>{p.code === "deye" ? "Deye Cloud" : p.name}</h2>
              <div className="row actions">
                <Link
                  to={"/sites?provider=" + encodeURIComponent(p.code)}
                  aria-label={"Объекты «" + p.name + "»: " + p.sites_count}
                >
                  Объекты · {p.sites_count}
                </Link>
                <span>Устройства · {p.devices_count}</span>
              </div>
              {admin && (p.code === "deye" || p.code === "valueclouds" || p.code === "isolar" || p.code === "wattseek") && (
                <ProviderConnect
                  code={p.code}
                  name={p.code === "deye" ? "Deye Cloud" : p.name}
                  onConnect={(code) => {
                    save.reset();
                    setEditing(null);
                    setShowSecrets(false);
                    setAdd(code);
                  }}
                />
              )}
            </section>
          ))
        )}
      </div>
      {admin && (
        <section className="card">
          <CardHead title="Облачные аккаунты" />
          {sync.isError && <Failure message={sync.error.message} />}{" "}
          {ac.isPending ? (
            <Loading />
          ) : ac.isError ? (
            <Failure retry={ac.refetch} />
          ) : ac.data?.length ? (
            ac.data.map((a) => (
              <div className="listing" key={a.id}>
                <Plug size={19} />
                <div>
                  <strong>{a.name}</strong>
                  <small>
                    {a.is_active ? "Активен" : "Отключён"} ·{" "}
                    {a.last_success_at
                      ? "Синхронизация " +
                        new Date(a.last_success_at).toLocaleString("ru-RU")
                      : "Синхронизации ещё не было"}
                  </small>
                  {(a.catalog_error || a.last_error) && (
                    <small className="danger">
                      {a.catalog_error || a.last_error}
                    </small>
                  )}
                </div>
                {(a.provider_code === "valueclouds" || a.provider_code === "isolar" || a.provider_code === "wattseek") && (
                  <button
                    className="btn"
                    onClick={() => {
                      save.reset();
                      setEditing(a);
                      setShowSecrets(false);
                      setAdd(a.provider_code as "valueclouds" | "isolar" | "wattseek");
                    }}
                  >
                    Изменить
                  </button>
                )}
                <button
                  className="btn"
                  disabled={!a.is_active || sync.isPending}
                  onClick={() => sync.mutate(a.id)}
                >
                  <RefreshCw size={15} />
                  Синхронизировать
                </button>
              </div>
            ))
          ) : (
            <Empty>Облачных аккаунтов пока нет</Empty>
          )}
        </section>
      )}
      <section className="card">
        <CardHead title="Локальные агенты" />
        {agents.isPending ? (
          <Loading />
        ) : agents.isError ? (
          <Failure retry={agents.refetch} />
        ) : agents.data?.length ? (
          agents.data.map((a) => (
            <button
              className="listing full"
              key={a.id}
              onClick={() => setAgent(a)}
            >
              <RadioTower size={18} />
              <span>
                {a.name}
                <small>
                  {a.hostname} {a.version && "· " + a.version}
                </small>
              </span>
              <StatusBadge status={a.online ? "online" : "offline"} />
            </button>
          ))
        ) : (
          <Empty>Зарегистрированных агентов пока нет</Empty>
        )}
      </section>
      <Modal
        title={agent?.name ?? "Агент"}
        open={!!agent}
        onClose={() => setAgent(null)}
      >
        {agent && <AgentLog agent={agent} />}
      </Modal>
      <Modal
        title={
          (editing ? "Изменить аккаунт " : "Подключить ") +
          (add === "valueclouds" ? "ValueClouds" : add === "isolar" ? "i.Solar" : add === "wattseek" ? "WattSeek" : "Deye Cloud")
        }
        open={!!add}
        onClose={() => {
          if (!save.isPending) {
            setAdd(null);
            setEditing(null);
            setShowSecrets(false);
          }
        }}
      >
        <form
          noValidate
          onSubmitCapture={validateForm}
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!save.isPending) save.mutate(new FormData(e.currentTarget));
          }}
        >
          {(add === "valueclouds"
            ? [
                ["name", "Название", "text"],
                ["username", "Логин ValueClouds", "text"],
                ["password", "Пароль ValueClouds", "password"],
              ]
            : add === "wattseek"
            ? [
                ["name", "Название", "text"],
                ["username", "Логин WattSeek (телефон или почта)", "text"],
                ["password", "Пароль WattSeek", "password"],
              ]
            : add === "isolar"
            ? [
                ["name", "Название", "text"],
                ["username", "Логин i.Solar", "text"],
                ["password", "Пароль i.Solar", "password"],
              ]
            : [
                ["name", "Название", "text"],
                ["email", "Почта аккаунта", "email"],
                ["app_id", "App ID", "text"],
                ["app_secret", "App Secret", "password"],
                ["password", "Пароль Deye Cloud", "password"],
              ]
          ).map(([k, n, t]) => (
            <label key={k}>
              {n}
              <input
                type={t === "password" && showSecrets ? "text" : t}
                name={k}
                defaultValue={k === "name" ? editing?.name : ""}
                required={!editing || k === "name"}
                autoComplete={
                  k === "password"
                    ? "current-password"
                    : k === "username"
                      ? "username"
                      : "off"
                }
              />
            </label>
          ))}
          {editing && (
            <small>
              Оставьте логин и пароль пустыми, чтобы сохранить текущие данные.
            </small>
          )}
          <button
            type="button"
            className="btn"
            aria-pressed={showSecrets}
            onClick={() => setShowSecrets(!showSecrets)}
          >
            {showSecrets ? "Скрыть пароли" : "Показать пароли"}
          </button>
          {save.isError && <Failure message={save.error.message} />}
          <button
            className="btn primary"
            disabled={save.isPending}
            aria-busy={save.isPending}
          >
            {editing ? "Сохранить" : "Подключить"}
          </button>
        </form>
      </Modal>
    </>
  );
}
interface Employee {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  role: string;
  role_display: string;
  position: string;
  is_active: boolean;
}
export function Admin() {
  const { me } = useSession();
  const admin = me.role === "admin",
    list = useList<Employee[]>("/users?staff=1"),
    roles = useList<Role[]>("/crm/roles", admin);
  const [tab, setTab] = useState<"staff" | "roles">("staff");
  const [member, setMember] = useState<Employee | "new" | null>(null);
  const [deleting, setDeleting] = useState<Employee | null>(null);
  const save = useMutation({
    mutationFn: async (f: FormData) => {
      const data: Record<string, unknown> = Object.fromEntries(f);
      data.is_active = f.has("is_active");
      if (!data.password) delete data.password;
      return api(
        member === "new" ? "/users" : "/users/" + (member as Employee).id,
        {
          method: member === "new" ? "POST" : "PATCH",
          body: JSON.stringify(data),
        },
      );
    },
    onSuccess: () => {
      setMember(null);
      void list.refetch();
      toast("Сотрудник сохранён");
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => api<void>("/users/" + id, { method: "DELETE" }),
    onSuccess: (_, id) => {
      cache.setQueryData<Employee[]>(["/users?staff=1"], (previous) => previous?.filter((user) => user.id !== id));
      void cache.invalidateQueries({ queryKey: ["/users"], exact: true });
      void list.refetch();
      setDeleting(null);
      toast("Сотрудник удалён");
    },
  });
  const current = typeof member === "object" ? member : null;
  return (
    <>
      <PageHead
        title="Администрирование"
        subtitle="Сотрудники и права доступа"
        action={
          admin && tab === "staff" && (
            <button
              className="btn primary"
              onClick={() => {
                save.reset();
                setMember("new");
              }}
            >
              <UserPlus size={17} aria-hidden="true" />
              Добавить сотрудника
            </button>
          )
        }
      />
      {admin && (
        <nav aria-label="Разделы администрирования" className="admin-tabs">
          <button aria-pressed={tab === "staff"} onClick={() => setTab("staff")}>
            <UsersRound size={17} aria-hidden="true" /> Сотрудники
          </button>
          <button aria-pressed={tab === "roles"} onClick={() => setTab("roles")}>
            <ShieldCheck size={17} aria-hidden="true" /> Роли и права
          </button>
        </nav>
      )}
      {tab === "staff" && (
        <section className="card admin-staff" aria-labelledby="staff-title">
          <header className="row admin-staff-head">
            <span className="role-icon" aria-hidden="true"><UsersRound size={18} /></span>
            <h2 id="staff-title">Сотрудники</h2>
            {list.data && <span className="admin-staff-count" aria-label={`Всего сотрудников: ${list.data.length}`}>{list.data.length}</span>}
          </header>
          {list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <Failure retry={list.refetch} />
          ) : list.data?.length ? (
            <div className="scroll-table">
              <table className="stack-table admin-staff-table">
                <thead>
                  <tr>
                    <th scope="col">Сотрудник</th>
                    <th scope="col">Логин</th>
                    <th scope="col">Роль</th>
                    <th scope="col">Доступ</th>
                    {admin && <th scope="col" className="admin-actions-heading">Действия</th>}
                  </tr>
                </thead>
                <tbody>
                  {list.data.map((u) => {
                    const name = [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.username;
                    const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase();
                    const RoleIcon = u.role === "admin" ? ShieldCheck : Shield;
                    const AccessIcon = u.is_active ? CircleCheck : CircleMinus;
                    return (
                      <tr key={u.id}>
                        <td className="admin-employee-cell">
                          <div className="row admin-employee">
                            <span className="role-icon admin-avatar" aria-hidden="true">{initials}</span>
                            <div>
                              <strong>{name}</strong>
                              {u.position && <small>{u.position}</small>}
                            </div>
                          </div>
                        </td>
                        <td data-label="Логин"><span className="admin-login">{u.username}</span></td>
                        <td data-label="Роль">
                          <span className="admin-role">
                            <RoleIcon size={15} aria-hidden="true" />
                            {roles.data?.find((role) => role.code === u.role)?.name ?? u.role_display}
                          </span>
                        </td>
                        <td data-label="Доступ">
                          <span className="admin-access" data-active={u.is_active}>
                            <AccessIcon size={14} aria-hidden="true" />
                            {u.is_active ? "Активен" : "Отключён"}
                          </span>
                        </td>
                        {admin && (
                          <td className="admin-employee-actions" data-label="Действия">
                            <div className="row admin-row-actions">
                              <button
                                className="btn admin-action"
                                onClick={() => {
                                  save.reset();
                                  setMember(u);
                                }}
                                aria-label={"Изменить сотрудника " + u.username}
                              >
                                <Pencil size={15} aria-hidden="true" /> Изменить
                              </button>
                              {u.id !== me.id && (
                                <button className="btn danger admin-action" onClick={() => {
                                  remove.reset();
                                  setDeleting(u);
                                }} aria-label={"Удалить сотрудника " + u.username}>
                                  <Trash2 size={15} aria-hidden="true" /> Удалить
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>Сотрудников пока нет</Empty>
          )}
        </section>
      )}
      {admin && tab === "roles" &&
        (roles.isPending ? (
          <Loading />
        ) : roles.isError ? (
          <Failure retry={roles.refetch} />
        ) : (
          <RoleEditor roles={roles.data ?? []} />
        ))}
      <Modal
        title={member === "new" ? "Новый сотрудник" : "Изменить сотрудника"}
        open={member !== null}
        onClose={() => {
          if (!save.isPending) setMember(null);
        }}
      >
        {member && (
          <form
            noValidate
            onSubmitCapture={validateForm}
            className="stack"
            key={current?.id ?? "new"}
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(new FormData(e.currentTarget));
            }}
          >
            {[
              ["username", "Логин"],
              ["first_name", "Имя"],
              ["last_name", "Фамилия"],
              ["position", "Должность"],
            ].map(([k, n]) => (
              <label key={k}>
                {n}
                <input
                  name={k}
                  required={k === "username"}
                  defaultValue={String(current?.[k as keyof Employee] ?? "")}
                />
              </label>
            ))}
            <label>
              Роль
              <select name="role" defaultValue={current?.role ?? "observer"}>
                {(roles.data ?? []).map((r) => (
                  <option value={r.code} key={r.code}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {current ? "Новый пароль (по желанию)" : "Пароль"}
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                required={!current}
              />
            </label>
            <label className="row">
              <input
                type="checkbox"
                name="is_active"
                defaultChecked={current?.is_active ?? true}
              />
              Доступ активен
            </label>
            {save.isError && <Failure message={save.error.message} />}
            <button
              className="btn primary"
              disabled={save.isPending || !roles.data}
            >
              Сохранить
            </button>
          </form>
        )}
      </Modal>
      <Modal title="Удалить сотрудника" open={!!deleting} onClose={() => { if (!remove.isPending) setDeleting(null); }}>
        {deleting && <div className="stack">
          <p>Удалить учётную запись «{deleting.username}»? Если нужно только закрыть доступ, отключите его в карточке сотрудника.</p>
          {remove.isError && <Failure message={remove.error.message} />}
          <div className="row">
            <button className="btn" disabled={remove.isPending} onClick={() => setDeleting(null)}>Отмена</button>
            <button className="btn danger" disabled={remove.isPending} onClick={() => remove.mutate(deleting.id)}>
              <Trash2 size={16} aria-hidden="true" />
              {remove.isPending ? "Удаление…" : "Удалить сотрудника"}
            </button>
          </div>
        </div>}
      </Modal>
    </>
  );
}

