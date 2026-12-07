import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { SendHorizontal } from "lucide-react";
import { toast } from "sonner";
import { fetchBotStatuses, sessionHealth } from "@/lib/bot-status";
import { OutboxMissingError, queueMessage, type OutboxMessage } from "@/lib/outbox";

/** The longest message the bot sends (the table refuses longer). */
const MAX = 4000;

/**
 * «اكتب رسالة» under a conversation, like WhatsApp: the bot sends what you write from the sending
 * number that talks to this chat, within seconds. Enter sends on a computer (Shift+Enter: a new
 * line); on a phone the keyboard's Enter is a new line and the button sends.
 */
export function Composer({
  leadId,
  phone,
  outboxKey,
  takesOver,
  missingSql,
}: {
  leadId: string;
  /** the chat's number: the clinic's, or its management's */
  phone: string;
  /** the query of this chat's messages written on the site */
  outboxKey: readonly unknown[];
  /** writing here leaves the clinic to you (the bot stops its script with it) */
  takesOver: boolean;
  /** the SQL of 0014_outbox.sql hasn't run yet */
  missingSql: boolean;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  // Whether a WhatsApp number of the bot is connected (the header badge reads the same)
  const bot = useQuery({
    queryKey: ["bot-statuses"],
    queryFn: fetchBotStatuses,
    refetchInterval: 60_000,
    retry: false,
  });
  const botAway = !!bot.data && !bot.data.some((s) => sessionHealth(s) === "connected");

  // The field grows with what you write, up to a few lines, like WhatsApp's
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  const send = useMutation({
    mutationFn: (body: string) => queueMessage(leadId, phone, body),
    // shown at once with a clock, before the database answers
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: outboxKey });
      const before = qc.getQueryData<OutboxMessage[]>(outboxKey);
      const now = new Date().toISOString();
      qc.setQueryData<OutboxMessage[]>(outboxKey, (list = []) => [
        ...list,
        {
          id: `new-${now}`,
          body: body.trim(),
          status: "pending",
          error: null,
          created_at: now,
          sent_at: null,
          wa_id: null,
        },
      ]);
      return { before };
    },
    onError: (error, body, context) => {
      qc.setQueryData(outboxKey, context?.before);
      // what you wrote comes back, so nothing is lost
      setText((now) => now || body);
      toast.error(
        error instanceof OutboxMissingError
          ? "عشان تبعت من الموقع شغّل كود drizzle/migrations/0014_outbox.sql في Supabase"
          : "الرسالة ما اتسجلتش — جرّب تاني",
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: outboxKey }),
  });

  const body = text.trim();
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!body || body.length > MAX || missingSql) return;
    send.mutate(body);
    setText("");
    field.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    // a phone's keyboard: Enter is a new line, the button sends
    if (window.matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    submit();
  };

  const note = missingSql
    ? "عشان تبعت من هنا، شغّل كود drizzle/migrations/0014_outbox.sql في Supabase (SQL Editor)."
    : botAway
      ? "البوت مش متصل بواتساب دلوقتي: اللي هتكتبه هيستنى 3 دقايق، ولو ما رجعش مش هيتبعت."
      : takesOver && (focused || body)
        ? "أول ما تبعت من هنا، البوت هيسيب العيادة دي ليك ومش هيكمّل معاها الرسايل."
        : null;

  return (
    <form
      onSubmit={submit}
      data-testid="composer"
      className="px-3 pt-1 pb-3 sm:px-5 sm:pb-4"
      aria-label="اكتب رسالة"
    >
      {note ? (
        <p
          className={`mx-auto mb-2 w-fit max-w-full rounded-lg bg-bubble-in/95 px-3 py-1.5 text-center text-xs leading-relaxed shadow-sm ${
            missingSql || botAway ? "text-accent" : "text-muted-foreground"
          }`}
        >
          {note}
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <label className="flex min-h-12 min-w-0 flex-1 items-center rounded-3xl bg-bubble-in px-4 shadow-sm ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring">
          <span className="sr-only">اكتب رسالة</span>
          <textarea
            ref={field}
            rows={1}
            value={text}
            maxLength={MAX}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            disabled={missingSql}
            placeholder="اكتب رسالة"
            enterKeyHint="enter"
            dir="auto"
            className="max-h-36 w-full resize-none bg-transparent py-3 text-base leading-6 text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed sm:text-[15px]"
          />
        </label>
        <button
          type="submit"
          disabled={!body || missingSql}
          aria-label="إرسال"
          title="إرسال"
          className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm transition-[opacity,transform] hover:bg-primary/90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {/* points the way the message goes: left, in Arabic */}
          <SendHorizontal className="size-5 -scale-x-100" aria-hidden />
        </button>
      </div>
    </form>
  );
}
