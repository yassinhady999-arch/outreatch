import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { Bot, Check, CircleAlert, Clock3, UserRound, Zap } from "lucide-react";
import { MessageText } from "@/components/MessageText";
import { chatWall, useChatTheme } from "@/lib/chat-theme";
import { canRetry, outboxError, outboxState, type OutboxMessage } from "@/lib/outbox";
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

/** What you wrote on the site, until it shows up in the conversation itself. */
export type Outgoing = {
  messages: OutboxMessage[];
  onRetry: (m: OutboxMessage) => void;
  onDrop: (m: OutboxMessage) => void;
};

/**
 * A saved WhatsApp conversation, drawn like WhatsApp: a tinted wall, a chip for each day, theirs
 * white on the right, ours on the left (the bot teal, you green), messages from the same sender
 * grouped under one name and one tail, the latest at the bottom (the box opens scrolled to it).
 * Under it, what you wrote on the site and the field to write (`footer`).
 */
export function ChatMessages({
  messages,
  lead,
  empty,
  boxClassName = "max-h-[28rem]",
  outgoing,
  footer,
}: {
  messages: ThreadMessage[];
  /** to tell the clinic's chat from its management number's */
  lead: Pick<ReplyLead, "phone" | "manager_phone">;
  empty: string;
  /** size of the conversation (the wall, with the field under it) */
  boxClassName?: string;
  outgoing?: Outgoing | undefined;
  footer?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [theme] = useChatTheme();
  // one you wrote shows once, from the record as soon as it is there
  const recorded = new Set(messages.map((m) => m.wa_id));
  const mine = (outgoing?.messages ?? []).filter((m) => !m.wa_id || !recorded.has(m.wa_id));
  const count = messages.length;
  const last = mine.at(-1);
  // to the bottom when a message comes in or you write one, and when one of yours changes state
  const lastKey = `${count}:${mine.length}:${last?.id}:${last ? outboxState(last) : ""}`;
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lastKey]);

  if (!count && !mine.length)
    return (
      <div className={`${chatWall(theme)} flex flex-col ${boxClassName}`}>
        <div className="grid min-h-0 flex-1 place-items-center p-6">
          <p className="max-w-xs rounded-xl bg-bubble-in px-4 py-2.5 text-center text-sm leading-relaxed text-muted-foreground shadow-sm">
            {empty}
          </p>
        </div>
        {footer}
      </div>
    );

  const managerChat = (m: ThreadMessage) =>
    samePhone(m.chat_phone, lead.manager_phone) && !samePhone(m.chat_phone, lead.phone);
  // Their name, and «← الإدارة» on ours, only when the clinic's and the management's chats are mixed
  const mixed = messages.some(managerChat) && messages.some((m) => !managerChat(m));
  // who wrote it, for grouping: an auto reply is a group of its own
  const sender = (m: ThreadMessage) =>
    `${m.author === "clinic" ? (managerChat(m) ? "manager" : "clinic") : m.author}${m.auto ? "-auto" : ""}`;
  const lastRecorded = messages.at(-1);
  // yours right after one of yours: the same group
  const joinsGroup =
    lastRecorded?.author === "me" &&
    !!mine[0] &&
    new Date(mine[0].created_at).getTime() - new Date(lastRecorded.sent_at).getTime() <=
      GROUP_GAP_MS;

  return (
    <div className={`${chatWall(theme)} flex flex-col ${boxClassName}`}>
      <div
        ref={box}
        data-testid="thread"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pt-2 pb-4 sm:px-6"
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
              {newDay ? <DayChip iso={m.sent_at} /> : null}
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
        {mine.map((m, i) => (
          <OutgoingBubble
            key={m.id}
            m={m}
            first={i === 0 && !joinsGroup}
            newDay={newDayAfter(i === 0 ? lastRecorded?.sent_at : mine[i - 1]?.created_at, m)}
            onRetry={outgoing?.onRetry ?? ignore}
            onDrop={outgoing?.onDrop ?? ignore}
          />
        ))}
      </div>
      {footer}
    </div>
  );
}

const ignore = () => {};
/** One you wrote starts a new day after the message before it (`prev`: its time). */
const newDayAfter = (prev: string | undefined, m: OutboxMessage) =>
  !prev || dayOf(prev) !== dayOf(m.sent_at ?? m.created_at);

function DayChip({ iso }: { iso: string }) {
  return (
    <div className="my-3 self-center rounded-lg bg-bubble-in/90 px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm">
      {dayLabel.format(new Date(iso))}
    </div>
  );
}

/** One you wrote on the site: a clock while the bot sends it, a tick once sent, or why it wasn't. */
function OutgoingBubble({
  m,
  first,
  newDay,
  onRetry,
  onDrop,
}: {
  m: OutboxMessage;
  first: boolean;
  newDay: boolean;
  onRetry: (m: OutboxMessage) => void;
  onDrop: (m: OutboxMessage) => void;
}) {
  const state = outboxState(m);
  const at = m.sent_at ?? m.created_at;
  return (
    <>
      {newDay ? <DayChip iso={at} /> : null}
      <div
        data-testid="outbox-message"
        data-state={state}
        className={`bubble max-w-[85%] self-end rounded-xl bg-bubble-out px-3 pt-1.5 pb-2 text-sm leading-relaxed text-foreground sm:max-w-[75%] ${
          first || newDay ? `tail-left ${newDay ? "" : "mt-3"}` : "mt-1"
        }`}
      >
        {first || newDay ? (
          <div className="mb-0.5 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-success-foreground">
              <UserRound className="size-3.5" aria-hidden /> إنت
            </span>
          </div>
        ) : null}
        <div className="break-words whitespace-pre-line">
          {m.body}
          <span aria-hidden className="inline-block w-[4.5rem]" />
        </div>
        <span className="absolute bottom-1.5 left-2.5 inline-flex items-center gap-1 text-[11px] leading-none text-muted-foreground">
          <time dateTime={at} title={fullTime(at)}>
            {clockTime(at)}
          </time>
          {state === "waiting" ? (
            <Clock3 className="size-3.5" aria-label="بتتبعت" role="img" />
          ) : state === "sent" ? (
            <Check className="size-3.5" aria-label="اتبعتت" role="img" />
          ) : (
            <CircleAlert className="size-3.5 text-destructive" aria-label="ما اتبعتتش" role="img" />
          )}
        </span>
      </div>
      {state === "failed" ? (
        <div
          role="alert"
          className="mt-1.5 flex max-w-[85%] flex-wrap items-center gap-x-3 gap-y-1 self-end rounded-lg bg-bubble-in/95 px-3 py-1.5 text-xs shadow-sm sm:max-w-[75%]"
        >
          <span className="text-destructive">{outboxError(m)}</span>
          <span className="flex items-center gap-1">
            {canRetry(m) ? (
              <button
                type="button"
                onClick={() => onRetry(m)}
                className="rounded-md px-2 py-1 font-semibold text-primary transition-colors hover:bg-muted"
              >
                ابعتها تاني
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onDrop(m)}
              className="rounded-md px-2 py-1 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              امسحها
            </button>
          </span>
        </div>
      ) : null}
    </>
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
function LoadingWall({ className, footer }: { className: string; footer?: ReactNode }) {
  const [theme] = useChatTheme();
  const widths = ["w-2/5", "w-3/5", "w-1/3", "w-1/2"];
  return (
    <div className={`${chatWall(theme)} flex flex-col ${className}`}>
      <div
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-4 py-4 sm:px-6"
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
      {footer}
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
  outgoing,
  footer,
}: {
  queryKey: readonly unknown[];
  load: () => Promise<ThreadMessage[]>;
  lead: Pick<ReplyLead, "phone" | "manager_phone">;
  empty: string;
  boxClassName?: string;
  outgoing?: Outgoing | undefined;
  footer?: ReactNode;
}) {
  const thread = useQuery({ queryKey, queryFn: load, refetchInterval: 30_000 });
  const [theme] = useChatTheme();
  // One you wrote just went out: the bot keeps it in the record, so read the conversation again
  const recorded = new Set((thread.data ?? []).map((m) => m.wa_id));
  const justSent = (outgoing?.messages ?? [])
    .filter((m) => m.status === "sent" && m.wa_id && !recorded.has(m.wa_id))
    .map((m) => m.id)
    .join();
  const { refetch } = thread;
  useEffect(() => {
    if (justSent) void refetch();
  }, [justSent, refetch]);

  if (thread.isLoading) return <LoadingWall className={boxClassName} footer={footer} />;
  if (thread.error)
    return (
      <div className={`${chatWall(theme)} flex flex-col ${boxClassName}`}>
        <div className="grid min-h-0 flex-1 place-items-center p-6">
          <p className="rounded-xl bg-bubble-in px-4 py-2.5 text-sm text-accent shadow-sm">
            تعذّر تحميل المحادثة. هنحاول تاني لوحدنا.
          </p>
        </div>
        {footer}
      </div>
    );
  return (
    <ChatMessages
      messages={thread.data ?? []}
      lead={lead}
      empty={empty}
      boxClassName={boxClassName}
      outgoing={outgoing}
      footer={footer}
    />
  );
}
