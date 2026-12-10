import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink, Send as TelegramIcon } from "lucide-react";
import { api, useList } from "./core";
import { Empty, Failure, Loading, PageHead } from "./ui";
import { Composer, MessageList, type ChatMessage } from "./monitoring/messages";
import "./chats.css";

type Conversation = {
  client_id: number;
  client_name: string;
  client_phone: string;
  unread: number;
  last: ChatMessage;
};

function when(iso: string) {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

function Thread({ clientId, name }: { clientId: number; name: string }) {
  const qc = useQueryClient();
  const path = "/crm/chats/" + clientId;
  const thread = useList<ChatMessage[]>(path + "?limit=100");
  const [earlier, setEarlier] = useState<ChatMessage[]>([]);
  const [more, setMore] = useState(true);
  useEffect(() => {
    setEarlier([]);
    setMore(true);
  }, [clientId]);
  const messages = useMemo(() => {
    const seen = new Set<number>();
    return [...earlier, ...(thread.data ?? [])].filter((m) => !seen.has(m.id) && !!seen.add(m.id));
  }, [earlier, thread.data]);
  const unread = (thread.data ?? []).some((m) => m.from_client && !m.read_at);
  useEffect(() => {
    if (!unread) return;
    void api(path + "/read", { method: "POST" }).then(() => {
      void qc.invalidateQueries({ queryKey: ["/crm/chats"] });
      void qc.invalidateQueries({ queryKey: ["/crm/chats/unread"] });
    });
  }, [unread, path, qc]);
  return (
    <section className="chat-thread card">
      <header className="chat-thread-head">
        <Link to="/chats" className="iconbtn chat-back" aria-label="К списку переписок">
          <ArrowLeft size={18} />
        </Link>
        <div>
          <b>{name}</b>
          <small>Клиент #{clientId}</small>
        </div>
        <Link className="btn" to={"/clients/" + clientId}>
          Карточка
        </Link>
        <a className="btn" href={"/monitoring/?client=" + clientId} title="Открыть мониторинг глазами клиента">
          <ExternalLink size={15} /> Мониторинг
        </a>
      </header>
      {thread.isPending ? (
        <Loading />
      ) : thread.isError ? (
        <Failure retry={thread.refetch} />
      ) : (
        <MessageList
          messages={messages}
          mine={(m) => !m.from_client}
          hasEarlier={more && messages.length >= 100}
          onEarlier={async () => {
            const first = messages[0]?.id;
            if (!first) return;
            const list = await api<ChatMessage[]>(path + "?limit=100&before=" + first);
            setMore(list.length === 100);
            setEarlier((e) => [...list, ...e]);
          }}
          emptyText="Переписки ещё нет. Напишите клиенту первым — сообщение появится у него на сайте мониторинга."
        />
      )}
      <Composer
        placeholder="Ответ клиенту…"
        onSend={async (body) => {
          await api(path, { method: "POST", body: JSON.stringify({ body }) });
          await qc.invalidateQueries({ queryKey: [path + "?limit=100"] });
          void qc.invalidateQueries({ queryKey: ["/crm/chats"] });
        }}
      />
    </section>
  );
}

export default function Chats() {
  const [params] = useSearchParams();
  const selected = Number(params.get("client")) || null;
  const list = useList<Conversation[]>("/crm/chats");
  const status = useList<{ count: number; telegram: boolean }>("/crm/chats/unread");
  const client = useList<{ id: number; name: string }>("/clients/" + selected, !!selected);
  const current = list.data?.find((c) => c.client_id === selected);
  const name = current?.client_name ?? client.data?.name ?? "Клиент";
  return (
    <>
      <PageHead
        title="Чаты с клиентами"
        subtitle={
          status.data?.telegram
            ? "Сообщения клиентов также приходят сотрудникам в Telegram — отвечать можно прямо там через «Ответить»."
            : "Клиенты пишут с сайта мониторинга. Ответ сразу появляется у них на экране."
        }
      />
      <div className={"chat-layout" + (selected ? " has-thread" : "")}>
        <section className="chat-list card" aria-label="Переписки">
          {list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <Failure retry={list.refetch} />
          ) : list.data.length ? (
            list.data.map((c) => (
              <Link
                key={c.client_id}
                to={"/chats?client=" + c.client_id}
                className={"chat-item" + (c.client_id === selected ? " active" : "")}
                aria-current={c.client_id === selected ? "page" : undefined}
              >
                <span className="avatar">{c.client_name.slice(0, 1).toUpperCase()}</span>
                <span className="chat-item-main">
                  <b>{c.client_name}</b>
                  <small>
                    {!c.last.from_client && "Вы: "}
                    {c.last.via === "telegram" && <TelegramIcon size={11} aria-label="из Telegram" />}{" "}
                    {c.last.body}
                  </small>
                </span>
                <span className="chat-item-side">
                  <small>{when(c.last.created_at)}</small>
                  {c.unread > 0 && <em>{c.unread}</em>}
                </span>
              </Link>
            ))
          ) : (
            <Empty>Клиенты пока не писали</Empty>
          )}
        </section>
        {selected ? (
          <Thread key={selected} clientId={selected} name={name} />
        ) : (
          <section className="chat-thread card chat-placeholder">
            <Empty>Выберите переписку слева или откройте чат из карточки клиента</Empty>
          </section>
        )}
      </div>
    </>
  );
}
