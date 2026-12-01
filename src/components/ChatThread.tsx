import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import {
  fullTime,
  messageLabel,
  samePhone,
  type ReplyLead,
  type ThreadMessage,
} from "@/lib/replies";

const AUTHOR_LABEL: Record<string, string> = { bot: "البوت", me: "إنت", clinic: "العيادة" };

/**
 * A saved WhatsApp conversation, like WhatsApp: theirs on one side, ours (the bot / you) on the
 * other, the latest at the bottom. `load` decides which chat: a clinic's whole record, only its
 * own chat, or only the management number's chat.
 */
export function ChatThread({
  queryKey,
  load,
  lead,
  empty,
}: {
  queryKey: readonly unknown[];
  load: () => Promise<ThreadMessage[]>;
  /** to tell the clinic's chat from its management number's */
  lead: Pick<ReplyLead, "phone" | "manager_phone">;
  empty: string;
}) {
  const thread = useQuery({ queryKey, queryFn: load, refetchInterval: 30_000 });
  const box = useRef<HTMLDivElement>(null);
  const count = thread.data?.length ?? 0;
  useEffect(() => {
    // Open at the latest message, like WhatsApp
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count]);

  if (thread.isLoading) return <p className="text-xs text-muted-foreground">بنحمّل المحادثة…</p>;
  if (thread.error) return <p className="text-xs text-accent">تعذّر تحميل المحادثة.</p>;
  if (!count) return <p className="text-xs text-muted-foreground">{empty}</p>;

  const managerChat = (m: ThreadMessage) =>
    samePhone(m.chat_phone, lead.manager_phone) && !samePhone(m.chat_phone, lead.phone);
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
      className="flex max-h-[28rem] flex-col gap-2 overflow-y-auto rounded-xl bg-background/60 p-3 ring-1 ring-border"
    >
      {(thread.data ?? []).map((m) => {
        const theirs = m.author === "clinic";
        return (
          <div
            key={m.id}
            className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${
              theirs
                ? `self-start bg-card ring-1 ring-border ${m.auto ? "opacity-70" : ""}`
                : m.author === "bot"
                  ? "self-end bg-primary/10"
                  : "self-end bg-success text-success-foreground"
            }`}
          >
            <div className="mb-0.5 flex flex-wrap items-center gap-x-2 text-[10px] opacity-75">
              <span className="font-semibold">
                {who(m)}
                {!theirs && managerChat(m) ? " ← الإدارة" : ""}
              </span>
              {m.auto ? <span className="rounded bg-muted px-1">رد آلي</span> : null}
              <span title={fullTime(m.sent_at)}>{fullTime(m.sent_at)}</span>
            </div>
            <p className="break-words whitespace-pre-line">{messageLabel(m.kind, m.body)}</p>
          </div>
        );
      })}
    </div>
  );
}
