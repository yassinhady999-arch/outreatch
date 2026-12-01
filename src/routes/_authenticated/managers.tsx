import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ChevronDown, Copy, Pencil, Phone, Search } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { ChatThread } from "@/components/ChatThread";
import { AppLink } from "@/components/WhatsAppButtons";
import { copyText } from "@/lib/clipboard";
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
  { value: "waiting_you", label: "ردّ عليك" },
  { value: "none", label: "لسه ماكلّمتهوش" },
  { value: "waiting_them", label: "مستني رده" },
];

const CONTACT: Record<ManagerContact, { text: string; tone: string }> = {
  waiting_you: { text: "ردّ عليك — مستني ردك", tone: "bg-warning text-warning-foreground" },
  none: { text: "لسه ماكلّمتهوش", tone: "bg-muted text-muted-foreground" },
  waiting_them: { text: "كلّمته — مستني رده", tone: "bg-info text-info-foreground" },
};

// No display class on the green links: AppLink renders one link for phones and one for computers
// and hides one of them with `hidden` / `pointer-coarse:hidden`, which a display class would undo
const pill =
  "rounded-md px-2.5 py-1.5 text-xs font-medium ring-1 transition-colors sm:px-2 sm:py-1 sm:text-[11px]";
const green = `${pill} bg-success text-success-foreground ring-success-foreground/30 hover:ring-success-foreground/60`;
const plainPill = `${pill} inline-flex items-center gap-1 bg-muted text-foreground ring-border hover:bg-muted/70`;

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
          (digits.length >= 3 &&
            (whatsappNumber(c.phone).includes(digits) ||
              c.leads.some((l) => whatsappNumber(l.phone).includes(digits))))),
    );
  }, [cards, filter, query]);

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
          كل رقم إدارة أو مدير بعتته عيادة، والمحادثة معاه لوحدها: رسايلك ليه وردوده.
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
        <>
          <dl className="rise mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ["all", "أرقام الإدارة"],
                ["waiting_you", "ردّوا عليك"],
                ["none", "لسه ماكلّمتهمش"],
                ["waiting_them", "مستني ردهم"],
              ] as const
            ).map(([k, label]) => (
              <div key={k} className="glass rounded-2xl px-4 py-3">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="num mt-1 text-2xl font-bold leading-none">{counts[k]}</dd>
              </div>
            ))}
          </dl>

          <div className="rise mt-3 flex flex-wrap items-center gap-2">
            <div className="glass inline-flex flex-wrap gap-1 rounded-xl p-1">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setFilter(f.value)}
                  aria-pressed={filter === f.value}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                    filter === f.value
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label} <span className="num tabular-nums opacity-80">{counts[f.value]}</span>
                </button>
              ))}
            </div>
            <label className="relative min-w-[200px] flex-1">
              <span className="sr-only">بحث</span>
              <Search
                className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="دوّر باسم العيادة أو الرقم أو المدينة"
                className="w-full rounded-lg bg-input py-2 pr-9 pl-3 text-sm outline-none ring-1 ring-border focus:ring-ring"
              />
            </label>
          </div>

          {loading ? (
            <div className="glass mt-4 rounded-2xl p-8 text-center text-sm text-muted-foreground">
              بنحمّل أرقام الإدارة…
            </div>
          ) : leads.error || chats.error ? (
            <div className="glass mt-4 rounded-2xl p-8 text-center text-sm text-accent">
              تعذّر التحميل. جرّب تاني بعد شوية.
            </div>
          ) : rows.length === 0 ? (
            <div className="glass mt-4 rounded-2xl p-8 text-center text-sm text-muted-foreground">
              {query
                ? "مفيش نتايج للبحث ده."
                : cards.length === 0
                  ? "لسه مفيش أرقام إدارة. أول ما عيادة تبعت رقم، البوت بيسجّله هنا لوحده."
                  : "مفيش أرقام هنا."}
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
              {rows.map((c) => (
                <ManagerItem
                  key={c.phone}
                  card={c}
                  onStatus={(id, status) => changeStatus.mutate({ id, status })}
                  onEdit={() => editPhone(c)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}

function ManagerItem({
  card: c,
  onStatus,
  onEdit,
}: {
  card: ManagerCard;
  onStatus: (leadId: string, status: LeadStatus) => void;
  onEdit: () => void;
}) {
  const [open, setOpen] = useState<"manager" | "clinic" | null>(null);
  const n = whatsappNumber(c.phone);
  const first = c.leads[0]!;
  const toggle = (which: "manager" | "clinic") => setOpen((v) => (v === which ? null : which));

  const copy = async () => {
    if (await copyText(c.phone)) toast.success("اتنسخ الرقم");
    else toast.error("تعذّر النسخ");
  };

  return (
    <article
      data-testid="manager-card"
      className="rise glass flex min-w-0 flex-col gap-3 rounded-2xl p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] text-muted-foreground">رقم الإدارة</div>
          <div className="num text-lg font-bold leading-tight" dir="ltr">
            {c.phone}
          </div>
          {c.since ? (
            <div className="mt-0.5 text-[11px] text-muted-foreground" title={fullTime(c.since)}>
              وصل {timeAgo(c.since)}
            </div>
          ) : null}
        </div>
        <span
          data-testid="manager-contact"
          className={`rounded-md px-2 py-1 text-[11px] font-medium ${CONTACT[c.contact].tone}`}
        >
          {CONTACT[c.contact].text}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <AppLink number={n} text={null} title="فتح محادثة رقم الإدارة في واتساب" className={green}>
          واتساب الإدارة
        </AppLink>
        <a
          href={`https://web.whatsapp.com/send?phone=${n}`}
          target="whatsapp-web"
          title="فتح محادثة رقم الإدارة في واتساب ويب"
          className={`${green} pointer-coarse:hidden`}
        >
          ويب
        </a>
        <a href={`tel:+${n}`} title="اتصال برقم الإدارة" className={plainPill}>
          <Phone className="size-3.5" aria-hidden /> اتصال
        </a>
        <button type="button" onClick={copy} title="نسخ رقم الإدارة" className={plainPill}>
          <Copy className="size-3.5" aria-hidden /> نسخ
        </button>
        <button type="button" onClick={onEdit} title="تعديل رقم الإدارة" className={plainPill}>
          <Pencil className="size-3.5" aria-hidden /> تعديل
        </button>
      </div>

      <div className="rounded-xl bg-muted/50 p-3 ring-1 ring-border">
        <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>
            آخر رسالة مع الإدارة
            {c.last
              ? ` — ${c.last.author === "clinic" ? "منه" : c.last.author === "bot" ? "من البوت" : "منك"}`
              : ""}
          </span>
          {c.last ? <span title={fullTime(c.last.sent_at)}>{timeAgo(c.last.sent_at)}</span> : null}
        </div>
        {c.last ? (
          <p className="line-clamp-3 text-sm leading-relaxed whitespace-pre-line">
            {messageLabel(c.last.kind, c.last.body)}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            لسه مفيش رسايل مع الرقم ده. أول ما تكلّمه من الموبايل، المحادثة هتتسجل هنا.
          </p>
        )}
        {c.sent + c.received > 0 ? (
          <p className="mt-1 text-[11px] text-muted-foreground">
            <span className="num">{c.sent}</span> رسالة منك ·{" "}
            <span className="num">{c.received}</span> منه
          </p>
        ) : null}
      </div>

      <ul className="space-y-1.5">
        {c.leads.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 text-sm">
              <span className="text-[11px] text-muted-foreground">من عيادة </span>
              <span className="font-medium">{l.name || l.phone}</span>
              {l.city ? <span className="text-xs text-muted-foreground"> · {l.city}</span> : null}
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

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <button
          type="button"
          onClick={() => toggle("manager")}
          aria-expanded={open === "manager"}
          className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/15"
        >
          المحادثة مع الإدارة
          <ChevronDown
            className={`size-4 transition-transform ${open === "manager" ? "rotate-180" : ""}`}
            aria-hidden
          />
        </button>
        <button
          type="button"
          onClick={() => toggle("clinic")}
          aria-expanded={open === "clinic"}
          className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted"
        >
          محادثة العيادة
          <ChevronDown
            className={`size-4 transition-transform ${open === "clinic" ? "rotate-180" : ""}`}
            aria-hidden
          />
        </button>
      </div>

      {open === "manager" ? (
        <ChatThread
          queryKey={["chat", c.phone]}
          load={() => fetchChat(c.phone)}
          lead={first}
          empty="لسه مفيش رسايل مع رقم الإدارة ده. أول ما تكلّمه من الموبايل، المحادثة هتتسجل هنا."
        />
      ) : open === "clinic" ? (
        <ChatThread
          queryKey={["clinic-chat", first.id]}
          load={async () =>
            (await fetchThread(first.id)).filter((m) => samePhone(m.chat_phone, first.phone))
          }
          lead={first}
          empty="مفيش رسايل متسجلة مع العيادة دي."
        />
      ) : null}
    </article>
  );
}
