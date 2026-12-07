import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useRef } from "react";
import { Bot, UserRound, Zap } from "lucide-react";
import { MessageText } from "@/components/MessageText";
import { chatWall, useChatTheme } from "@/lib/chat-theme";
import { clockTime, fullTime, samePhone, type ReplyLead, type ThreadMessage } from "@/lib/replies";

const dayLabel = new Intl.DateTimeFormat("ar-EG", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const dayOf = (iso: string) => new Date(iso).toDateString();
/** Messages this close together from the same sender read as one group: one name, one tail. */
const GROUP_GAP_MS = 10 * 60_000;

const BUBBLE = {
  clinic: "self-start bg-bubble-in",
  bot: "self-end bg-bubble-bot",
  me: "self-end bg-bubble-out",
} as const;

/**
 * A saved WhatsApp conversation, drawn like WhatsApp: a tinted wall, a chip for each day, theirs
 * white on the right, ours on the left (the bot teal, you green), messages from the same sender
 * grouped under one name and one tail, the latest at the bottom (the box opens scrolled to it).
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
  const [theme] = useChatTheme();
  const count = messages.length;
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count]);

  if (!count)
    return (
      <div className={`${chatWall(theme)} grid place-items-center p-6 ${boxClassName}`}>
        <p className="max-w-xs rounded-xl bg-bubble-in px-4 py-2.5 text-center text-sm leading-relaxed text-muted-foreground shadow-sm">
          {empty}
        </p>
      </div>
    );

  const managerChat = (m: ThreadMessage) =>
    samePhone(m.chat_phone, lead.manager_phone) && !samePhone(m.chat_phone, lead.phone);
  // Their name, and «← الإدارة» on ours, only when the clinic's and the management's chats are mixed
  const mixed = messages.some(managerChat) && messages.some((m) => !managerChat(m));
  // who wrote it, for grouping: an auto reply is a group of its own
  const sender = (m: ThreadMessage) =>
    `${m.author === "clinic" ? (managerChat(m) ? "manager" : "clinic") : m.author}${m.auto ? "-auto" : ""}`;

  return (
    <div
      ref={box}
      data-testid="thread"
      className={`${chatWall(theme)} flex flex-col overflow-y-auto overscroll-contain px-4 pt-2 pb-4 sm:px-6 ${boxClassName}`}
    >
      {messages.map((m, i) => {
        const prev = messages[i - 1];
        const newDay = !prev || dayOf(m.sent_at) !== dayOf(prev.sent_at);
        const first =
          !prev ||
          newDay ||
          sender(prev) !== sender(m) ||
          new Date(m.sent_at).getTime() - new Date(prev.sent_at).getTime() > GROUP_GAP_MS;
        const theirs = m.author === "clinic";
        const look = BUBBLE[m.author as keyof typeof BUBBLE] ?? BUBBLE.me;
        return (
          <Fragment key={m.id}>
            {newDay ? (
              <div className="my-3 self-center rounded-lg bg-bubble-in/90 px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm">
                {dayLabel.format(new Date(m.sent_at))}
              </div>
            ) : null}
            <div
              data-testid="thread-message"
              className={`bubble max-w-[85%] rounded-xl px-3 pt-1.5 pb-2 text-sm leading-relaxed text-foreground sm:max-w-[75%] ${look} ${
                first
                  ? `${m.auto ? "" : theirs ? "tail-right" : "tail-left"} ${newDay ? "" : "mt-3"}`
                  : "mt-1"
              } ${m.auto ? "border border-dashed border-foreground/25" : ""}`}
            >
              {first || m.auto ? (
                <div className="mb-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  {first ? <Sender m={m} mixed={mixed} manager={managerChat(m)} /> : null}
                  {m.auto ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      <Zap className="size-3" aria-hidden /> رد آلي
                    </span>
                  ) : null}
                </div>
              ) : null}
              <div
                className={`break-words whitespace-pre-line ${m.auto ? "text-foreground/80" : ""}`}
              >
                <MessageText kind={m.kind} body={m.body} block />
                {/* room for the time on the last line, like WhatsApp */}
                <span aria-hidden className="inline-block w-14" />
              </div>
              <time
                dateTime={m.sent_at}
                title={fullTime(m.sent_at)}
                className="absolute bottom-1.5 left-2.5 text-[11px] leading-none text-muted-foreground"
              >
                {clockTime(m.sent_at)}
              </time>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/** The name over the first message of a group: «البوت» / «إنت»; theirs only in a mixed chat. */
function Sender({ m, mixed, manager }: { m: ThreadMessage; mixed: boolean; manager: boolean }) {
  const to = mixed && manager ? " ← الإدارة" : "";
  if (m.author === "bot")
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-primary">
        <Bot className="size-3.5" aria-hidden /> البوت{to}
      </span>
    );
  if (m.author === "me")
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-success-foreground">
        <UserRound className="size-3.5" aria-hidden /> إنت{to}
      </span>
    );
  if (!mixed) return null;
  return (
    <span className="font-semibold text-info-foreground">{manager ? "الإدارة" : "العيادة"}</span>
  );
}

/** Bubbles that stand in for a conversation while it loads. */
function LoadingWall({ className }: { className: string }) {
  const [theme] = useChatTheme();
  const widths = ["w-2/5", "w-3/5", "w-1/3", "w-1/2"];
  return (
    <div
      className={`${chatWall(theme)} flex flex-col gap-3 px-4 py-4 sm:px-6 ${className}`}
      aria-busy="true"
      aria-label="بنحمّل المحادثة"
    >
      {widths.map((w, i) => (
        <div
          key={w}
          className={`h-10 animate-pulse rounded-xl bg-bubble-in/80 ${w} ${i % 2 ? "self-end" : "self-start"}`}
        />
      ))}
    </div>
  );
}

/** A conversation loaded when it is opened: `load` decides which chat. */
export function ChatThread({
  queryKey,
  load,
  lead,
  empty,
  boxClassName = "max-h-[28rem]",
}: {
  queryKey: readonly unknown[];
  load: () => Promise<ThreadMessage[]>;
  lead: Pick<ReplyLead, "phone" | "manager_phone">;
  empty: string;
  boxClassName?: string;
}) {
  const thread = useQuery({ queryKey, queryFn: load, refetchInterval: 30_000 });
  const [theme] = useChatTheme();
  if (thread.isLoading) return <LoadingWall className={boxClassName} />;
  if (thread.error)
    return (
      <div className={`${chatWall(theme)} grid place-items-center p-6 ${boxClassName}`}>
        <p className="rounded-xl bg-bubble-in px-4 py-2.5 text-sm text-accent shadow-sm">
          تعذّر تحميل المحادثة. هنحاول تاني لوحدنا.
        </p>
      </div>
    );
  return (
    <ChatMessages
      messages={thread.data ?? []}
      lead={lead}
      empty={empty}
      boxClassName={boxClassName}
    />
  );
}
