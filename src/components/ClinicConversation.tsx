import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { toast } from "sonner";
import { ManagerNumberIcon } from "@/components/Brand";
import { ChatThread } from "@/components/ChatThread";
import { Composer } from "@/components/Composer";
import { Avatar, ChatTabs, ChatThemeSwitch, NumberActions } from "@/components/Inbox";
import {
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_TONE,
  setLeadStatus,
  TAKEN_OVER,
  type LeadStatus,
} from "@/lib/leads";
import {
  chatKey,
  dropMessage,
  fetchOutbox,
  OutboxMissingError,
  outboxState,
  retryMessage,
  type OutboxMessage,
} from "@/lib/outbox";
import {
  fetchChat,
  fetchThread,
  parsePhoneInput,
  samePhone,
  setManagerPhone,
  type ReplyLead,
} from "@/lib/replies";

/** Every list a clinic's status or management number shows up in. */
const LEAD_LISTS = [["leads"], ["lead-classes"]];

/**
 * One clinic's conversation («تصنيف العملاء»): its name and number, its status, its
 * management number (add / change), and the chat with the clinic or with the management.
 */
export function ClinicConversation({
  lead: l,
  badge,
  startTab = "clinic",
  onBack,
}: {
  lead: ReplyLead;
  badge?: ReactNode;
  /** which chat shows first (the management's only when the clinic gave a number) */
  startTab?: "clinic" | "manager";
  /** back to the list (a phone, where the conversation covers it) */
  onBack?: () => void;
}) {
  const qc = useQueryClient();
  const refresh = () => LEAD_LISTS.forEach((queryKey) => qc.invalidateQueries({ queryKey }));

  const changeStatus = useMutation({
    mutationFn: (status: LeadStatus) => setLeadStatus(l.id, status),
    onSuccess: () => {
      refresh();
      toast.success("اتغيّرت الحالة");
    },
    onError: () => toast.error("تعذّر تغيير الحالة"),
  });

  const changeManager = useMutation({
    mutationFn: (phone: string | null) => setManagerPhone(l.id, phone),
    onSuccess: (_, phone) => {
      refresh();
      toast.success(phone ? "اتحفظ رقم الإدارة" : "اتشال رقم الإدارة");
    },
    onError: () => toast.error("تعذّر حفظ الرقم"),
  });

  const editManager = () => {
    const typed = window.prompt("رقم الإدارة (سيبه فاضي عشان تشيله)", l.manager_phone ?? "");
    if (typed === null) return;
    const phone = parsePhoneInput(typed);
    if (phone === null) {
      toast.error("الرقم مش واضح — اكتبه زي 0501234567 أو ‎+966501234567");
      return;
    }
    changeManager.mutate(phone || null);
  };

  const [tab, setTab] = useState<"clinic" | "manager">(l.manager_phone ? startTab : "clinic");
  const chatPhone = tab === "manager" && l.manager_phone ? l.manager_phone : l.phone;

  // What you write here, until the bot sent it (every 2 seconds while one waits)
  const outboxKey = ["outbox", l.id, chatKey(chatPhone)] as const;
  const outbox = useQuery({
    queryKey: outboxKey,
    queryFn: () => fetchOutbox(l.id, chatPhone),
    refetchInterval: (q) =>
      q.state.data?.some((m) => outboxState(m) === "waiting") ? 2000 : false,
    retry: false,
  });
  const reloadOutbox = () => qc.invalidateQueries({ queryKey: outboxKey });
  // One went out: the clinic's last message (and maybe its state: yours now) changed in the lists
  const sentCount = outbox.data?.filter((m) => m.status === "sent").length ?? 0;
  useEffect(() => {
    if (sentCount) LEAD_LISTS.forEach((queryKey) => void qc.invalidateQueries({ queryKey }));
  }, [sentCount, qc]);
  const retry = useMutation({
    mutationFn: (m: OutboxMessage) => retryMessage(m.id),
    onSuccess: (done) => {
      if (!done) toast.info("الرسالة بتتبعت دلوقتي");
      void reloadOutbox();
    },
    onError: () => toast.error("تعذّر — جرّب تاني"),
  });
  const drop = useMutation({
    mutationFn: (m: OutboxMessage) => dropMessage(m.id),
    onSuccess: (done) => {
      if (!done) toast.info("الرسالة بتتبعت دلوقتي، مينفعش تتمسح");
      void reloadOutbox();
    },
    onError: () => toast.error("تعذّر المسح — جرّب تاني"),
  });
  return (
    <>
      <header className="space-y-3 border-b border-border bg-card/80 px-3 py-3 sm:px-4">
        <div className="flex items-start gap-2 sm:gap-3">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="رجوع للقايمة"
              title="رجوع للقايمة"
              className="-ms-1 grid size-10 shrink-0 place-items-center rounded-full text-primary transition-colors hover:bg-muted lg:hidden"
            >
              <ArrowRight className="size-5" aria-hidden />
            </button>
          ) : null}
          <Avatar name={l.name || l.phone} className="size-11 text-base max-sm:hidden" />
          <div className="min-w-0 flex-1">
            <h2
              className="line-clamp-2 text-base leading-snug font-semibold"
              title={l.name || l.phone}
            >
              {l.name || l.phone}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
              {l.city ? (
                <>
                  <span>{l.city}</span>
                  <span aria-hidden>·</span>
                </>
              ) : null}
              <span className="num" dir="ltr">
                {l.phone}
              </span>
              {badge}
            </div>
          </div>
          <select
            value={l.status}
            onChange={(e) => changeStatus.mutate(e.target.value as LeadStatus)}
            aria-label="حالة العيادة"
            title="حالة العيادة"
            className={`h-9 shrink-0 rounded-lg px-2.5 text-xs font-medium ring-1 ring-border outline-none focus:ring-2 focus:ring-ring ${STATUS_TONE[l.status]}`}
          >
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <NumberActions phone={l.phone} who="العيادة" call={false} />
          {l.manager_phone ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-xl bg-success/60 py-1 ps-3 pe-1 ring-1 ring-success-foreground/15">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success-foreground">
                <ManagerNumberIcon className="size-3.5" /> رقم الإدارة
              </span>
              <span className="num text-sm font-semibold" dir="ltr" data-testid="manager-phone">
                {l.manager_phone}
              </span>
              <NumberActions phone={l.manager_phone} who="الإدارة" onEdit={editManager} />
            </div>
          ) : (
            // no management chat, so no tabs row: the dark-mode switch sits here
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={editManager}
                title="العيادة لسه ما بعتتش رقم الإدارة: اكتبه هنا لو وصلك"
                className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-foreground/25 px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-primary"
              >
                <Plus className="size-3.5" aria-hidden /> إضافة رقم الإدارة
              </button>
              <ChatThemeSwitch />
            </span>
          )}
        </div>

        {l.manager_phone ? (
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 sm:flex-none">
              <ChatTabs
                tabs={[
                  { value: "clinic" as const, label: "مع العيادة" },
                  { value: "manager" as const, label: "مع الإدارة" },
                ]}
                value={tab}
                onChange={setTab}
              />
            </div>
            <span className="ms-auto">
              <ChatThemeSwitch />
            </span>
          </div>
        ) : null}
      </header>
      <ChatThread
        key={tab}
        queryKey={["thread", l.id, tab, chatPhone]}
        load={async () =>
          tab === "manager"
            ? // the management number's chat, whichever clinic it is saved on (a chain shares one)
              fetchChat(chatPhone)
            : (await fetchThread(l.id)).filter((m) => samePhone(m.chat_phone, chatPhone))
        }
        lead={l}
        boxClassName="min-h-0 flex-1"
        outgoing={{
          messages: outbox.data ?? [],
          onRetry: (m) => retry.mutate(m),
          onDrop: (m) => drop.mutate(m),
        }}
        footer={
          <Composer
            key={chatPhone}
            leadId={l.id}
            phone={chatPhone}
            outboxKey={outboxKey}
            takesOver={tab === "clinic" && (l.step ?? 0) < TAKEN_OVER}
            missingSql={outbox.error instanceof OutboxMissingError}
          />
        }
        empty={
          tab === "manager"
            ? "لسه مفيش رسايل مع رقم الإدارة ده."
            : "مفيش رسايل متسجلة للعيادة دي لسه. البوت بيسجّل من أول ما اتحدّث."
        }
      />
    </>
  );
}
