import type { ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, cache, toast, useList } from "./core";
import { Failure, Modal } from "./ui";

type Section = "clients" | "sites" | "devices";
type Entry = {
  id: string | number;
  name: string;
  phone?: string;
  address?: string;
  client?: number;
  device_type?: string;
  device_id?: string;
  serial_number?: string;
};

const titles = {
  clients: { add: "Новый клиент", edit: "Изменить клиента", remove: "Удалить клиента" },
  sites: { add: "Новый объект", edit: "Изменить объект", remove: "Удалить объект" },
  devices: { add: "Добавить оборудование", edit: "Изменить оборудование", remove: "Удалить оборудование" },
};
const deviceTypes = [
  ["panel", "Солнечная панель"], ["inverter", "Инвертор"], ["battery", "Батарея"],
  ["generator", "Генератор"], ["grid", "Сеть"], ["load", "Нагрузка"],
];

export function CatalogEditor({ section, entry, clientId, remove = false, close, children }: {
  section: Section;
  entry?: Entry;
  clientId?: number;
  remove?: boolean;
  close: () => void;
  children?: ReactNode;
}) {
  const navigate = useNavigate();
  const base = section === "sites" ? "/crm/sites" : "/" + section;
  const creatingDevice = section === "devices" && !entry;
  const chooseClient = creatingDevice && clientId === undefined;
  const clients = useList<{ id: number; name: string }[]>("/clients", chooseClient);
  const mutation = useMutation({
    mutationFn: (form: FormData) => {
      const body = Object.fromEntries(form);
      return api<{ id: string | number }>(entry ? base + "/" + entry.id : base, {
        method: remove ? "DELETE" : entry ? "PATCH" : "POST",
        ...(remove ? {} : { body: JSON.stringify({
          ...body,
          ...(creatingDevice ? { client: clientId ?? Number(body.client) } : {}),
        }) }),
      });
    },
    onSuccess: (saved) => {
      void cache.invalidateQueries({
        predicate: ({ queryKey }) => typeof queryKey[0] === "string" &&
          (queryKey[0] === base || queryKey[0].startsWith(base + "/") || queryKey[0].startsWith(base + "?")),
      });
      if (remove) navigate("/" + section);
      else if (!entry) navigate("/" + section + "/" + saved.id);
      toast(remove ? "Запись удалена" : "Запись сохранена");
      close();
    },
  });
  return (
    <Modal title={titles[section][remove ? "remove" : entry ? "edit" : "add"]} open
      onClose={() => { if (!mutation.isPending) close(); }}>
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate(new FormData(event.currentTarget));
      }}>
        {remove ? (
          <p>Удалить «{entry?.name || entry?.id}»? {section === "clients" ? "Будут удалены связанные с клиентом данные." : "Это действие нельзя отменить."}</p>
        ) : (
          <>
            <label>Название<input name="name" defaultValue={entry?.name} maxLength={160} required /></label>
            {section === "clients" && <label>Телефон<input name="phone" type="tel" defaultValue={entry?.phone} /></label>}
            {section !== "devices" && <label>Адрес<input name="address" defaultValue={entry?.address} maxLength={300} /></label>}
            {section === "devices" && (
              <>
                {chooseClient && (
                  <label>Клиент<select name="client" defaultValue="" required>
                    <option value="" disabled>{clients.isPending ? "Загрузка…" : "Выберите клиента"}</option>
                    {clients.data?.map((client) => <option value={client.id} key={client.id}>{client.name}</option>)}
                  </select></label>
                )}
                {clients.isError && chooseClient && <Failure retry={clients.refetch} />}
                <label>Тип<select name="device_type" defaultValue={entry?.device_type ?? ""} required>
                  <option value="" disabled>Выберите тип</option>
                  {deviceTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select></label>
                <label>Идентификатор<input name="device_id" defaultValue={entry?.device_id} required /></label>
                <label>Серийный номер<input name="serial_number" defaultValue={entry?.serial_number} /></label>
              </>
            )}
          </>
        )}
        {mutation.isError && <Failure message={mutation.error.message} />}
        <div className="row">
          <button type="button" className="btn" onClick={close} disabled={mutation.isPending}>Отмена</button>
          <button className={remove ? "btn danger" : "btn primary"} disabled={mutation.isPending || chooseClient && !clients.data?.length}>
            {mutation.isPending ? "Подождите…" : remove ? "Удалить" : "Сохранить"}
          </button>
        </div>
      </form>
      {children}
    </Modal>
  );
}
