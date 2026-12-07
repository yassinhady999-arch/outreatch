import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Ban, MessageCircleOff, MessageCircleQuestion, MessagesSquare, Send } from "lucide-react";
import type { ComponentType } from "react";
import { AppShell } from "@/components/AppShell";
import { Illustration, ManagerNumberIcon } from "@/components/Brand";
import { ClinicConversation } from "@/components/ClinicConversation";
import { InboxLayout, InboxRow, NoConversation, SearchBox } from "@/components/Inbox";
import { MessageText } from "@/components/MessageText";
import {
  byNewest,
  CARDS,
  classTime,
  fetchClassifiedLeads,
  inView,
  managerAnswered,
  youFollowedUp,
  type ClassifiedLead,
  type View,
} from "@/lib/classify";
import { whatsappNumber } from "@/lib/leads";
import { timeAgo } from "@/lib/replies";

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
const LOOK: Record<
  View,
  { Icon: ComponentType<{ className?: string }>; chip: string; bar: string }
> = {
  manager: {
    Icon: ManagerNumberIcon,
    chip: "bg-success text-success-foreground",
    bar: "bg-success-foreground",
  },
  contacted: { Icon: Send, chip: "bg-primary/10 text-primary", bar: "bg-primary" },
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
  other: { Icon: MessagesSquare, chip: "bg-muted text-foreground", bar: "bg-foreground/40" },
};

const EMPTY: Record<View, string> = {
  manager: "لسه مفيش عيادة بعتت رقم الإدارة.",
  contacted: "لسه ماكلّمتش أي رقم إدارة.",
  replied: "مفيش عيادات ردّت من غير رقم.",
  not_interested: "مفيش عيادات قالت إنها مش مهتمة.",
  silent: "كل العيادات ردّت على طلب رقم الإدارة.",
  other: "مفيش ردود تانية.",
};

const pill = "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium";

function SegmentsPage() {
  const leads = useQuery({
    queryKey: ["lead-classes"],
    queryFn: fetchClassifiedLeads,
    refetchInterval: 60_000,
  });
  const [view, setView] = useState<View>("manager");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const all = useMemo(() => leads.data ?? [], [leads.data]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        CARDS.map((c) => [c.value, all.filter((l) => inView(l, c.value)).length]),
      ) as Record<View, number>,
    [all],
  );
  // the shares are of the clinics the bot asked (and those that gave a number or said no)
  const total = all.filter((l) => l.cls !== "other").length;
  const otherWaiting = useMemo(
    () => all.filter((l) => l.cls === "other" && l.last_msg_author === "clinic").length,
    [all],
  );
  const answered = useMemo(
    () => all.filter((l) => inView(l, "contacted") && (l.managerChat?.received ?? 0) > 0).length,
    [all],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return all
      .filter(
        (l) =>
          inView(l, view) &&
          (!q ||
            (l.name ?? "").toLowerCase().includes(q) ||
            (l.city ?? "").toLowerCase().includes(q) ||
            (l.last_in_text ?? "").toLowerCase().includes(q) ||
            (digits.length >= 3 &&
              (whatsappNumber(l.phone).includes(digits) ||
                whatsappNumber(l.manager_phone ?? "").includes(digits)))),
      )
      .sort(byNewest(view));
  }, [all, view, query]);

  // On a computer the group's first clinic opens by itself; on a phone the list comes first
  useEffect(() => {
    if (!rows.length || rows.some((l) => l.id === selected)) return;
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
      setSelected(rows[0]!.id);
    }
  }, [rows, selected]);

  const pick = (v: View) => {
    setView(v);
    setSelected(null);
  };

  const open = rows.find((l) => l.id === selected) ?? null;
  const current = CARDS.find((c) => c.value === view)!;

  return (
    <AppShell>
      <div className="rise mt-6">
        <h1 className="text-xl font-semibold">تصنيف العملاء</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          العيادات متقسمة حسب ردها على رسالة البوت «عندك مانع تعطيني رقم الإدارة أو المدير؟». دوس
          على مجموعة عشان تشوف عياداتها، وعلى عيادة عشان تفتح محادثتها.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="المجموعات"
        className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6"
      >
        {CARDS.map((c, i) => {
          const { Icon, chip, bar } = LOOK[c.value];
          const n = counts[c.value];
          // «كلّمنا الإدارة» is a part of «بعتوا رقم الإدارة»: its share is of that group.
          // «ردود تانية» were never asked, so they have no share.
          const of = c.value === "contacted" ? counts.manager : c.value === "other" ? 0 : total;
          const share = of ? Math.round((n / of) * 100) : 0;
          const active = c.value === view;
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
              } ${CARDS.length % 2 && i === CARDS.length - 1 ? "max-lg:col-span-2" : ""}`}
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
                {of ? (
                  <span className="text-xs text-muted-foreground">
                    <span className="num tabular-nums">{share}%</span>
                    {c.value === "contacted" ? (
                      <>
                        {" "}
                        من <span className="num tabular-nums">{counts.manager}</span>
                      </>
                    ) : null}
                  </span>
                ) : null}
              </div>
              <div
                className={`mt-2 h-1.5 overflow-hidden rounded-full bg-muted ${of ? "" : "invisible"}`}
              >
                <div className={`h-full rounded-full ${bar}`} style={{ width: `${share}%` }} />
              </div>
              <p className="mt-2 text-xs leading-snug text-muted-foreground max-sm:hidden">
                {c.value === "contacted"
                  ? `منهم ${answered} ردّوا عليك`
                  : c.value === "other"
                    ? `${c.hint} · ${otherWaiting} مستنيين ردك`
                    : c.hint}
              </p>
            </button>
          );
        })}
      </div>

      <InboxLayout
        open={!!open}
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
                <div className="flex flex-col items-center gap-2 p-6 text-center">
                  <Illustration name={query ? "empty-search" : "empty-list"} className="w-40" />
                  <p className="text-sm text-muted-foreground">
                    {query ? "مفيش نتايج للبحث ده." : EMPTY[view]}
                  </p>
                </div>
              ) : (
                rows.map((l) => (
                  <InboxRow
                    key={l.id}
                    active={l.id === selected}
                    onSelect={() => setSelected(l.id)}
                    title={l.name || l.phone}
                    time={classTime(l, view) || null}
                    snippet={<Snippet lead={l} view={view} />}
                    badge={<RowBadge lead={l} view={view} />}
                    sub={l.city || null}
                  />
                ))
              )}
            </div>
          </>
        }
        conversation={
          open ? (
            <ClinicConversation
              key={`${open.id}-${view}`}
              lead={open}
              badge={<RowBadge lead={open} view={view} />}
              onBack={() => setSelected(null)}
              {...(view === "contacted" ? { startTab: "manager" as const } : {})}
            />
          ) : (
            <NoConversation text="اختار عيادة من القايمة عشان تشوف المحادثة." />
          )
        }
      />
    </AppShell>
  );
}

/** What the row says: the number, the last message with the management, their last words, or how long the ask has waited. */
function Snippet({ lead: l, view }: { lead: ClassifiedLead; view: View }) {
  const last = l.managerChat?.last;
  if (view === "contacted" && last)
    return (
      <>
        {last.author === "clinic" ? "الإدارة" : "إنت"}:{" "}
        <MessageText kind={last.kind} body={last.body} />
      </>
    );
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
  if (l.cls === "other" && !l.last_in_at) return <>ردّت قبل ما البوت يسجّل المحادثات</>;
  return <MessageText kind={l.last_in_kind} body={l.last_in_text} empty="—" />;
}

/**
 * «ردّ عليك» / «مستني رده» with the management; «لسه ماكلّمتهاش» for a number not written to yet;
 * «مستنية ردك» when the clinic wrote last; «كلّمتها بإيدك» when you followed up a silent one.
 */
function RowBadge({ lead: l, view }: { lead: ClassifiedLead; view: View }) {
  if (view === "contacted")
    return managerAnswered(l) ? (
      <span className={`${pill} bg-success text-success-foreground`}>ردّ عليك</span>
    ) : (
      <span className={`${pill} bg-muted text-muted-foreground`}>مستني رده</span>
    );
  if (l.cls === "manager" && !l.managerChat?.sent)
    return <span className={`${pill} bg-muted text-muted-foreground`}>لسه ماكلّمتهاش</span>;
  if ((l.cls === "replied" || l.cls === "other") && l.last_msg_author === "clinic")
    return <span className={`${pill} bg-warning text-warning-foreground`}>مستنية ردك</span>;
  if (l.cls === "silent" && youFollowedUp(l))
    return <span className={`${pill} bg-muted text-muted-foreground`}>كلّمتها بإيدك</span>;
  return null;
}
