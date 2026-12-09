import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Eye, LockKeyhole, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { api, cache, toast, type Grant } from "./core";
import type { DataGrant, DataSection } from "./types";
import { validateForm } from "./form";
import { Failure, Modal } from "./ui";
import "./role-editor.css";

type WorkSection = "requests" | "tasks";

export interface Role {
  code: string;
  name: string;
  system: boolean;
  data_grants: Partial<Record<DataSection, DataGrant>>;
  grants: Record<WorkSection, Grant>;
}

const sections: { key: WorkSection; title: string }[] = [
  { key: "requests", title: "Заявки" },
  { key: "tasks", title: "Задачи" },
];

const blankDataGrant: DataGrant = { view: false, create: false, edit: false, delete: false };
const catalogActions = [
  { key: "create", title: "Создавать" },
  { key: "edit", title: "Редактировать" },
  { key: "delete", title: "Удалять" },
] as const;
const dataSections = [
  { key: "overview", title: "Обзор", description: "Главная панель. Показывает виджеты разрешённых разделов.", actions: [] },
  { key: "clients", title: "Клиенты", description: "Карточки и контакты клиентов.", actions: catalogActions },
  { key: "sites", title: "Объекты", description: "Карточки станций. Создание и удаление относятся к объектам, добавленным вручную.", actions: catalogActions },
  { key: "devices", title: "Оборудование", description: "Карточки устройств и данные обслуживания. Для создания устройства нужен доступ к клиентам.", actions: catalogActions },
  { key: "telemetry", title: "Телеметрия", description: "Выработка, текущие показания и история.", actions: [] },
  { key: "alerts", title: "Аварии", description: "Журнал аварий и оповещений.", actions: [{ key: "edit", title: "Отмечать прочитанными" }] },
] as const;

const actions = [
  { key: "create", title: "Создавать", description: "Добавлять новые записи" },
  { key: "edit", title: "Редактировать", description: "Менять поля и статус записи" },
  { key: "assign", title: "Назначать исполнителя", description: "Выбирать, кто будет выполнять работу" },
  { key: "delete", title: "Удалять", description: "Удалять доступные записи" },
] as const;

function blankGrant(): Grant {
  return { view: false, own: false, create: false, edit: false, assign: false, delete: false };
}

function newRole(): Role {
  const suffix = crypto.getRandomValues(new Uint32Array(2))
    .reduce((code, value) => code + value.toString(16).padStart(8, "0"), "");
  return {
    code: "crm_r" + suffix.slice(0, 15),
    name: "",
    system: false,
    data_grants: {},
    grants: { requests: blankGrant(), tasks: blankGrant() },
  };
}

function scope(grant: Grant) {
  return !grant.view ? "none" : grant.own ? "own" : "all";
}

function scopeLabel(grant: Grant) {
  return { none: "Нет доступа", own: "Только свои", all: "Все записи" }[scope(grant)];
}

export function RoleEditor({ roles }: { roles: Role[] }) {
  const [editor, setEditor] = useState<{ draft: Role; create: boolean }>();
  const [deleting, setDeleting] = useState<Role>();
  const save = useMutation({
    mutationFn: ({ draft, create }: { draft: Role; create: boolean }) =>
      api<Role>(create ? "/crm/roles" : "/crm/roles/" + draft.code, {
        method: create ? "POST" : "PUT",
        body: JSON.stringify(draft),
      }),
    onSuccess: (saved) => {
      cache.setQueryData<Role[]>(["/crm/roles"], (previous) => [
        ...(previous ?? []).filter((role) => role.code !== saved.code),
        saved,
      ]);
      void cache.invalidateQueries({ queryKey: ["/crm/roles"] });
      void cache.invalidateQueries({ queryKey: ["/users?staff=1"] });
      setEditor(undefined);
      toast("Роль сохранена");
    },
  });
  const remove = useMutation({
    mutationFn: (code: string) => api<void>("/crm/roles/" + encodeURIComponent(code), { method: "DELETE" }),
    onSuccess: (_, code) => {
      cache.setQueryData<Role[]>(["/crm/roles"], (previous) => previous?.filter((role) => role.code !== code));
      void cache.invalidateQueries({ queryKey: ["/crm/roles"] });
      setDeleting(undefined);
      toast("Роль удалена");
    },
  });

  function open(draft: Role, create = false) {
    save.reset();
    setEditor({ draft, create });
  }

  function update(change: Partial<Role>) {
    setEditor((current) => current && {
      ...current,
      draft: { ...current.draft, ...change },
    });
  }

  function updateGrant(section: WorkSection, grant: Grant) {
    if (!editor) return;
    update({ grants: { ...editor.draft.grants, [section]: grant } });
  }

  const draft = editor?.draft;
  const custom = roles.filter((role) => !role.system);
  const builtIn = roles.filter((role) => role.system);
  const groups = [
    { title: "Пользовательские роли", entries: custom },
    { title: "Встроенные роли", entries: builtIn },
  ];
  return (
    <section className="card role-page" aria-labelledby="roles-title">
      <header className="role-heading">
        <div className="row">
          <span className="role-icon" aria-hidden="true"><ShieldCheck size={18} /></span>
          <div>
            <h2 id="roles-title">Роли и права</h2>
            <p className="muted">Настройте доступ, затем назначьте роль в карточке сотрудника.</p>
          </div>
        </div>
        <button className="btn primary" onClick={() => open(newRole(), true)}>
          <Plus size={17} aria-hidden="true" /> Создать роль
        </button>
      </header>
      {groups.map(({ title, entries }) => (
        <section className="role-group" key={title}>
          <h3>{title}</h3>
          {entries.length ? (
            <ul className="role-list">
              {entries.map((role) => (
                <li className="role-row" key={role.code}>
                  <div className="role-identity">
                    <span className="role-icon">
                      {role.system ? <LockKeyhole size={17} /> : <ShieldCheck size={18} />}
                    </span>
                    <strong>{role.name}</strong>
                  </div>
                  <dl className="role-summary">
                    <div><dt>Разделы CRM</dt><dd>{dataSections.filter(({ key }) => role.data_grants?.[key]?.view).length} из {dataSections.length}</dd></div>
                    {sections.map(({ key, title }) => (
                      <div key={key}><dt>{title}</dt><dd>{scopeLabel(role.grants[key])}</dd></div>
                    ))}
                  </dl>
                  <div className="row admin-row-actions">
                    <button className="btn admin-action" onClick={() => open(role)} aria-label={(role.system ? "Права роли " : "Настроить роль ") + role.name}>
                      {role.system ? <Eye size={15} aria-hidden="true" /> : <Pencil size={15} aria-hidden="true" />}
                      {role.system ? "Права" : "Настроить"}
                    </button>
                    {!role.system && (
                      <button className="btn danger admin-action" aria-label={"Удалить роль " + role.name} onClick={() => {
                        remove.reset();
                        setDeleting(role);
                      }}>
                        <Trash2 size={15} aria-hidden="true" /> Удалить
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="role-empty muted">Пользовательских ролей пока нет.</p>}
        </section>
      ))}
      <Modal
        title={editor?.create ? "Создать роль" : draft?.system ? "Права встроенной роли" : "Настроить роль"}
        open={!!draft}
        onClose={() => {
          if (!save.isPending) setEditor(undefined);
        }}
        className="role-dialog"
      >
        {draft && editor && (
          <form noValidate onSubmitCapture={validateForm} className="role-form" onSubmit={(event) => {
            event.preventDefault();
            if (!draft.system && !save.isPending) save.mutate(editor);
          }}>
            <label>
              Название роли
              <input required maxLength={80} value={draft.name} disabled={draft.system || save.isPending}
                onChange={(event) => update({ name: event.target.value })} placeholder="Например, координатор заявок" />
            </label>
            <fieldset className="role-permission" disabled={draft.system || save.isPending}>
              <legend>Разделы и действия</legend>
              <div className="role-data">
                {dataSections.map(({ key, title, description, actions }) => {
                  const grant = draft.data_grants?.[key] ?? blankDataGrant;
                  const setGrant = (next: DataGrant) =>
                    update({ data_grants: { ...draft.data_grants, [key]: next } });
                  return (
                    <div className="role-data-row" key={key}>
                      <div><strong>{title}</strong><small>{description}</small></div>
                      <div className="role-data-actions" role="group" aria-label={title}>
                        <label><input type="checkbox" checked={grant.view} onChange={(event) => setGrant(event.target.checked ? { ...grant, view: true } : blankDataGrant)} /> Просматривать</label>
                        {actions.map(({ key: action, title }) => (
                          <label key={action}>
                            <input type="checkbox" disabled={!grant.view} checked={grant[action]}
                              onChange={(event) => setGrant({ ...grant, [action]: event.target.checked })} />
                            {title}
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </fieldset>
            {sections.map(({ key, title }) => {
              const grant = draft.grants[key];
              return (
                <fieldset className="role-permission" key={key} disabled={draft.system || save.isPending}>
                  <legend>{title}</legend>
                  <label>
                    Какие записи доступны
                    <select value={scope(grant)} onChange={(event) => {
                      const value = event.target.value;
                      updateGrant(key, value === "none" ? blankGrant() : { ...grant, view: true, own: value === "own" });
                    }}>
                      <option value="none">Нет доступа</option>
                      <option value="own">Только свои</option>
                      <option value="all">Все записи</option>
                    </select>
                  </label>
                  {!draft.system && grant.own && <small>Только записи, назначенные сотруднику.</small>}
                  {grant.view && (
                    <div className="role-actions">
                      {actions.map(({ key: action, title, description }) => (
                        <label className="role-choice" key={action}>
                          <input
                            type="checkbox"
                            checked={grant[action]}
                            disabled={action === "assign" && !grant.create && !grant.edit}
                            onChange={(event) => {
                              const next = { ...grant, [action]: event.target.checked };
                              if (!next.create && !next.edit) next.assign = false;
                              updateGrant(key, next);
                            }}
                          />
                          <span><strong>{title}</strong><small>{description}</small></span>
                        </label>
                      ))}
                    </div>
                  )}
                </fieldset>
              );
            })}
            {draft.system && <p className="muted">Системные права задаются приложением.</p>}
            {save.isError && <Failure message={save.error.message} />}
            <footer className="role-footer">
              <button type="button" className="btn" disabled={save.isPending} onClick={() => setEditor(undefined)}>
                {draft.system ? "Закрыть" : "Отмена"}
              </button>
              {!draft.system && (
                <button className="btn primary" disabled={save.isPending}>
                  {save.isPending ? "Сохранение…" : editor.create ? "Создать роль" : "Сохранить права"}
                </button>
              )}
            </footer>
          </form>
        )}
      </Modal>
      <Modal title="Удалить роль" open={!!deleting} onClose={() => { if (!remove.isPending) setDeleting(undefined); }}>
        {deleting && <div className="stack">
          <p>Удалить роль «{deleting.name}»? Если она назначена сотрудникам, сначала выберите для них другую роль.</p>
          {remove.isError && <Failure message={remove.error.message} />}
          <div className="row">
            <button className="btn" disabled={remove.isPending} onClick={() => setDeleting(undefined)}>Отмена</button>
            <button className="btn danger" disabled={remove.isPending} onClick={() => remove.mutate(deleting.code)}>
              <Trash2 size={16} aria-hidden="true" />
              {remove.isPending ? "Удаление…" : "Удалить роль"}
            </button>
          </div>
        </div>}
      </Modal>
    </section>
  );
}
