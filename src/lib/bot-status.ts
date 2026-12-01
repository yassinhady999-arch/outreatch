import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

/**
 * The bot's live status (table bot_status, drizzle/migrations/0012_bot_status.sql): written by
 * the bot on every change and once a minute, read by the «ربط واتساب» page and the header badge.
 */
export type BotStatus = Database["public"]["Tables"]["bot_status"]["Row"];

/** The page needs the SQL of 0012_bot_status.sql. */
export class BotStatusMissingError extends Error {}

/** No heartbeat for this long = the bot isn't running (it writes one every minute). */
export const STALE_MS = 3 * 60_000;

export type BotHealth = "never" | "offline" | "qr" | "connecting" | "connected";

/** The most recently seen bot session, or null when the bot never wrote one. */
export async function fetchBotStatus(): Promise<BotStatus | null> {
  const { data, error } = await supabase
    .from("bot_status")
    .select("*")
    .order("seen_at", { ascending: false })
    .limit(1);
  if (error) {
    const missing =
      error.code === "42P01" || error.code === "PGRST205" || /bot_status/.test(error.message ?? "");
    throw missing ? new BotStatusMissingError(error.message) : error;
  }
  return data[0] ?? null;
}

export function botHealth(s: BotStatus | null | undefined, now = Date.now()): BotHealth {
  if (!s) return "never";
  if (s.state === "stopped" || now - new Date(s.seen_at).getTime() > STALE_MS) return "offline";
  if (s.state === "qr" && s.qr_image) return "qr";
  if (s.state === "connected") return "connected";
  return "connecting";
}

/** The header badge: short text and its colour classes. */
export const HEALTH_BADGE: Record<BotHealth, { text: string; tone: string }> = {
  connected: { text: "البوت شغال", tone: "bg-success text-success-foreground" },
  qr: { text: "اربط واتساب", tone: "bg-warning text-warning-foreground" },
  connecting: { text: "البوت بيتصل…", tone: "bg-info text-info-foreground" },
  offline: { text: "البوت واقف", tone: "bg-destructive/15 text-destructive" },
  never: { text: "شغّل البوت", tone: "bg-destructive/15 text-destructive" },
};
