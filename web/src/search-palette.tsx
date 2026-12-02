import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Command } from "cmdk";
import { Search, X } from "lucide-react";
import { useList, useLiveDevices, useSession, type Site } from "./core";
import { Modal } from "./ui";

export default function Palette({ close, links }: {
  close: () => void;
  links: { label: string; to: string }[];
}) {
  const navigate = useNavigate(),
    { access } = useSession(),
    [query, setQuery] = useState("");
  const customers =
      useList<{ id: number; name: string; phone: string }[]>("/clients", access.sections.clients),
    sites = useList<Site[]>("/crm/sites", access.sections.sites),
    dev = useLiveDevices(access.sections.devices),
    requests = useList<{ id: number; title: string }[]>(
      "/crm/requests",
      access.requests.view,
    );
  const groups: [string, { text: string; href: string; hint?: string }[]][] = [
    [
      "Разделы",
      links.map((n) => ({ text: n.label, href: n.to })),
    ],
    [
      "Действия",
      access.requests.create
        ? [{ text: "Создать заявку", href: "/requests?new=1" }]
        : [],
    ],
    [
      "Клиенты",
      (access.sections.clients ? customers.data ?? [] : []).map((c) => ({
        text: c.name,
        hint: c.phone,
        href: "/clients/" + c.id,
      })),
    ],
    [
      "Объекты",
      (access.sections.sites ? sites.data ?? [] : []).map((s) => ({ text: s.name, href: "/sites/" + s.id })),
    ],
    [
      "Оборудование",
      (access.sections.devices ? dev.data ?? [] : []).map((d) => ({
        text: d.name || d.device_id,
        hint: d.serial_number + " " + d.device_id,
        href: "/devices/" + d.id,
      })),
    ],
    [
      "Заявки",
      (requests.data ?? []).map((r) => ({
        text: r.title,
        hint: "#" + r.id,
        href: "/requests?id=" + r.id,
      })),
    ],
  ];
  return (
    <Modal title="Поиск по системе" open onClose={close}>
      <Command label="Поиск" shouldFilter={false}>
        <div className="palette-input">
          <Search size={17} />
          <Command.Input
            placeholder="Клиент, телефон, серийный номер…"
            value={query}
            onValueChange={setQuery}
          />
          {query && (
            <button
              className="iconbtn"
              aria-label="Очистить поиск"
              onClick={() => setQuery("")}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <Command.List>
          {groups.map(([title, entries], i) => {
            const matches = entries
              .filter((e) =>
                (e.text + " " + (e.hint ?? ""))
                  .toLocaleLowerCase("ru")
                  .includes(query.trim().toLocaleLowerCase("ru")),
              )
              .slice(0, i < 2 ? 10 : 5);
            return matches.length && (query || i < 2) ? (
              <Command.Group heading={title} key={title}>
                {matches.map((e) => (
                  <Command.Item
                    key={e.href}
                    value={title + e.href}
                    onSelect={() => {
                      close();
                      navigate(e.href);
                    }}
                  >
                    {e.text}
                    <small>{e.hint}</small>
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null;
          })}
          <Command.Empty>Совпадений нет</Command.Empty>
        </Command.List>
      </Command>
    </Modal>
  );
}
