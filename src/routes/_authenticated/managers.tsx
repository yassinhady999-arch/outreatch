import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { ChatMessages, ChatThread } from "@/components/ChatThread";
import {
  ChatTabs,
  InboxLayout,
  InboxRow,
  ListHeader,
  NoConversation,
  NumberActions,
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
  fetchChats,
  fetchManagerLeads,
  fetchThread,
  fullTime,
  managerCards,
  messageLabel,
  MissingSqlError,
  parsePhoneInput,
  samePhone,
  setManagerPhone,
  timeAgo,
  type ManagerCard,
  type ManagerContact,
  type ReplyLead,
} from "@/lib/replies";

export const Route = createFileRoute("/_authenticated/managers")({
  head: () => ({
    meta: [
      { title: "أرقام الإدارة — مِرسال" },
      {
        name: "description",
        content: "أرقام الإدارة اللي العيادات بعتتها، والمحادثة مع كل رقم منهم، ومين مستني رد مين.",
      },
      { property: "og:title", content: "أرقام الإدارة — مِرسال" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: ManagersPage,
});

type Filter = "all" | ManagerContact;

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "الكل" },
  { value: "waiting_you", label: "ردّوا عليك" },
  { value: "waiting_them", label: "مستني ردهم" },
  { value: "none", label: "لسه ماكلّمتهمش" },
];

const CONTACT: Record<ManagerContact, { text: string; short: string; tone: string }> = {
  waiting_you: {
    text: "ردّ عليك — مستني ردك",
    short: "ردّ عليك",
    tone: "bg-warning text-warning-foreground",
  },
  waiting_them: {
    text: "كلّمته — مستني رده",
    short: "مستني رده",
    tone: "bg-info text-info-foreground",
  },
  none: { text: "لسه ماكلّمتهوش", short: "جديد", tone: "bg-muted text-muted-foreground" },
};

const authorOf = (author: string) =>
  author === "clinic" ? "" : author === "bot" ? "البوت: " : "إنت: ";

function ManagersPage() {
  const qc = useQueryClient();
  const leads = useQuery({
    queryKey: ["manager-leads"],
    queryFn: fetchManagerLeads,
    refetchInterval: 30_000,
    retry: (count, error) => !(error instanceof MissingSqlError) && count < 2,
  });
  const phones = useMemo(
    () => [
      ...new Set((leads.data ?? []).map((l) => l.manager_phone).filter((p): p is string => !!p)),
    ],
    [leads.data],
  );
  const chats = useQuery({
    queryKey: ["manager-chats", phones],
    queryFn: () => fetchChats(phones),
    enabled: phones.length > 0,
    refetchInterval: 30_000,
  });
  const cards = useMemo(
    () => managerCards(leads.data ?? [], chats.data ?? []),
    [leads.data, chats.data],
  );

  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = {
      all: cards.length,
      waiting_you: 0,
      none: 0,
      waiting_them: 0,
    };
    for (const card of cards) c[card.contact]++;
    return c;
  }, [cards]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return cards.filter(
      (c) =>
        (filter === "all" || c.contact === filter) &&
        (!q ||
          c.leads.some(
            (l) =>
              (l.name ?? "").toLowerCase().includes(q) || (l.city ?? "").toLowerCase().includes(q),
          ) ||
          (digits.length >= 3 && whatsappNumber(c.phone).includes(digits))),
    );
  }, [cards, filter, query]);

  // On a computer the first conversation opens by itself; on a phone the list comes first
  useEffect(() => {
    if (selected || !rows.length) return;
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
      setSelected(rows[0]!.phone);
    }
  }, [rows, selected]);

  const open = cards.find((c) => c.phone === selected) ?? null;

  const changeStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: LeadStatus }) => setLeadStatus(id, status),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["manager-leads"] });
      qc.invalidateQueries({ queryKey: ["reply-leads"] });
      toast.success("اتغيّرت الحالة");
    },
    onError: () => toast.error("تعذّر تغيير الحالة"),
  });

  const changePhone = useMutation({
    mutationFn: async ({ leads: ls, phone }: { leads: ReplyLead[]; phone: string | null }) => {
      for (const l of ls) await setManagerPhone(l.id, phone);
    },
    onSuccess: (_, v) => {
      setSelected(v.phone);
      qc.invalidateQueries({ queryKey: ["manager-leads"] });
      qc.invalidateQueries({ queryKey: ["reply-leads"] });
      toast.success(v.phone ? "اتحفظ رقم الإدارة" : "اتشال رقم الإدارة");
    },
    onError: () => toast.error("تعذّر حفظ الرقم"),
  });

  const editPhone = (card: ManagerCard) => {
    const typed = window.prompt("رقم الإدارة (سيبه فاضي عشان تشيله)", card.phone);
    if (typed === null) return;
    const phone = parsePhoneInput(typed);
    if (phone === null) {
      toast.error("الرقم مش واضح — اكتبه زي 0501234567 أو ‎+966501234567");
      return;
    }
    changePhone.mutate({ leads: card.leads, phone: phone || null });
  };

  const missing = leads.error instanceof MissingSqlError || chats.error instanceof MissingSqlError;
  const loading = leads.isLoading || (phones.length > 0 && chats.isLoading);

  return (
    <AppShell {...(counts.waiting_you ? { badge: `${counts.waiting_you} ردّوا عليك` } : {})}>
      <div className="rise mt-6">
        <h1 className="text-xl font-semibold">أرقام الإدارة</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          كل رقم إدارة بعتته عيادة. اختار رقم من القايمة عشان تشوف محادثتك معاه.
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
                placeholder="دوّر باسم العيادة أو الرقم"
              />
              <div className="min-h-0 flex-1 overflow-y-auto">
                {loading ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">بنحمّل الأرقام…</p>
                ) : leads.error || chats.error ? (
                  <p className="p-6 text-center text-sm text-accent">
                    تعذّر التحميل. جرّب تاني بعد شوية.
                  </p>
                ) : rows.length === 0 ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">
                    {query
                      ? "مفيش نتايج للبحث ده."
                      : cards.length === 0
                        ? "لسه مفيش أرقام إدارة. أول ما عيادة تبعت رقم، البوت بيسجّله هنا لوحده."
                        : "مفيش أرقام هنا."}
                  </p>
                ) : (
                  rows.map((c) => (
                    <InboxRow
                      key={c.phone}
                      active={c.phone === selected}
                      onSelect={() => setSelected(c.phone)}
                      title={c.leads.map((l) => l.name || l.phone).join(" / ")}
                      time={c.last ? timeAgo(c.last.sent_at) : ""}
                      snippet={
                        c.last
                          ? `${authorOf(c.last.author)}${messageLabel(c.last.kind, c.last.body)}`
                          : "لسه ماكلّمتهوش"
                      }
                      badge={
                        c.contact === "waiting_you" ? (
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${CONTACT.waiting_you.tone}`}
                          >
                            {CONTACT.waiting_you.short}
                          </span>
                        ) : null
                      }
                      sub={
                        <span dir="ltr" className="num">
                          {c.phone}
                        </span>
                      }
                    />
                  ))
                )}
              </div>
            </>
          }
          conversation={
            open ? (
              <ManagerConversation
                key={open.phone}
                card={open}
                onStatus={(id, status) => changeStatus.mutate({ id, status })}
                onEdit={() => editPhone(open)}
              />
            ) : (
              <NoConversation text="اختار رقم إدارة من القايمة عشان تشوف المحادثة." />
            )
          }
        />
      )}
    </AppShell>
  );
}

function ManagerConversation({
  card: c,
  onStatus,
  onEdit,
}: {
  card: ManagerCard;
  onStatus: (leadId: string, status: LeadStatus) => void;
  onEdit: () => void;
}) {
  const [tab, setTab] = useState<"manager" | "clinic">("manager");
  const first = c.leads[0]!;
  return (
    <>
      <header className="space-y-2.5 border-b border-border p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-base font-semibold">
              {c.leads.map((l) => l.name || l.phone).join(" / ")}
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
              <span>رقم الإدارة</span>
              <span className="num text-sm font-bold text-foreground" dir="ltr">
                {c.phone}
              </span>
              {c.since ? <span title={fullTime(c.since)}>· وصل {timeAgo(c.since)}</span> : null}
            </div>
          </div>
          <span
            data-testid="manager-contact"
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${CONTACT[c.contact].tone}`}
          >
            {CONTACT[c.contact].text}
          </span>
        </div>
        <NumberActions phone={c.phone} who="الإدارة" onEdit={onEdit} />
        <ul className="space-y-1.5">
          {c.leads.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="min-w-0 text-xs text-muted-foreground">
                {c.leads.length > 1 ? `حالة ${l.name || l.phone}` : "حالة العيادة"}
                {l.city ? ` · ${l.city}` : ""}
              </span>
              <select
                value={l.status}
                onChange={(e) => onStatus(l.id, e.target.value as LeadStatus)}
                aria-label={`حالة ${l.name || "العيادة"}`}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium outline-none ring-1 ring-border focus:ring-2 focus:ring-ring ${STATUS_TONE[l.status]}`}
              >
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ChatTabs
            tabs={[
              { value: "manager", label: `مع الإدارة (${c.messages.length})` },
              { value: "clinic", label: "مع العيادة" },
            ]}
            value={tab}
            onChange={setTab}
          />
          {tab === "manager" && c.messages.length ? (
            <span className="text-[11px] text-muted-foreground">
              <span className="num">{c.sent}</span> منك · <span className="num">{c.received}</span>{" "}
              منه
            </span>
          ) : null}
        </div>
      </header>
      {tab === "manager" ? (
        <ChatMessages
          messages={c.messages}
          lead={first}
          boxClassName="max-lg:max-h-[65dvh] lg:min-h-0 lg:flex-1"
          empty="لسه مفيش رسايل مع رقم الإدارة ده. أول ما تكلّمه من الموبايل، المحادثة هتتسجل هنا."
        />
      ) : (
        <ChatThread
          queryKey={["clinic-chat", first.id]}
          load={async () =>
            (await fetchThread(first.id)).filter((m) => samePhone(m.chat_phone, first.phone))
          }
          lead={first}
          boxClassName="max-lg:max-h-[65dvh] lg:min-h-0 lg:flex-1"
          empty="مفيش رسايل متسجلة مع العيادة دي."
        />
      )}
    </>
  );
}
