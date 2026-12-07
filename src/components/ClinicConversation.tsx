import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { ChatThread } from "@/components/ChatThread";
import { ChatTabs, NumberActions, plainPill } from "@/components/Inbox";
import {
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_TONE,
  setLeadStatus,
  type LeadStatus,
} from "@/lib/leads";
import {
  fetchChat,
  fetchThread,
  parsePhoneInput,
  samePhone,
  setManagerPhone,
  type ReplyLead,
} from "@/lib/replies";

/** Every list a clinic's status or management number shows up in. */
const LEAD_LISTS = [["reply-leads"], ["leads"], ["manager-leads"], ["lead-classes"]];

/**
 * One clinic's conversation («الردود», «تصنيف العملاء»): its name and number, its status, its
 * management number (add / change), and the chat with the clinic or with the management.
 */
export function ClinicConversation({
  lead: l,
  badge,
  startTab = "clinic",
}: {
  lead: ReplyLead;
  badge?: ReactNode;
  /** which chat shows first (the management's only when the clinic gave a number) */
  startTab?: "clinic" | "manager";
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
  return (
    <>
      <header className="space-y-2.5 border-b border-border p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-base font-semibold">{l.name || l.phone}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              {l.city ? <span>{l.city}</span> : null}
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
            className={`rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none ring-1 ring-border focus:ring-2 focus:ring-ring ${STATUS_TONE[l.status]}`}
          >
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <NumberActions phone={l.phone} who="العيادة" call={false} />
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl bg-muted/50 px-3 py-2 ring-1 ring-border">
          <span className="text-xs font-medium text-muted-foreground">رقم الإدارة</span>
          {l.manager_phone ? (
            <>
              <span className="num text-sm font-semibold" dir="ltr" data-testid="manager-phone">
                {l.manager_phone}
              </span>
              <NumberActions phone={l.manager_phone} who="الإدارة" onEdit={editManager} />
            </>
          ) : (
            <>
              <span className="text-xs text-muted-foreground">لسه ما بعتتهوش</span>
              <button type="button" onClick={editManager} className={plainPill}>
                <Pencil className="size-3.5" aria-hidden /> إضافة رقم
              </button>
            </>
          )}
        </div>
        <ChatTabs
          tabs={[
            { value: "clinic" as const, label: "مع العيادة" },
            ...(l.manager_phone ? [{ value: "manager" as const, label: "مع الإدارة" }] : []),
          ]}
          value={tab}
          onChange={setTab}
        />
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
        boxClassName="max-lg:max-h-[65dvh] lg:min-h-0 lg:flex-1"
        empty={
          tab === "manager"
            ? "لسه مفيش رسايل مع رقم الإدارة ده."
            : "مفيش رسايل متسجلة للعيادة دي لسه. البوت بيسجّل من أول ما اتحدّث."
        }
      />
    </>
  );
}
