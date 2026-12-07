import type { ReactNode } from "react";
import { ArrowRight, Copy, Pencil, Phone, Search } from "lucide-react";
import { toast } from "sonner";
import { AppLink } from "@/components/WhatsAppButtons";
import { copyText } from "@/lib/clipboard";
import { whatsappNumber } from "@/lib/leads";

/**
 * The conversation pages («الردود», «أرقام الإدارة») laid out like WhatsApp Web: the list and the
 * open conversation side by side on a computer; on a phone the list, then the conversation alone
 * with a back button.
 */

// No display class on the green links: AppLink renders one link for phones and one for computers
// and hides one of them with `hidden` / `pointer-coarse:hidden`, which a display class would undo
const pill =
  "rounded-md px-2.5 py-1.5 text-xs font-medium ring-1 transition-colors sm:px-2 sm:py-1 sm:text-[11px]";
export const greenPill = `${pill} bg-success text-success-foreground ring-success-foreground/30 hover:ring-success-foreground/60`;
export const plainPill = `${pill} inline-flex items-center gap-1 bg-muted text-foreground ring-border hover:bg-muted/70`;

const panel =
  "glass rise flex min-h-0 flex-col overflow-hidden rounded-2xl lg:h-[calc(100dvh-14rem)] lg:min-h-[34rem]";

export function InboxLayout({
  open,
  onBack,
  list,
  conversation,
}: {
  /** a conversation is open (on a phone it replaces the list) */
  open: boolean;
  onBack: () => void;
  list: ReactNode;
  conversation: ReactNode;
}) {
  return (
    <div className="mt-4 lg:grid lg:grid-cols-[23rem_minmax(0,1fr)] lg:gap-4">
      <section aria-label="القايمة" className={`${panel} ${open ? "max-lg:hidden" : ""}`}>
        {list}
      </section>
      <section
        aria-label="المحادثة"
        className={`${panel} ${open ? "" : "max-lg:hidden"}`}
        data-testid="conversation"
      >
        {open ? (
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 border-b border-border px-4 py-2.5 text-sm font-medium text-primary lg:hidden"
          >
            <ArrowRight className="size-4" aria-hidden /> رجوع للقايمة
          </button>
        ) : null}
        {conversation}
      </section>
    </div>
  );
}

/** Filter tabs and search, at the top of the list. */
export function ListHeader<T extends string>({
  filters,
  value,
  counts,
  onChange,
  query,
  onQuery,
  placeholder,
}: {
  filters: { value: T; label: string }[];
  value: T;
  counts: Record<T, number>;
  onChange: (v: T) => void;
  query: string;
  onQuery: (q: string) => void;
  placeholder: string;
}) {
  return (
    <div className="space-y-2 border-b border-border p-3">
      <div className="flex flex-wrap gap-1" role="tablist">
        {filters.map((f) => (
          <button
            key={f.value}
            type="button"
            role="tab"
            aria-selected={value === f.value}
            onClick={() => onChange(f.value)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
              value === f.value
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
          >
            {f.label} <span className="num tabular-nums opacity-80">{counts[f.value] ?? 0}</span>
          </button>
        ))}
      </div>
      <SearchBox query={query} onQuery={onQuery} placeholder={placeholder} />
    </div>
  );
}

/** The search field of a list. */
export function SearchBox({
  query,
  onQuery,
  placeholder,
}: {
  query: string;
  onQuery: (q: string) => void;
  placeholder: string;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">بحث</span>
      <Search
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <input
        type="search"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg bg-input py-2 pr-9 pl-3 text-sm outline-none ring-1 ring-border focus:ring-ring"
      />
    </label>
  );
}

/** One line of the list, like a chat in WhatsApp's list. */
export function InboxRow({
  active,
  onSelect,
  title,
  time,
  snippet,
  badge,
  sub,
}: {
  active: boolean;
  onSelect: () => void;
  title: string;
  time?: string;
  snippet: ReactNode;
  badge?: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? "true" : undefined}
      data-testid="inbox-row"
      className={`flex w-full items-start gap-3 border-b border-border/60 px-3 py-3 text-right transition-colors ${
        active ? "bg-primary/10" : "hover:bg-muted/60"
      }`}
    >
      <span
        aria-hidden
        className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-semibold text-primary"
      >
        {[...title.trim()][0] ?? "؟"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-semibold">{title}</span>
          {time ? <span className="shrink-0 text-[11px] text-muted-foreground">{time}</span> : null}
        </span>
        <span className="mt-0.5 flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-xs text-muted-foreground">{snippet}</span>
          {badge}
        </span>
        {sub ? (
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{sub}</span>
        ) : null}
      </span>
    </button>
  );
}

/** WhatsApp, WhatsApp Web, call, copy and edit for one number. */
export function NumberActions({
  phone,
  who,
  onEdit,
  call = true,
}: {
  phone: string;
  /** «الإدارة» / «العيادة», for the button titles */
  who: string;
  onEdit?: () => void;
  call?: boolean;
}) {
  const n = whatsappNumber(phone);
  const copy = async () => {
    if (await copyText(phone)) toast.success("اتنسخ الرقم");
    else toast.error("تعذّر النسخ");
  };
  return (
    <span className="flex flex-wrap items-center gap-1">
      <AppLink number={n} text={null} title={`فتح محادثة ${who} في واتساب`} className={greenPill}>
        واتساب
      </AppLink>
      <a
        href={`https://web.whatsapp.com/send?phone=${n}`}
        target="whatsapp-web"
        title={`فتح محادثة ${who} في واتساب ويب`}
        className={`${greenPill} pointer-coarse:hidden`}
      >
        ويب
      </a>
      {call ? (
        <a href={`tel:+${n}`} title={`اتصال بـ${who}`} className={plainPill}>
          <Phone className="size-3.5" aria-hidden /> اتصال
        </a>
      ) : null}
      <button type="button" onClick={copy} title={`نسخ رقم ${who}`} className={plainPill}>
        <Copy className="size-3.5" aria-hidden /> نسخ
      </button>
      {onEdit ? (
        <button type="button" onClick={onEdit} title={`تعديل رقم ${who}`} className={plainPill}>
          <Pencil className="size-3.5" aria-hidden /> تعديل
        </button>
      ) : null}
    </span>
  );
}

/** «مع الإدارة» / «مع العيادة» above a conversation. */
export function ChatTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  if (tabs.length < 2) return null;
  return (
    <div className="inline-flex rounded-lg bg-muted p-0.5" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
            value === t.value
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** What the conversation side shows before one is picked (on a computer). */
export function NoConversation({ text }: { text: string }) {
  return (
    <div className="grid flex-1 place-items-center p-8 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}
