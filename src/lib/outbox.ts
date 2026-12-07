import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { whatsappNumber } from "@/lib/leads";

/**
 * Messages written on the site («اكتب رسالة» under a conversation), table outbox
 * (drizzle/migrations/0014_outbox.sql). The bot sends each one within seconds from the sending
 * number that talks to that chat, and keeps it in the conversation as yours. One that waits more
 * than a few minutes is never sent late: the bot marks it failed, and the site offers to try again.
 */
export type OutboxMessage = Pick<
  Database["public"]["Tables"]["outbox"]["Row"],
  "id" | "body" | "status" | "error" | "created_at" | "sent_at" | "wa_id"
>;

/** The page needs the SQL of 0014_outbox.sql. */
export class OutboxMissingError extends Error {}

const missingSql = (error: { code?: string; message?: string }) =>
  error.code === "42P01" || error.code === "PGRST205" || /outbox/.test(error.message ?? "");
const fail = (error: { code?: string; message?: string }) =>
  missingSql(error) ? new OutboxMissingError(error.message) : error;

/** A chat's number the way the conversation record keeps it: "+<code><number>". */
export const chatKey = (phone: string) => `+${whatsappNumber(phone)}`;

/** Minutes after which the bot gives up on a message (bot/core.mjs OUTBOX_WAIT_MINUTES), plus a margin. */
const GIVE_UP_MS = 4 * 60_000;
/** Sent ones stay a little, until the conversation shows them. */
const KEEP_SENT_MS = 10 * 60_000;

/** This chat's messages written on the site that aren't in the conversation yet, oldest first. */
export async function fetchOutbox(leadId: string, phone: string): Promise<OutboxMessage[]> {
  const { data, error } = await supabase
    .from("outbox")
    .select("id, body, status, error, created_at, sent_at, wa_id")
    .eq("lead_id", leadId)
    .eq("chat_phone", chatKey(phone))
    .order("created_at")
    .limit(100);
  if (error) throw fail(error);
  const now = Date.now();
  return data.filter(
    (m) =>
      m.status !== "sent" || now - new Date(m.sent_at ?? m.created_at).getTime() < KEEP_SENT_MS,
  );
}

/** Hands a message to the bot. */
export async function queueMessage(leadId: string, phone: string, body: string) {
  const { error } = await supabase
    .from("outbox")
    .insert({ lead_id: leadId, chat_phone: chatKey(phone), body: body.trim() });
  if (error) throw fail(error);
}

/** Hands a failed message to the bot again (as if just written: the wait starts over). */
export async function retryMessage(id: string) {
  const { data, error } = await supabase
    .from("outbox")
    .update({ status: "pending", error: null, created_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", ["pending", "failed"])
    .select("id");
  if (error) throw fail(error);
  return data.length > 0;
}

/** Drops a message that wasn't sent (not one the bot is sending right now, unless it got stuck). */
export async function dropMessage(id: string) {
  const stuck = new Date(Date.now() - GIVE_UP_MS).toISOString();
  const { data, error } = await supabase
    .from("outbox")
    .delete()
    .eq("id", id)
    .or(`status.in.(pending,failed),created_at.lt."${stuck}"`)
    .select("id");
  if (error) throw fail(error);
  return data.length > 0;
}

/** How a message written on the site stands, for its bubble. */
export type OutboxState = "waiting" | "sent" | "failed";
export function outboxState(m: OutboxMessage, now = Date.now()): OutboxState {
  if (m.status === "sent") return "sent";
  if (m.status === "failed") return "failed";
  // still waiting long after the bot would have given up: the bot isn't running
  return now - new Date(m.created_at).getTime() > GIVE_UP_MS ? "failed" : "waiting";
}

/** Why it wasn't sent, for its bubble. */
export const outboxError = (m: OutboxMessage) =>
  m.status === "failed"
    ? (m.error ?? "ما اتبعتتش")
    : m.status === "sending"
      ? // the bot stopped halfway: it may have gone out
        "مش واضح إذا كانت اتبعتت — بص على المحادثة في واتساب"
      : "البوت مش شغال، فالرسالة ما اتبعتتش";

/** Can be handed to the bot again (one the bot stopped sending halfway may have gone out). */
export const canRetry = (m: OutboxMessage) => m.status !== "sending";
