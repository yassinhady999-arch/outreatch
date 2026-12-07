import { useEffect, type ReactNode } from "react";
import { Copy, MessageCircle, Moon, Pencil, Phone, Search, Sun } from "lucide-react";
import { toast } from "sonner";
import { Illustration } from "@/components/Brand";
import { AppLink } from "@/components/WhatsAppButtons";
import { chatWall, useChatTheme } from "@/lib/chat-theme";
import { copyText } from "@/lib/clipboard";
import { whatsappNumber } from "@/lib/leads";
import { fullTime, timeAgo } from "@/lib/replies";

/**
 * «تصنيف العملاء» laid out like WhatsApp Web: the list and the open conversation side by side on
 * a computer; on a phone the list, and an open conversation over it on the whole screen (the
 * list keeps its place underneath for when you go back).
 */

// No display class on the green links: AppLink renders one link for phones and one for computers
// and hides one of them with `hidden` / `pointer-coarse:hidden`, which a display class would undo.
// In a flex row they are blockified anyway, so their padding gives them their height.
const pill =
  "rounded-lg px-3 py-2.5 text-xs leading-4 font-medium ring-1 transition-colors sm:py-2";
export const greenPill = `${pill} bg-success text-success-foreground ring-success-foreground/25 hover:ring-success-foreground/60`;
export const plainPill = `${pill} inline-flex items-center gap-1.5 bg-card text-foreground ring-border hover:bg-muted`;
const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-lg bg-card text-muted-foreground ring-1 ring-border transition-colors hover:bg-muted hover:text-foreground sm:size-8";

const panel = "glass rise flex min-h-0 flex-col overflow-hidden rounded-2xl";
const desktopHeight = "lg:h-[calc(100dvh-14rem)] lg:min-h-[34rem]";

export function InboxLayout({
  open,
  list,
  conversation,
}: {
  /** a conversation is open (on a phone it covers the screen) */
  open: boolean;
  list: ReactNode;
  conversation: ReactNode;
}) {
  const [theme] = useChatTheme();
  // On a phone the page underneath stays put while a conversation covers it
  useEffect(() => {
    if (!open || window.matchMedia("(min-width: 1024px)").matches) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [open]);

  return (
    <div className="mt-4 lg:grid lg:grid-cols-[23rem_minmax(0,1fr)] lg:gap-4">
      <section aria-label="القايمة" className={`${panel} ${desktopHeight}`}>
        {list}
      </section>
      <section
        aria-label="المحادثة"
        data-testid="conversation"
        className={`${panel} ${desktopHeight} ${theme === "dark" ? "chat-dark text-foreground" : ""} ${
          open
            ? "max-lg:fixed max-lg:inset-0 max-lg:z-50 max-lg:rounded-none max-lg:bg-background max-lg:pt-[env(safe-area-inset-top)] max-lg:pb-[env(safe-area-inset-bottom)]"
            : "max-lg:hidden"
        }`}
      >
        {conversation}
      </section>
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
        className="h-10 w-full rounded-xl bg-input pr-9 pl-3 text-sm ring-1 ring-border outline-none transition-shadow focus:ring-2 focus:ring-ring"
      />
    </label>
  );
}

const AVATAR_TONES = [
  "bg-primary/15 text-primary",
  "bg-info text-info-foreground",
  "bg-success text-success-foreground",
  "bg-warning text-warning-foreground",
  "bg-accent/15 text-accent",
];

/** The round initial of a clinic, in one of a few colours (always the same for a name). */
export function Avatar({
  name,
  className = "size-10 text-sm",
}: {
  name: string;
  className?: string;
}) {
  const tone =
    AVATAR_TONES[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % AVATAR_TONES.length];
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full font-semibold ${tone} ${className}`}
    >
      {[...name.trim()][0] ?? "؟"}
    </span>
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
  /** when the conversation last moved (shown as «منذ ساعتين», the exact time on hover) */
  time?: string | null;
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
        active ? "bg-primary/10 shadow-[inset_-3px_0_0_var(--color-primary)]" : "hover:bg-muted/60"
      }`}
    >
      <Avatar name={title} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-semibold">{title}</span>
          {time ? (
            <time
              dateTime={time}
              title={fullTime(time)}
              className="shrink-0 text-xs text-muted-foreground"
            >
              {timeAgo(time)}
            </time>
          ) : null}
        </span>
        <span className="mt-1 flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[13px] text-muted-foreground">{snippet}</span>
          {badge}
        </span>
        {sub ? (
          <span className="mt-0.5 block truncate text-xs text-muted-foreground/80">{sub}</span>
        ) : null}
      </span>
    </button>
  );
}

/** WhatsApp, WhatsApp Web, then call, copy and edit as icons, for one number. */
export function NumberActions({
  phone,
  who,
  onEdit,
  call = true,
}: {
  phone: string;
  /** «الإدارة» / «العيادة», for the button names */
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
    <span className="flex flex-wrap items-center gap-1.5">
      <AppLink number={n} text={null} title={`فتح محادثة ${who} في واتساب`} className={greenPill}>
        <span className="flex items-center gap-1.5">
          <MessageCircle className="size-3.5" aria-hidden /> واتساب
        </span>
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
        <a
          href={`tel:+${n}`}
          title={`اتصال بـ${who}`}
          aria-label={`اتصال بـ${who}`}
          className={iconButton}
        >
          <Phone className="size-4" aria-hidden />
        </a>
      ) : null}
      <button
        type="button"
        onClick={copy}
        title={`نسخ رقم ${who}`}
        aria-label={`نسخ رقم ${who}`}
        className={iconButton}
      >
        <Copy className="size-4" aria-hidden />
      </button>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          title={`تعديل رقم ${who}`}
          aria-label={`تعديل رقم ${who}`}
          className={iconButton}
        >
          <Pencil className="size-4" aria-hidden />
        </button>
      ) : null}
    </span>
  );
}

/** «مع العيادة» / «مع الإدارة» above a conversation. */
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
    <div className="flex rounded-xl bg-muted p-1 sm:inline-flex" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={`flex-1 rounded-lg px-4 py-1.5 text-sm font-medium whitespace-nowrap transition-colors sm:flex-none ${
            value === t.value
              ? "bg-card text-foreground shadow-sm ring-1 ring-border"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Dark or light conversations, like WhatsApp's dark mode (kept in this browser). */
export function ChatThemeSwitch() {
  const [theme, setTheme] = useChatTheme();
  const dark = theme === "dark";
  const label = dark ? "رجّع المحادثة فاتحة" : "خلّي المحادثة داكنة";
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      aria-pressed={dark}
      aria-label={label}
      title={label}
      data-testid="chat-theme"
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-card px-3 text-xs font-medium text-muted-foreground ring-1 ring-border transition-colors hover:bg-muted hover:text-foreground sm:h-8"
    >
      {dark ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
      <span className="max-sm:sr-only">{dark ? "فاتح" : "داكن"}</span>
    </button>
  );
}

/** What the conversation side shows before one is picked (on a computer). */
export function NoConversation({ text }: { text: string }) {
  const [theme] = useChatTheme();
  return (
    <div className={`${chatWall(theme)} grid flex-1 place-items-center p-8 text-center`}>
      <div className="flex max-w-xs flex-col items-center gap-2 rounded-2xl bg-bubble-in/80 px-6 pt-2 pb-5 shadow-sm">
        <Illustration name="empty-conversation" className="w-48" />
        <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}
