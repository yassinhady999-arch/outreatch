import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Ban, Contact, MessageCircleQuestion, MessageCircleOff } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ClinicConversation } from "@/components/ClinicConversation";
import { InboxLayout, InboxRow, NoConversation, SearchBox } from "@/components/Inbox";
import {
  CLASSES,
  classTime,
  fetchClassifiedLeads,
  youFollowedUp,
  type ClassifiedLead,
  type LeadClass,
} from "@/lib/classify";
import { whatsappNumber } from "@/lib/leads";
import { messageLabel, timeAgo } from "@/lib/replies";

export const Route = createFileRoute("/_authenticated/segments")({
  head: () => ({
    meta: [
      { title: "تصنيف العملاء — مِرسال" },
      {
        name: "description",
        content:
          "العيادات متقسمة حسب ردها على طلب رقم الإدارة: بعتوا الرقم، ردّوا من غير رقم، غير مهتمين، ماردّوش.",
      },
      { property: "og:title", content: "تصنيف العملاء — مِرسال" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: SegmentsPage,
});

/** Colour and icon of each group (card, bar, badge). */
const LOOK: Record<LeadClass, { Icon: typeof Contact; chip: string; bar: string }> = {
  manager: {
    Icon: Contact,
    chip: "bg-success text-success-foreground",
    bar: "bg-success-foreground",
  },
  replied: {
    Icon: MessageCircleQuestion,
    chip: "bg-info text-info-foreground",
    bar: "bg-info-foreground",
  },
  not_interested: {
    Icon: Ban,
    chip: "bg-neutral-chip text-neutral-chip-foreground",
    bar: "bg-neutral-chip-foreground",
  },
  silent: {
    Icon: MessageCircleOff,
    chip: "bg-warning text-warning-foreground",
    bar: "bg-warning-foreground",
  },
};

const EMPTY: Record<LeadClass, string> = {
  manager: "لسه مفيش عيادة بعتت رقم الإدارة.",
  replied: "مفيش عيادات ردّت من غير رقم.",
  not_interested: "مفيش عيادات قالت إنها مش مهتمة.",
  silent: "كل العيادات ردّت على طلب رقم الإدارة.",
};

const pill = "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium";

function SegmentsPage() {
  const leads = useQuery({
    queryKey: ["lead-classes"],
    queryFn: fetchClassifiedLeads,
    refetchInterval: 60_000,
  });
  const [cls, setCls] = useState<LeadClass>("manager");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const all = useMemo(() => leads.data ?? [], [leads.data]);
  const counts = useMemo(() => {
    const c: Record<LeadClass, number> = { manager: 0, replied: 0, not_interested: 0, silent: 0 };
    all.forEach((l) => c[l.cls]++);
    return c;
  }, [all]);
  const total = all.length;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return all.filter(
      (l) =>
        l.cls === cls &&
        (!q ||
          (l.name ?? "").toLowerCase().includes(q) ||
          (l.city ?? "").toLowerCase().includes(q) ||
          (l.last_in_text ?? "").toLowerCase().includes(q) ||
          (digits.length >= 3 &&
            (whatsappNumber(l.phone).includes(digits) ||
              whatsappNumber(l.manager_phone ?? "").includes(digits)))),
    );
  }, [all, cls, query]);

  // On a computer the group's first clinic opens by itself; on a phone the list comes first
  useEffect(() => {
    if (!rows.length || rows.some((l) => l.id === selected)) return;
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
      setSelected(rows[0]!.id);
    }
  }, [rows, selected]);

  const pick = (c: LeadClass) => {
    setCls(c);
    setSelected(null);
  };

  const open = rows.find((l) => l.id === selected) ?? null;
  const current = CLASSES.find((c) => c.value === cls)!;

  return (
    <AppShell>
      {/* On a phone an open conversation takes the screen: no cards above it */}
      <div className={`rise mt-6 ${open ? "max-lg:hidden" : ""}`}>
        <h1 className="text-xl font-semibold">تصنيف العملاء</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          العيادات متقسمة حسب ردها على رسالة البوت «عندك مانع تعطيني رقم الإدارة أو المدير؟». دوس
          على مجموعة عشان تشوف عياداتها، وعلى عيادة عشان تفتح محادثتها.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="المجموعات"
        className={`mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4 ${open ? "max-lg:hidden" : ""}`}
      >
        {CLASSES.map((c) => {
          const { Icon, chip, bar } = LOOK[c.value];
          const n = counts[c.value];
          const share = total ? Math.round((n / total) * 100) : 0;
          const active = c.value === cls;
          return (
            <button
              key={c.value}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`class-${c.value}`}
              onClick={() => pick(c.value)}
              className={`glass rise rounded-2xl p-4 text-right transition-shadow ${
                active ? "ring-2 ring-primary" : "hover:ring-1 hover:ring-border"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-semibold leading-snug">{c.label}</span>
                <span className={`grid size-8 shrink-0 place-items-center rounded-full ${chip}`}>
                  <Icon className="size-4" aria-hidden />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="num text-3xl font-semibold tabular-nums">
                  {leads.isLoading ? "…" : n}
                </span>
                {total ? (
                  <span className="num text-xs text-muted-foreground tabular-nums">{share}%</span>
                ) : null}
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={`h-full rounded-full ${bar}`} style={{ width: `${share}%` }} />
              </div>
              <p className="mt-2 text-xs leading-snug text-muted-foreground max-sm:hidden">
                {c.hint}
              </p>
            </button>
          );
        })}
      </div>

      <InboxLayout
        open={!!open}
        onBack={() => setSelected(null)}
        list={
          <>
            <div className="space-y-2 border-b border-border p-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">{current.label}</h2>
                <span className="text-xs text-muted-foreground">
                  <span className="num tabular-nums">{rows.length}</span> عيادة
                </span>
              </div>
              <SearchBox
                query={query}
                onQuery={setQuery}
                placeholder="دوّر بالاسم أو الرقم أو المدينة"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {leads.isLoading ? (
                <p className="p-6 text-center text-sm text-muted-foreground">بنحمّل العيادات…</p>
              ) : leads.error ? (
                <p className="p-6 text-center text-sm text-accent">
                  تعذّر تحميل العيادات. جرّب تاني بعد شوية.
                </p>
              ) : rows.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  {query ? "مفيش نتايج للبحث ده." : EMPTY[cls]}
                </p>
              ) : (
                rows.map((l) => (
                  <InboxRow
                    key={l.id}
                    active={l.id === selected}
                    onSelect={() => {
                      setSelected(l.id);
                      // on a phone the conversation replaces the list: start at its top
                      if (!window.matchMedia("(min-width: 1024px)").matches) window.scrollTo(0, 0);
                    }}
                    title={l.name || l.phone}
                    time={timeAgo(classTime(l))}
                    snippet={<Snippet lead={l} />}
                    badge={<RowBadge lead={l} />}
                    sub={l.city || null}
                  />
                ))
              )}
            </div>
          </>
        }
        conversation={
          open ? (
            <ClinicConversation key={open.id} lead={open} badge={<RowBadge lead={open} />} />
          ) : (
            <NoConversation text="اختار عيادة من القايمة عشان تشوف المحادثة." />
          )
        }
      />
    </AppShell>
  );
}

/** What the row says: the number, their last words, or how long the ask has waited. */
function Snippet({ lead: l }: { lead: ClassifiedLead }) {
  if (l.cls === "manager")
    return (
      <>
        رقم الإدارة{" "}
        <span dir="ltr" className="num">
          {l.manager_phone}
        </span>
      </>
    );
  if (l.cls === "silent") return <>طلب رقم الإدارة اتبعت {timeAgo(l.askedAt)}</>;
  return <>{messageLabel(l.last_in_kind, l.last_in_text) || "—"}</>;
}

/** «مستنية ردك» when the clinic wrote last; «كلّمتها بإيدك» when you followed up a silent one. */
function RowBadge({ lead: l }: { lead: ClassifiedLead }) {
  if (l.cls === "replied" && l.last_msg_author === "clinic")
    return <span className={`${pill} bg-warning text-warning-foreground`}>مستنية ردك</span>;
  if (l.cls === "silent" && youFollowedUp(l))
    return <span className={`${pill} bg-muted text-muted-foreground`}>كلّمتها بإيدك</span>;
  return null;
}
