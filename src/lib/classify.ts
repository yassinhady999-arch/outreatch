import { supabase } from "@/integrations/supabase/client";
import { normalizePhone } from "@/lib/leads";
import { fetchChats, REPLY_FIELDS, type ReplyLead, type ThreadMessage } from "@/lib/replies";

/**
 * «تصنيف العملاء»: where each clinic stands after the bot asked it for the management's number
 * (bot/script.mjs, message 1): it gave the number, answered without one («اعرضها هنا»…), said no,
 * or never answered. An auto-reply is no answer (the messages trigger leaves it out of last_in_at).
 * A fifth card, «كلّمنا الإدارة», shows the management numbers you wrote to, out of the first group,
 * and «ردود تانية» the clinics that answered something but were never asked (old chats from the
 * phone, the bot's first version, or clinics you took over yourself before the ask).
 */

/**
 * How the bot's ask starts, once sent (punctuation removed). Mirrors bot/script.mjs SCRIPT[0];
 * bot/record.test.mjs fails if the two drift apart.
 */
export const ASK_START = "الله يحييك";

export type LeadClass = "manager" | "replied" | "not_interested" | "silent" | "other";

export const CLASSES: { value: LeadClass; label: string; hint: string }[] = [
  { value: "manager", label: "بعتوا رقم الإدارة", hint: "الرقم اتسجّل وتقدر تكلّم الإدارة" },
  { value: "replied", label: "ردّوا من غير رقم", hint: "زي «اعرضها هنا» أو «تفضل»" },
  { value: "not_interested", label: "غير مهتمين", hint: "رفضوا العرض" },
  { value: "silent", label: "ماردّوش خالص", hint: "ولا كلمة بعد طلب رقم الإدارة" },
  { value: "other", label: "ردود تانية", hint: "البوت ماطلبش منهم رقم الإدارة" },
];

/** A card: one of the four groups, or «كلّمنا الإدارة» (the part of «بعتوا رقم الإدارة» you wrote to). */
export type View = LeadClass | "contacted";

export const CARDS: { value: View; label: string; hint: string }[] = [
  CLASSES[0]!,
  { value: "contacted", label: "كلّمنا الإدارة", hint: "أرقام الإدارة اللي بعتنالها رسايل" },
  ...CLASSES.slice(1),
];

/** The chat with the management number a clinic gave. */
export type ManagerChat = { sent: number; received: number; last: ThreadMessage | null };

export type ClassifiedLead = ReplyLead & {
  cls: LeadClass;
  /** when the bot asked for the management's number (null: it never did, e.g. a number typed by hand) */
  askedAt: string | null;
  /** its management number's chat (null: no number, or nothing written with it yet) */
  managerChat: ManagerChat | null;
};

/** The clinic shows on this card. */
export const inView = (l: ClassifiedLead, v: View) =>
  v === "contacted" ? l.cls === "manager" && (l.managerChat?.sent ?? 0) > 0 : l.cls === v;

/** The management answered your last message (it wrote last). */
export const managerAnswered = (l: ClassifiedLead) => l.managerChat?.last?.author === "clinic";

const PAGE = 1000;

const after = (a: string | null | undefined, b: string) => !!a && Date.parse(a) > Date.parse(b);

/** The clinic answered something at some point (or you marked it «متابعة»). */
const answered = (l: ReplyLead) => !!l.last_in_at || !!l.replied_at || l.status === "follow_up";

/** The class of one clinic, or null when it never answered anything and isn't in the first ones. */
export function classOf(l: ReplyLead, askedAt: string | null): LeadClass | null {
  if (l.manager_phone) return "manager";
  if (l.status === "not_interested") return "not_interested";
  if (!askedAt) return answered(l) ? "other" : null;
  return after(l.last_in_at, askedAt) ? "replied" : "silent";
}

/** You wrote to it yourself after the bot's ask (and it still hasn't answered). */
export const youFollowedUp = (l: ClassifiedLead) =>
  !!l.askedAt && l.last_msg_author === "me" && after(l.last_msg_at, l.askedAt);

const latest = (...dates: (string | null | undefined)[]) =>
  dates.reduce<string | null>(
    (max, d) => (d && (!max || Date.parse(d) > Date.parse(max)) ? d : max),
    null,
  );

/**
 * When the conversation last moved, like WhatsApp's chat list: its newest message — whoever wrote
 * it (the clinic, the bot or you), in the clinic's chat or its management's; on «كلّمنا الإدارة» the
 * management chat's. Every card lists its clinics by this, newest first, and the row shows it.
 */
export const classTime = (l: ClassifiedLead, v: View = l.cls) =>
  (v === "contacted"
    ? latest(l.managerChat?.last?.sent_at, l.manager_phone_at)
    : latest(
        l.last_msg_at,
        l.managerChat?.last?.sent_at,
        l.last_in_at,
        l.manager_phone_at,
        l.replied_at,
        l.askedAt,
      )) ?? "";

/** Newest conversation first (on this card). */
export const byNewest = (v: View) => (a: ClassifiedLead, b: ClassifiedLead) =>
  (Date.parse(classTime(b, v)) || 0) - (Date.parse(classTime(a, v)) || 0);

/** Every clinic the bot asked for the management's number, plus any that gave one, said no, or answered. */
export async function fetchClassifiedLeads(): Promise<ClassifiedLead[]> {
  // when the bot asked each clinic (the first time)
  const asks = new Map<string, string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("messages")
      .select("lead_id, sent_at")
      .eq("author", "bot")
      .like("body", `${ASK_START}%`)
      .order("sent_at")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const m of data) if (!asks.has(m.lead_id)) asks.set(m.lead_id, m.sent_at);
    if (data.length < PAGE) break;
  }

  const leads = new Map<string, ReplyLead>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("leads")
      .select(REPLY_FIELDS)
      .or(
        "manager_phone.not.is.null,status.in.(not_interested,follow_up),replied_at.not.is.null,last_in_at.not.is.null",
      )
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const l of data as ReplyLead[]) leads.set(l.id, l);
    if (data.length < PAGE) break;
  }
  const rest = [...asks.keys()].filter((id) => !leads.has(id));
  for (let i = 0; i < rest.length; i += 100) {
    const { data, error } = await supabase
      .from("leads")
      .select(REPLY_FIELDS)
      .in("id", rest.slice(i, i + 100));
    if (error) throw error;
    for (const l of data as ReplyLead[]) leads.set(l.id, l);
  }

  const out: ClassifiedLead[] = [];
  for (const l of leads.values()) {
    const askedAt = asks.get(l.id) ?? null;
    const cls = classOf(l, askedAt);
    if (cls) out.push({ ...l, cls, askedAt, managerChat: null });
  }

  // the chats with the management numbers (a chain may share one number)
  const key = (p: string) => normalizePhone(p).replace(/^\+/, "");
  const phones = [...new Set(out.flatMap((l) => (l.manager_phone ? [l.manager_phone] : [])))];
  const chats = new Map<string, ManagerChat>();
  for (const m of await fetchChats(phones)) {
    const k = key(m.chat_phone);
    const c = chats.get(k) ?? { sent: 0, received: 0, last: null };
    if (m.author === "clinic") c.received++;
    else c.sent++;
    if (m.kind !== "reaction" && (!c.last || m.sent_at >= c.last.sent_at)) c.last = m;
    chats.set(k, c);
  }
  for (const l of out) if (l.manager_phone) l.managerChat = chats.get(key(l.manager_phone)) ?? null;

  return out;
}
