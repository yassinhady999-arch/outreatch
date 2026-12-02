import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useRef } from "react";
import {
  clockTime,
  fullTime,
  messageLabel,
  samePhone,
  type ReplyLead,
  type ThreadMessage,
} from "@/lib/replies";

const AUTHOR_LABEL: Record<string, string> = { bot: "البوت", me: "إنت", clinic: "العيادة" };
const dayLabel = new Intl.DateTimeFormat("ar-EG", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const dayOf = (iso: string) => new Date(iso).toDateString();

/**
 * A saved WhatsApp conversation, like WhatsApp: a divider for each day, theirs on one side, ours
 * (the bot / you) on the other, the latest at the bottom (the box opens scrolled to it).
 */
export function ChatMessages({
  messages,
  lead,
  empty,
  boxClassName = "max-h-[28rem]",
}: {
  messages: ThreadMessage[];
  /** to tell the clinic's chat from its management number's */
  lead: Pick<ReplyLead, "phone" | "manager_phone">;
  empty: string;
  /** size of the scrolling box */
  boxClassName?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const count = messages.length;
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count]);

  if (!count) return <p className="p-4 text-center text-sm text-muted-foreground">{empty}</p>;

  const managerChat = (m: ThreadMessage) =>
    samePhone(m.chat_phone, lead.manager_phone) && !samePhone(m.chat_phone, lead.phone);
  // «← الإدارة» on our messages only when the clinic's and the management's chats are mixed
  const mixed = messages.some(managerChat) && messages.some((m) => !managerChat(m));
  const who = (m: ThreadMessage) =>
    m.author !== "clinic"
      ? (AUTHOR_LABEL[m.author] ?? m.author)
      : managerChat(m)
        ? "الإدارة"
        : "العيادة";

  return (
    <div
      ref={box}
      data-testid="thread"
      className={`flex flex-col gap-2 overflow-y-auto bg-background/50 p-3 ${boxClassName}`}
    >
      {messages.map((m, i) => {
        const theirs = m.author === "clinic";
        const newDay = i === 0 || dayOf(m.sent_at) !== dayOf(messages[i - 1]!.sent_at);
        return (
          <Fragment key={m.id}>
            {newDay ? (
              <div className="my-1 self-center rounded-full bg-muted px-3 py-0.5 text-[11px] text-muted-foreground">
                {dayLabel.format(new Date(m.sent_at))}
              </div>
            ) : null}
            <div
              data-testid="thread-message"
              className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed shadow-sm ${
                theirs
                  ? `self-start rounded-tr-sm bg-card ring-1 ring-border ${m.auto ? "opacity-70" : ""}`
                  : m.author === "bot"
                    ? "self-end rounded-tl-sm bg-primary/10"
                    : "self-end rounded-tl-sm bg-success text-success-foreground"
              }`}
            >
              <div className="mb-0.5 flex flex-wrap items-center gap-x-2 text-[10px] opacity-75">
                <span className="font-semibold">
                  {who(m)}
                  {mixed && !theirs && managerChat(m) ? " ← الإدارة" : ""}
                </span>
                {m.auto ? <span className="rounded bg-muted px-1">رد آلي</span> : null}
              </div>
              <p className="break-words whitespace-pre-line">{messageLabel(m.kind, m.body)}</p>
              <div className="mt-0.5 text-left text-[10px] opacity-60" title={fullTime(m.sent_at)}>
                {clockTime(m.sent_at)}
              </div>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/** A conversation loaded when it is opened: `load` decides which chat. */
export function ChatThread({
  queryKey,
  load,
  lead,
  empty,
  boxClassName,
}: {
  queryKey: readonly unknown[];
  load: () => Promise<ThreadMessage[]>;
  lead: Pick<ReplyLead, "phone" | "manager_phone">;
  empty: string;
  boxClassName?: string;
}) {
  const thread = useQuery({ queryKey, queryFn: load, refetchInterval: 30_000 });
  if (thread.isLoading)
    return <p className="p-4 text-center text-sm text-muted-foreground">بنحمّل المحادثة…</p>;
  if (thread.error)
    return <p className="p-4 text-center text-sm text-accent">تعذّر تحميل المحادثة.</p>;
  return (
    <ChatMessages
      messages={thread.data ?? []}
      lead={lead}
      empty={empty}
      {...(boxClassName ? { boxClassName } : {})}
    />
  );
}
