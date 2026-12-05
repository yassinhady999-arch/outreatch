import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

/**
 * The bot's live status (table bot_status, drizzle/migrations/0012_bot_status.sql): one row per
 * WhatsApp session (one session per sending number), written by the bot on every change and once a
 * minute, read by the «ربط واتساب» page and the header badge.
 */
export type BotStatus = Database["public"]["Tables"]["bot_status"]["Row"];

/** The page needs the SQL of 0012_bot_status.sql. */
export class BotStatusMissingError extends Error {}

/** No heartbeat for this long = not running (the bot writes one every minute). */
export const STALE_MS = 3 * 60_000;

export type BotHealth = "never" | "offline" | "qr" | "connecting" | "connected";

/** Every session the bot ever wrote, «default» first. */
export async function fetchBotStatuses(): Promise<BotStatus[]> {
  const { data, error } = await supabase.from("bot_status").select("*");
  if (error) {
    const missing =
      error.code === "42P01" || error.code === "PGRST205" || /bot_status/.test(error.message ?? "");
    throw missing ? new BotStatusMissingError(error.message) : error;
  }
  const order = (s: string) => (s === "default" ? 0 : Number(s) || 99);
  return [...data].sort((a, b) => order(a.session) - order(b.session));
}

const fresh = (s: BotStatus, now: number) =>
  s.state !== "stopped" && now - new Date(s.seen_at).getTime() <= STALE_MS;

/** One session. */
export function sessionHealth(s: BotStatus, now = Date.now()): Exclude<BotHealth, "never"> {
  if (!fresh(s, now)) return "offline";
  if (s.state === "qr" && s.qr_image) return "qr";
  if (s.state === "connected") return "connected";
  return "connecting";
}

/** The bot as a whole: not running when no session has a fresh heartbeat, else the worst session. */
export function botHealth(list: BotStatus[] | null | undefined, now = Date.now()): BotHealth {
  if (!list?.length) return "never";
  const running = list.filter((s) => fresh(s, now));
  if (!running.length) return "offline";
  const states = running.map((s) => sessionHealth(s, now));
  if (states.includes("qr")) return "qr";
  if (states.includes("connecting")) return "connecting";
  return "connected";
}

/** The sessions worth showing: the running ones (a stale one only when nothing runs). */
export function visibleSessions(list: BotStatus[], now = Date.now()): BotStatus[] {
  const running = list.filter((s) => fresh(s, now));
  return running.length ? running : list;
}

/** The header badge: short text and its colour classes. */
export const HEALTH_BADGE: Record<BotHealth, { text: string; tone: string }> = {
  connected: { text: "البوت شغال", tone: "bg-success text-success-foreground" },
  qr: { text: "اربط واتساب", tone: "bg-warning text-warning-foreground" },
  connecting: { text: "البوت بيتصل…", tone: "bg-info text-info-foreground" },
  offline: { text: "البوت واقف", tone: "bg-destructive/15 text-destructive" },
  never: { text: "شغّل البوت", tone: "bg-destructive/15 text-destructive" },
};
