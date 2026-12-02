import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { ChatThread } from "@/components/ChatThread";
import {
  ChatTabs,
  InboxLayout,
  InboxRow,
  ListHeader,
  NoConversation,
  NumberActions,
  plainPill,
} from "@/components/Inbox";
import {
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_TONE,
  setLeadStatus,
  whatsappNumber,
  type LeadStatus,
} from "@/lib/leads";
import {
  fetchChat,
  fetchReplyLeads,
  fetchThread,
  lastActivity,
  messageLabel,
  MissingSqlError,
  parsePhoneInput,
  samePhone,
  setManagerPhone,
  timeAgo,
  type ReplyLead,
} from "@/lib/replies";

export const Route = createFileRoute("/_authenticated/replies")({
  head: () => ({
    meta: [
      { title: "الردود — مِرسال" },
      {
        name: "description",
        content:
          "العيادات اللي ردّت، آخر رسالة من كل عيادة، ورقم الإدارة اللي بعتته، والمحادثة كاملة.",
      },
      { property: "og:title", content: "الردود — مِرسال" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: RepliesPage,
});

type Filter = "follow_up" | "waiting" | "manager" | "all";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "follow_up", label: "متابعة" },
  { value: "waiting", label: "مستنية ردك" },
  { value: "manager", label: "معاها رقم إدارة" },
  { value: "all", label: "كل اللي ردّوا" },
];

/**
 * The clinic wrote last (an auto-reply doesn't count) and is still open. Not a clinic that gave its
 * management number: the talk carries on with the management («أرقام الإدارة»).
 */
const isWaiting = (l: ReplyLead) =>
  l.last_msg_author === "clinic" &&
  !l.manager_phone &&
  l.status !== "not_interested" &&
  l.status !== "closed";

const matches: Record<Filter, (l: ReplyLead) => boolean> = {
  follow_up: (l) => l.status === "follow_up",
  waiting: isWaiting,
  manager: (l) => !!l.manager_phone,
  all: () => true,
};

function RepliesPage() {
  const qc = useQueryClient();
  const leads = useQuery({
    queryKey: ["reply-leads"],
    queryFn: fetchReplyLeads,
    // New replies show up on their own while the page is open
    refetchInterval: 30_000,
    retry: (count, error) => !(error instanceof MissingSqlError) && count < 2,
  });
  const [filter, setFilter] = useState<Filter>("follow_up");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const all = useMemo(() => leads.data ?? [], [leads.data]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        FILTERS.map((f) => [f.value, all.filter(matches[f.value]).length]),
      ) as Record<Filter, number>,
    [all],
  );
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return all.filter(
      (l) =>
        matches[filter](l) &&
        (!q ||
          (l.name ?? "").toLowerCase().includes(q) ||
          (l.city ?? "").toLowerCase().includes(q) ||
          (l.last_in_text ?? "").toLowerCase().includes(q) ||
          (digits.length >= 3 &&
            (whatsappNumber(l.phone).includes(digits) ||
              whatsappNumber(l.manager_phone ?? "").includes(digits)))),
    );
  }, [all, filter, query]);

  // On a computer the first conversation opens by itself; on a phone the list comes first
  useEffect(() => {
    if (selected || !rows.length) return;
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
      setSelected(rows[0]!.id);
    }
  }, [rows, selected]);

  const open = all.find((l) => l.id === selected) ?? null;

  const changeStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: LeadStatus }) => setLeadStatus(id, status),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reply-leads"] });
      qc.invalidateQueries({ queryKey: ["leads"] });
      toast.success("اتغيّرت الحالة");
    },
    onError: () => toast.error("تعذّر تغيير الحالة"),
  });

  const changeManager = useMutation({
    mutationFn: ({ id, phone }: { id: string; phone: string | null }) => setManagerPhone(id, phone),
    onSuccess: (_, v) => {
      qc.invalidateQueries({ queryKey: ["reply-leads"] });
      qc.invalidateQueries({ queryKey: ["manager-leads"] });
      toast.success(v.phone ? "اتحفظ رقم الإدارة" : "اتشال رقم الإدارة");
    },
    onError: () => toast.error("تعذّر حفظ الرقم"),
  });

  const editManager = (l: ReplyLead) => {
    const typed = window.prompt("رقم الإدارة (سيبه فاضي عشان تشيله)", l.manager_phone ?? "");
    if (typed === null) return;
    const phone = parsePhoneInput(typed);
    if (phone === null) {
      toast.error("الرقم مش واضح — اكتبه زي 0501234567 أو ‎+966501234567");
      return;
    }
    changeManager.mutate({ id: l.id, phone: phone || null });
  };

  const missing = leads.error instanceof MissingSqlError;

  return (
    <AppShell {...(counts.waiting ? { badge: `${counts.waiting} مستنية ردك` } : {})}>
      <div className="rise mt-6">
        <h1 className="text-xl font-semibold">الردود</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          العيادات اللي ردّت عليك. اختار عيادة من القايمة عشان تشوف محادثتها كاملة.
        </p>
      </div>

      {missing ? (
        <div className="glass rise mt-4 rounded-2xl p-6 text-sm leading-relaxed">
          <p className="font-semibold text-accent">الصفحة دي محتاجة خطوة واحدة في Supabase.</p>
          <p className="mt-2 text-muted-foreground">
            افتح Supabase ← SQL Editor، والصق محتوى الملف{" "}
            <span dir="ltr" className="num font-medium text-foreground">
              drizzle/migrations/0011_conversations.sql
            </span>{" "}
            ودوس Run مرة واحدة.
          </p>
        </div>
      ) : (
        <InboxLayout
          open={!!open}
          onBack={() => setSelected(null)}
          list={
            <>
              <ListHeader
                filters={FILTERS}
                value={filter}
                counts={counts}
                onChange={setFilter}
                query={query}
                onQuery={setQuery}
                placeholder="دوّر بالاسم أو الرقم أو المدينة"
              />
              <div className="min-h-0 flex-1 overflow-y-auto">
                {leads.isLoading ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">بنحمّل الردود…</p>
                ) : leads.error ? (
                  <p className="p-6 text-center text-sm text-accent">
                    تعذّر تحميل الردود. جرّب تاني بعد شوية.
                  </p>
                ) : rows.length === 0 ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">
                    {query
                      ? "مفيش نتايج للبحث ده."
                      : filter === "waiting"
                        ? "مفيش عيادة مستنية ردك دلوقتي."
                        : "مفيش عيادات هنا لسه."}
                  </p>
                ) : (
                  rows.map((l) => (
                    <InboxRow
                      key={l.id}
                      active={l.id === selected}
                      onSelect={() => setSelected(l.id)}
                      title={l.name || l.phone}
                      time={lastActivity(l) ? timeAgo(l.last_in_at ?? lastActivity(l)) : ""}
                      snippet={
                        l.last_in_at
                          ? messageLabel(l.last_in_kind, l.last_in_text)
                          : "ردّت قبل ما البوت يسجّل المحادثات"
                      }
                      badge={
                        isWaiting(l) ? (
                          <span className="shrink-0 rounded-full bg-warning px-2 py-0.5 text-[10px] font-medium text-warning-foreground">
                            مستنية ردك
                          </span>
                        ) : null
                      }
                      sub={
                        <>
                          {l.city ? `${l.city} · ` : ""}
                          {l.manager_phone ? "معاها رقم إدارة" : STATUS_LABEL[l.status]}
                        </>
                      }
                    />
                  ))
                )}
              </div>
            </>
          }
          conversation={
            open ? (
              <ClinicConversation
                key={open.id}
                lead={open}
                onStatus={(status) => changeStatus.mutate({ id: open.id, status })}
                onEditManager={() => editManager(open)}
              />
            ) : (
              <NoConversation text="اختار عيادة من القايمة عشان تشوف المحادثة." />
            )
          }
        />
      )}
    </AppShell>
  );
}

function ClinicConversation({
  lead: l,
  onStatus,
  onEditManager,
}: {
  lead: ReplyLead;
  onStatus: (status: LeadStatus) => void;
  onEditManager: () => void;
}) {
  const [tab, setTab] = useState<"clinic" | "manager">("clinic");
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
              {isWaiting(l) ? (
                <span className="rounded-full bg-warning px-2 py-0.5 text-[11px] font-medium text-warning-foreground">
                  مستنية ردك
                </span>
              ) : null}
            </div>
          </div>
          <select
            value={l.status}
            onChange={(e) => onStatus(e.target.value as LeadStatus)}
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
              <NumberActions phone={l.manager_phone} who="الإدارة" onEdit={onEditManager} />
            </>
          ) : (
            <>
              <span className="text-xs text-muted-foreground">لسه ما بعتتهوش</span>
              <button type="button" onClick={onEditManager} className={plainPill}>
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
