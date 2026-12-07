// Mersal bot: links the sending WhatsApp numbers (QR, like WhatsApp Web), greets each number's
// assigned clinics on its own, then holds the conversation in script.mjs: each real reply from a
// clinic gets the next message, and a clinic that never answers gets one follow-up. Every
// message of a clinic's chat (the bot's, yours and theirs) is kept in the table «messages».
// One process runs one WhatsApp session per active sending number («أرقام الإرسال»): a number
// added on the site gets its own session, whose QR code shows on the site's «ربط واتساب» page.
// Usage: node --env-file=.env index.mjs [sessionName]   (a name = run only that one session)
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exec } from "node:child_process";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  generateMessageIDV2,
  isLidUser,
  jidNormalizedUser,
  normalizeMessageContent,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import { createClient } from "@supabase/supabase-js";
import pino from "pino";
import QRCode from "qrcode";
import qrTerminal from "qrcode-terminal";
import { useSupabaseAuthState } from "./auth-store.mjs";
import {
  botAuthored,
  cleanText,
  DEFAULT_SCHEDULE,
  GREETING,
  incomingAction,
  isAutoReply,
  managerPhoneIn,
  manualMessageAction,
  messageInfo,
  messageText,
  outboxExpiredReason,
  outboxPlan,
  parseHours,
  parseSchedule,
  phoneCandidates,
  phoneToJid,
  planNextGreeting,
  randomBetween,
  scriptMessage,
  TAKEN_OVER,
  toISODate,
  whatsappNumber,
  withinHours,
} from "./core.mjs";
import { FOLLOW_UP, SCRIPT } from "./script.mjs";

const env = (name, fallback) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") {
    console.error(`ناقص ${name} في ملف bot/.env — افتح الملف واكتبه.`);
    process.exit(1);
  }
  return value;
};

const SUPABASE_URL = env("SUPABASE_URL");
const SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY");
const BOT_EMAIL = env("BOT_EMAIL");
const BOT_PASSWORD = env("BOT_PASSWORD");
// Greetings per time window, e.g. 5 between 9 and 12 (see DEFAULT_SCHEDULE)
const SCHEDULE = parseSchedule(env("SCHEDULE", DEFAULT_SCHEDULE));
// Minutes between two greetings (a fresh random value after each one)
const GAP_MIN = Number(env("GAP_MIN_MINUTES", "15"));
const GAP_MAX = Number(env("GAP_MAX_MINUTES", "25"));
// Minutes after a clinic's reply before the next message goes out
const REPLY_DELAY = Number(env("REPLY_DELAY_MINUTES", "3"));
// Hours when the «did my message arrive?» follow-up may go out (it says «مساء الخير»)
const FOLLOW_UP_HOURS = parseHours(env("FOLLOW_UP_HOURS", "16-21"));
// …to a clinic that hasn't answered the greeting for this long, and not after FOLLOW_UP_MAX_DAYS
const FOLLOW_UP_AFTER_HOURS = 24;
const FOLLOW_UP_MAX_DAYS = 3;
// Where the WhatsApp sessions live: "files" (bot/auth/) or "supabase" (table wa_auth,
// needed on a server like Render whose disk is wiped on every restart)
const SESSION_STORE = env("SESSION_STORE", "files");
// A session name on the command line (or SESSION_NAME) runs only that session; without one the
// bot runs «default» plus one more session for each further active sending number
const ONLY_SESSION = process.argv[2] || process.env.SESSION_NAME || "";

const here = path.dirname(fileURLToPath(import.meta.url));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Also kept in bot/bot.log, to see what happened while nobody watched the window
const logFile = path.join(here, "bot.log");
const log = (...args) => {
  const now = new Date();
  console.log(`[${now.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}]`, ...args);
  fs.appendFile(logFile, `[${now.toLocaleString("ar-EG")}] ${args.join(" ")}\n`, () => {});
};

// Anything unexpected: log it and exit, so start-bot.bat starts the bot again
for (const event of ["unhandledRejection", "uncaughtException"]) {
  process.on(event, (err) => {
    log(`وقف بسبب خطأ غير متوقع (${event}):`, err?.stack || err);
    setTimeout(() => process.exit(1), 500);
  });
}

/* ---------- database (as the site user, so it only sees their own data) ---------- */

const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: true },
});
const userId = await (async () => {
  const { data, error } = await db.auth.signInWithPassword({ email: BOT_EMAIL, password: BOT_PASSWORD });
  if (error) {
    console.error("تعذّر تسجيل الدخول للموقع بالإيميل والباسورد اللي في bot/.env:", error.message);
    process.exit(1);
  }
  log("✓ اتسجّل الدخول للموقع");
  return data.user.id;
})();

/** The sending number in the site's «أرقام الإرسال» that this WhatsApp account is. */
async function findSender(ownJid) {
  const own = ownJid.split("@")[0];
  const { data, error } = await db.from("senders").select("id, phone, label, active, daily_limit");
  if (error) throw error;
  return data.find((s) => whatsappNumber(s.phone) === own) ?? null;
}

/** All of today's assignments of this sender (sent or not), with their leads. */
async function todaysAssignments(senderId) {
  const today = toISODate(new Date());
  // Rolls yesterday's ungreeted clinics over and fills today's slots, same as opening the site
  await db.rpc("distribute_leads", { p_today: today });
  const { data, error } = await db
    .from("assignments")
    .select("id, sent, created_at, leads(id, phone, name, message, greeted_at, status, no_whatsapp)")
    .eq("sender_id", senderId)
    .eq("assign_date", today);
  if (error) throw error;
  return data;
}

const LEAD_FIELDS =
  "id, phone, name, city, message, greeted_at, status, step, last_out_at, reply_pending_at, replied_at";

async function leadForPhone(pnJid) {
  const { data, error } = await db
    .from("leads")
    .select(LEAD_FIELDS)
    .in("phone", phoneCandidates(pnJid))
    .limit(1);
  if (error) throw error;
  return data[0] ?? null;
}

/**
 * The clinic whose management number this chat is (the number it sent, page «الردود»). Only
 * for the record: the script is for the clinic's own chat. null before the SQL of
 * 0011_conversations.sql ran (no such column yet).
 */
async function leadForManager(pnJid) {
  const { data, error } = await db
    .from("leads")
    .select(LEAD_FIELDS)
    .in("manager_phone", phoneCandidates(pnJid))
    .limit(1);
  return error ? null : (data[0] ?? null);
}

/* ---------- the conversation record (table messages, page «الردود») ---------- */

// The table is new (drizzle/migrations/0011_conversations.sql): until its SQL ran in Supabase the
// bot keeps working as before and says so in the log every half hour
let recordWarnedAt = 0;
function recordFailed(error) {
  if (Date.now() - recordWarnedAt < 30 * 60_000) return;
  recordWarnedAt = Date.now();
  log(
    `⚠️ المحادثات مش بتتحفظ (${error?.message ?? error}) — شغّل كود drizzle/migrations/0011_conversations.sql في Supabase (SQL Editor)`,
  );
}

/** Seconds of a WhatsApp timestamp (a number or a protobuf Long). */
const seconds = (t) => (t && typeof t === "object" ? (t.toNumber?.() ?? t.low ?? 0) : Number(t) || 0);
const sentAtOf = (m) => new Date(seconds(m.messageTimestamp) * 1000 || Date.now()).toISOString();
const chatPhone = (pnJid) => `+${String(pnJid).split("@")[0].split(":")[0]}`;

// The bot's own texts, to tell its old messages from yours in the phone's history
const BOT_TEXTS = [GREETING, ...SCRIPT, FOLLOW_UP];

/** An old message from the phone as a row of the record (null when it is no message). */
function historyRow(m) {
  const info = messageInfo(normalizeMessageContent(m.message));
  if (!info) return null;
  const fromMe = !!m.key.fromMe;
  const auto = !fromMe && isAutoReply(info.body, null);
  const author = fromMe ? (botAuthored(info.body, BOT_TEXTS) ? "bot" : "me") : "clinic";
  return { info, fromMe, auto, row: { wa_id: m.key.id, author, kind: info.kind, body: info.body, auto, sent_at: sentAtOf(m) } };
}

const who = (lead) => lead.name || lead.phone;
const snippet = (text) => (text.length > 40 ? `${text.slice(0, 40)}…` : text).replace(/\s+/g, " ");

const WAIT_REASON = {
  outside: "برّه مواعيد الإرسال",
  "window-full": "خلصت تحيات الفترة دي",
  gap: "بين كل تحية والتانية",
  "none-left": "مفيش عيادات مستنية تحية دلوقتي",
};
const clock = (d) => d.toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });

// Render gives the service's address; a visit every 10 minutes keeps its free plan from
// putting the bot to sleep (it sleeps after 15 minutes without visits).
const PUBLIC_URL = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || "";

/*
 * The WhatsApp Web version the sockets say they are. WhatsApp refuses old ones with "Connection
 * Failure" 405 — on 6 December both numbers were refused all night: Baileys' own version file had
 * moved (404), so the old version built into Baileys was used. The version now comes from
 * web.whatsapp.com itself (Baileys' file as a second choice), is kept 6 hours, fetched again after
 * a 405, and a slow fetch (8 s) never holds up a reconnect.
 */
// Accepted by WhatsApp on 6 December 2026 (checked): used only when neither fetch works
const KNOWN_GOOD_WA_VERSION = [2, 3000, 1057597896];
let waVersion = null;
let waVersionAt = 0;
const within = (promise, ms) => Promise.race([promise.catch(() => null), sleep(ms).then(() => null)]);
async function latestWaVersion(force = false) {
  if (!force && waVersion && Date.now() - waVersionAt < 6 * 3600_000) return waVersion;
  const web = await within(fetchLatestWaWebVersion(), 8000);
  const found = web?.isLatest ? web : await within(fetchLatestBaileysVersion(), 8000);
  if (found?.isLatest) {
    if (found.version.join(".") !== waVersion?.join(".")) log(`نسخة واتساب ويب: ${found.version.join(".")}`);
    waVersion = found.version;
    waVersionAt = Date.now();
  }
  return waVersion ?? KNOWN_GOOD_WA_VERSION;
}

/* ---------- one WhatsApp session per sending number ---------- */

/** name → session (see createSession). */
const sessions = new Map();

function createSession(session) {
  // Log lines of a session other than the first say which one
  const slog = (...args) => log(...(session === "default" ? [] : [`[جلسة ${session}]`]), ...args);
  const authDir = path.join(here, "auth", session);
  const qrFile = path.join(here, `qr-${session}.png`);

  /* ----- its status on the site (table bot_status, page «ربط واتساب») ----- */

  // What the site shows: running or not (seen_at, every minute), linked or not, the QR code to
  // scan, what the session is doing now and its last error. Written in order, one at a time.
  const status = {
    state: "starting",
    qr_image: null,
    phone: null,
    sender_ok: null,
    note: null,
    last_error: null,
    last_error_at: null,
    greeted_today: 0,
    started_at: new Date().toISOString(),
  };
  let statusWrite = Promise.resolve();
  let statusWarned = false;
  function report(patch = {}) {
    Object.assign(status, patch);
    const row = { user_id: userId, session, ...status, seen_at: new Date().toISOString() };
    statusWrite = statusWrite
      .then(async () => {
        const { error } = await db.from("bot_status").upsert(row, { onConflict: "user_id,session" });
        if (error && !statusWarned) {
          slog(
            `⚠️ حالة البوت مش بتوصل للموقع (${error.message}) — شغّل كود drizzle/migrations/0012_bot_status.sql في Supabase (SQL Editor)`,
          );
        }
        statusWarned = !!error;
      })
      .catch(() => {});
    return statusWrite;
  }
  /** The error the site shows under «آخر خطأ». */
  const reportError = (e) =>
    report({ last_error: String(e?.message ?? e).slice(0, 300), last_error_at: new Date().toISOString() });

  /* ----- WhatsApp ----- */

  let sock = null;
  let sender = null;
  let connected = false;
  let pendingQr = null; // shown at /qr while the number isn't linked

  /*
   * Staying connected. Every connect() makes a new socket and bumps `gen`: events of older sockets
   * are ignored. A failed or stuck attempt never ends the retries: each failure schedules the next
   * one (5 s, 10 s, 20 s … up to 5 minutes), and a watchdog starts a fresh attempt when the number
   * has been down for 4 minutes with no attempt in progress — before this, one stuck attempt (the
   * server's network blinking) left the number «بيتصل» for hours.
   */
  let gen = 0;
  let reconnectTimer = null;
  let downSince = Date.now(); // null while connected (or waiting for a QR scan)
  let attempts = 0;
  let lastAttemptAt = 0;
  let refreshVersion = false; // after a 405: fetch WhatsApp Web's version again before the next attempt

  /** Down for 4 minutes with no attempt in progress (stuck or never scheduled) → a fresh attempt. */
  function watchdog() {
    if (connected || pendingQr || downSince === null) return;
    if (Date.now() - downSince < 4 * 60_000 || Date.now() - lastAttemptAt < 4 * 60_000) return;
    slog("⚠️ واتساب مش متصل بقاله أكتر من 4 دقايق — بيبدأ محاولة اتصال جديدة");
    scheduleReconnect(0);
  }

  function scheduleReconnect(wait) {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      connect().catch((e) => {
        slog("تعذّر الاتصال:", e?.message ?? e);
        reportError(`تعذّر الاتصال بواتساب: ${e?.message ?? e}`);
        scheduleReconnect(60_000);
      });
    }, wait);
  }


  /** The session store, opened once and kept across reconnects. */
  let auth = null;
  async function openAuth() {
    if (SESSION_STORE === "supabase") {
      const store = await useSupabaseAuthState(db, session, slog);
      slog(store.isNew ? "مفيش جلسة واتساب محفوظة — هيظهر كود QR" : "✓ جلسة واتساب اتقرت من قاعدة البيانات");
      return store;
    }
    fs.mkdirSync(authDir, { recursive: true });
    const store = await useMultiFileAuthState(authDir);
    return {
      ...store,
      flush: async () => {},
      clear: async () => fs.rmSync(authDir, { recursive: true, force: true }),
    };
  }

  async function connect() {
    const my = ++gen;
    lastAttemptAt = Date.now();
    auth ??= await openAuth();
    const version = await latestWaVersion(refreshVersion);
    refreshVersion = false;
    if (my !== gen) return; // a newer attempt started meanwhile
    // Drop the socket of an earlier attempt, if any (its events are ignored from now on)
    try {
      sock?.end(undefined);
    } catch {}
    sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: auth.state,
      browser: Browsers.windows("Mersal"),
      logger: pino({ level: "silent" }),
      markOnlineOnConnect: false,
    });
    sock.ev.on("creds.update", auth.saveCreds);

    sock.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
      if (my !== gen) return; // an old socket
      if (qr) {
        pendingQr = qr;
        report({ state: "qr", qr_image: await QRCode.toDataURL(qr, { width: 360, margin: 2 }), phone: null, sender_ok: null, note: null });
        qrTerminal.generate(qr, { small: true });
        if (process.platform === "win32") {
          await QRCode.toFile(qrFile, qr, { width: 360 });
          exec(`start "" "${qrFile}"`);
        }
        slog(
          "امسح الكود من واتساب: الإعدادات ← الأجهزة المرتبطة ← ربط جهاز. الكود ظاهر في صفحة «ربط واتساب» على الموقع" +
            (PUBLIC_URL ? ` وفي ${PUBLIC_URL}/qr` : ""),
        );
      }
      if (connection === "open") {
        pendingQr = null;
        fs.rmSync(qrFile, { force: true });
        const ownJid = jidNormalizedUser(sock.user.id);
        const own = ownJid.split("@")[0];
        // The same number scanned into a second session would greet its clinics twice
        const twin = [...sessions.values()].find((s) => s !== self && s.connected && s.phone === own);
        if (twin) {
          slog(`⚠️ الرقم ${own} مربوط بالفعل في جلسة تانية — بيفصله من الجلسة دي`);
          reportError(`الرقم ${own} مربوط بالفعل — امسح الكود ده من موبايل رقم الإرسال اللي لسه مش مربوط`);
          await sock.logout().catch(() => {});
          return;
        }
        connected = true;
        downSince = null;
        attempts = 0;
        sender = await findSender(ownJid).catch(() => null);
        slog(`✓ واتساب متصل (${own})`);
        if (!sender) slog("⚠️ الرقم ده مش متسجل في «أرقام الإرسال» على الموقع — هرد على العيادات بس، ومش هبعت تحيات.");
        else slog(`رقم الإرسال: ${sender.label || sender.phone} · الحد اليومي ${sender.daily_limit}`);
        report({ state: "connected", qr_image: null, phone: own, sender_ok: !!sender?.active, note: "✓ واتساب متصل" });
      }
      if (connection === "close") {
        connected = false;
        pendingQr = null;
        downSince ??= Date.now();
        attempts++;
        const code = lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          // The phone (or WhatsApp) removed this linked device: forget the session and show a
          // new QR code on the site straight away, instead of exiting and waiting for the host
          await auth.clear().catch((e) => slog("تعذّر مسح الجلسة:", e.message));
          auth = null;
          sender = null;
          attempts = 0;
          slog("⚠️ واتساب طلّع البوت من الأجهزة المرتبطة — افتح صفحة «ربط واتساب» على الموقع وامسح الكود الجديد.");
          report({ state: "connecting", qr_image: null, phone: null, sender_ok: null, note: "واتساب طلّع البوت من الأجهزة المرتبطة — بيجهّز كود جديد" });
          scheduleReconnect(3000);
          return;
        }
        // Another copy of the bot opened the same number (e.g. the laptop and the server at
        // once). Back off so the two don't keep kicking each other out.
        // 405 "Connection Failure": WhatsApp refuses this WhatsApp Web version — get the current one
        if (code === 405) refreshVersion = true;
        const replaced = code === DisconnectReason.connectionReplaced;
        // 5 s, 10 s, 20 s … then every 5 minutes
        const wait = replaced ? 10 * 60_000 : Math.min(5000 * 2 ** Math.min(attempts - 1, 6), 5 * 60_000);
        const why = lastDisconnect?.error?.message ?? "";
        slog(
          replaced
            ? "⚠️ نسخة تانية من البوت فتحت نفس الرقم — هستنى 10 دقايق. شغّل البوت في مكان واحد بس."
            : `الاتصال وقع (كود ${code ?? "؟"}${why ? ` · ${why}` : ""}) — محاولة ${attempts}، بيرجع يتصل بعد ${Math.round(wait / 1000)} ثانية…`,
        );
        report({
          state: "connecting",
          note: replaced
            ? "نسخة تانية من البوت فتحت نفس الرقم — بيستنى 10 دقايق. شغّل البوت في مكان واحد بس"
            : `الاتصال بواتساب وقع — بيحاول يرجع (محاولة ${attempts})`,
        });
        if (attempts >= 3) reportError(`الاتصال بواتساب وقع ${attempts} مرات ورا بعض (كود ${code ?? "؟"}${why ? ` · ${why}` : ""})`);
        scheduleReconnect(wait);
      }
    });

    // "notify": new messages. "append": messages that arrived while the bot was offline
    // (a restart), plus the bot's own sends, which are skipped by their id.
    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify" && type !== "append") return;
      for (const m of messages) {
        const jid = m.key.remoteJid;
        if (!jid || !(jid.endsWith("@s.whatsapp.net") || isLidUser(jid))) continue;
        if (!m.key.fromMe) onIncoming(m, jid).catch((e) => slog("خطأ وأنا برد:", e.message));
        else if (!botSent.has(m.key.id)) onManual(m, jid).catch((e) => slog("خطأ:", e.message));
      }
    });

    // Old messages the phone sends on request (askOlderMessages), or when a number is linked
    sock.ev.on("messaging-history.set", ({ messages }) => {
      saveHistory(messages ?? []).catch((e) => slog("خطأ وأنا بحفظ المحادثة القديمة:", e.message));
    });
  }

  /** Replies waiting at least REPLY_DELAY minutes for this number's next script message. */
  async function dueReplies() {
    let q = db
      .from("leads")
      .select(`${LEAD_FIELDS}, assignments!inner(sender_id)`)
      .not("reply_pending_at", "is", null)
      .lte("reply_pending_at", new Date(Date.now() - REPLY_DELAY * 60_000).toISOString())
      .order("reply_pending_at")
      .limit(5);
    if (sender) q = q.eq("assignments.sender_id", sender.id);
    // With several numbers, one that isn't a sending number never answers the others' clinics
    else if (sessions.size > 1) return [];
    const { data, error } = await q;
    if (error) throw error;
    return data;
  }

  /** The oldest clinic of this number that never answered its greeting (24 h – 3 days ago). */
  async function dueFollowUp() {
    const now = Date.now();
    let q = db
      .from("leads")
      .select("id, phone, name, assignments!inner(sender_id, sent)")
      // Not one marked «اتبعت»: someone already wrote to it (e.g. you, from the site)
      .eq("assignments.sent", false)
      .eq("step", 0)
      .eq("status", "assigned")
      .eq("no_whatsapp", false)
      .is("followed_up_at", null)
      .is("reply_pending_at", null)
      .lte("greeted_at", new Date(now - FOLLOW_UP_AFTER_HOURS * 3600_000).toISOString())
      .gte("greeted_at", new Date(now - FOLLOW_UP_MAX_DAYS * 86400_000).toISOString())
      .order("greeted_at")
      .limit(1);
    if (sender) q = q.eq("assignments.sender_id", sender.id);
    else if (sessions.size > 1) return null;
    const { data, error } = await q;
    if (error) throw error;
    return data[0] ?? null;
  }

  // Ids of the messages the bot sent, to tell them from the ones you write yourself
  const botSent = new Set();
  // lead id → the business name its WhatsApp account showed on its last message
  const waNames = new Map();

  /** "Typing…" for a few seconds first, like a person, then the message (kept in the clinic's record). */
  async function typeAndSend(jid, text, lead) {
    try {
      await sock.sendPresenceUpdate("composing", jid);
      await sleep(randomBetween(3, 7) * 1000);
      await sock.sendPresenceUpdate("paused", jid);
    } catch {}
    const messageId = generateMessageIDV2(sock.user?.id);
    botSent.add(messageId);
    if (botSent.size > 2000) botSent.delete(botSent.values().next().value);
    await sock.sendMessage(jid, { text }, { messageId });
    if (lead) {
      await saveMessage(lead, phoneToJid(lead.phone), {
        wa_id: messageId,
        author: "bot",
        kind: "text",
        body: text,
        sent_at: new Date().toISOString(),
      });
    }
  }

  /** The phone-number id of a chat (chats can be addressed by a hidden id, a LID). */
  async function phoneJidOf(m, jid) {
    return isLidUser(jid)
      ? (m.key.remoteJidAlt ?? (await sock.signalRepository.lidMapping.getPNForLID(jid)))
      : jid;
  }

  /** Keeps one message of a lead's chat. The same message twice (same WhatsApp id) is saved once. */
  async function saveMessage(lead, pnJid, row) {
    try {
      const { error } = await db.from("messages").insert({
        lead_id: lead.id,
        sender_id: sender?.id ?? null,
        chat_phone: chatPhone(pnJid),
        auto: false,
        ...row,
        body: String(row.body ?? "").slice(0, 4000),
      });
      if (error && error.code !== "23505") recordFailed(error);
      return !error;
    } catch (e) {
      recordFailed(e);
      return false;
    }
  }

  /** Numbers that are never the management's: the clinic's own and this sending number. */
  const ownNumbers = (lead) => [
    lead.phone,
    sender?.phone,
    sock?.user?.id ? jidNormalizedUser(sock.user.id).split("@")[0] : null,
  ];

  /**
   * A number in the clinic's answer after the bot asked for the management's (step ≥ 1) becomes
   * its «رقم الإدارة». `onlyIfEmpty`: from an old message, which never replaces a newer one.
   */
  async function captureManagerPhone(lead, info, onlyIfEmpty = false) {
    const phone = managerPhoneIn(info, ownNumbers(lead));
    if (!phone) return;
    let q = db
      .from("leads")
      .update({ manager_phone: phone, manager_phone_at: new Date().toISOString() })
      .eq("id", lead.id);
    if (onlyIfEmpty) q = q.is("manager_phone", null);
    const { data, error } = await q.select("id");
    if (error) return recordFailed(error);
    if (!data?.length) return; // it already had one: an old message never replaces it
    slog(`📇 ${who(lead)} بعتت رقم الإدارة ${phone} — اتسجّل في صفحتي «الردود» و«أرقام الإدارة»`);
    // Its chat with that number may have come earlier in the phone's history
    await releaseHeldChat({ ...lead, manager_phone: phone }, phone);
  }

  /**
   * During a history sync, the messages of chats that belong to no client are kept in MEMORY for
   * half an hour, never in the database: a management number found later in the same sync (or
   * live) takes its old chat from here. Whatever is left is forgotten.
   */
  const heldChats = new Map(); // "+digits" → [{ m, pnJid }]
  let heldCount = 0;
  let heldTimer = null;
  function holdChat(pnJid, m) {
    if (heldCount >= 50_000) return;
    const phone = chatPhone(pnJid);
    const list = heldChats.get(phone) ?? [];
    list.push({ m, pnJid });
    heldChats.set(phone, list);
    heldCount++;
    clearTimeout(heldTimer);
    heldTimer = setTimeout(() => {
      heldChats.clear();
      heldCount = 0;
    }, 30 * 60_000);
  }

  /** Saves the held chat of a number that just became a clinic's management number. */
  async function releaseHeldChat(lead, phone) {
    const key = `+${String(phone).replace(/\D/g, "")}`;
    const list = heldChats.get(key);
    if (!list) return;
    heldChats.delete(key);
    heldCount -= list.length;
    let saved = 0;
    for (const { m, pnJid } of list) {
      const row = historyRow(m)?.row;
      if (row && (await saveMessage(lead, pnJid, row))) saved++;
    }
    if (saved) slog(`📜 اتحفظ ${saved} رسالة قديمة مع رقم الإدارة ${key} (${who(lead)})`);
  }

  /**
   * The first time a clinic's chat moves in this run, its older messages (from before the record
   * existed) are asked from the phone: up to 50, one chat a minute, 30 a day. They come back as
   * «messaging-history.set» (saveHistory).
   */
  const askedHistory = new Set();
  let historyQueue = Promise.resolve();
  // At most one request a minute and 30 a day, like a person scrolling up in WhatsApp Web
  const HISTORY_ASKS_PER_DAY = 30;
  const historyAsks = [];
  const historyAsksToday = () => historyAsks.filter((t) => Date.now() - t < 86400_000).length;
  function askOlderMessages(lead, m) {
    const chat = m.key?.remoteJid;
    if (!chat || askedHistory.has(chat) || askedHistory.size >= 2000) return;
    askedHistory.add(chat);
    historyQueue = historyQueue.then(async () => {
      try {
        const { count, error } = await db
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("lead_id", lead.id)
          .lt("sent_at", sentAtOf(m));
        // no table yet (the count comes back empty), or the older messages are already kept
        if (error || count === null || count > 0) return;
        if (historyAsksToday() >= HISTORY_ASKS_PER_DAY) return;
        historyAsks.push(Date.now());
        await sock.fetchMessageHistory(50, m.key, seconds(m.messageTimestamp) * 1000);
        slog(`📜 طلبت المحادثة القديمة مع ${who(lead)} من الموبايل`);
        await sleep(60_000);
      } catch (e) {
        slog("تعذّر طلب المحادثة القديمة:", e.message);
      }
    });
  }

  /** Old messages from the phone: those of clients' chats are kept, with any management number in them. */
  async function saveHistory(messages) {
    const chats = new Map(); // chat id → { lead, pnJid, own } (lead null: no client's chat)
    const latestNumber = new Map(); // lead id → its newest old message with a number
    let saved = 0;
    for (const m of messages) {
      const jid = m.key?.remoteJid;
      if (!jid || !m.key.id || !(jid.endsWith("@s.whatsapp.net") || isLidUser(jid))) continue;
      const parsed = historyRow(m);
      if (!parsed) continue;
      const { info, fromMe, auto, row } = parsed;
      if (!chats.has(jid)) {
        const pnJid = await phoneJidOf(m, jid).catch(() => null);
        const own = pnJid ? await leadForPhone(pnJid).catch(() => null) : null;
        const lead = own ?? (pnJid ? await leadForManager(pnJid) : null);
        chats.set(jid, { lead, pnJid, own: !!own });
      }
      const chat = chats.get(jid);
      if (!chat.lead) {
        // maybe a management number that a clinic's chat later in the history gives
        if (chat.pnJid) holdChat(chat.pnJid, m);
        continue;
      }
      const at = row.sent_at;
      if (await saveMessage(chat.lead, chat.pnJid, row)) saved++;
      const asked = (chat.lead.step ?? 0) >= 1;
      if (!fromMe && !auto && chat.own && asked && managerPhoneIn(info, ownNumbers(chat.lead))) {
        const prev = latestNumber.get(chat.lead.id);
        if (!prev || at > prev.at) latestNumber.set(chat.lead.id, { lead: chat.lead, info, at });
      }
    }
    for (const { lead, info } of latestNumber.values()) await captureManagerPhone(lead, info, true);
    if (saved) slog(`📜 اتحفظ ${saved} رسالة قديمة من محادثات العملاء`);
  }

  /**
   * A message you wrote yourself to a clinic (phone, WhatsApp Web, the site's buttons). After
   * the greeting the bot carries on; anything else means you're handling it: no script and
   * no follow-up from the bot, and its replies get «متابعة».
   */
  async function onManual(m, jid) {
    const content = normalizeMessageContent(m.message);
    const text = messageText(content);
    if (text === null) return;
    const pnJid = await phoneJidOf(m, jid);
    if (!pnJid) return;
    const lead = await leadForPhone(pnJid);
    // Kept in the record: your message to the clinic, or to the management number it gave
    const owner = lead ?? (await leadForManager(pnJid));
    const info = messageInfo(content);
    if (owner && info) {
      await saveMessage(owner, pnJid, { wa_id: m.key.id, author: "me", kind: info.kind, body: info.body, sent_at: sentAtOf(m) });
      askOlderMessages(owner, m);
    }
    await afterManual(lead, text, new Date(Number(m.messageTimestamp) * 1000 || Date.now()).toISOString());
  }

  /** After you wrote to a clinic yourself: the bot carries on after a salam, otherwise leaves it to you. */
  async function afterManual(lead, text, at) {
    const action = manualMessageAction(lead, text);
    if (action === "ignore") return;
    const patch = { last_out_at: at, ...(lead.greeted_at ? {} : { greeted_at: at }) };
    if (action === "takeover") Object.assign(patch, { step: TAKEN_OVER, reply_pending_at: null });
    const { error } = await db.from("leads").update(patch).eq("id", lead.id);
    if (error) throw error;
    if (action === "takeover") slog(`✋ إنت كلّمت ${who(lead)} بنفسك — البوت مش هيبعتلها حاجة تاني`);
  }

  /* ----- messages written on the site («اكتب رسالة» under a conversation, table outbox) ----- */

  /** Sends one message written on the site from this number, kept in the record as yours. */
  async function sendFromSite(row) {
    if (!connected || !sock?.user?.id) return;
    // Taken first: the same message is never sent twice
    const { data: taken, error } = await db
      .from("outbox")
      .update({ status: "sending", sender_id: sender?.id ?? null })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id");
    if (error) throw error;
    if (!taken?.length) return;
    const fail = (why) =>
      db.from("outbox").update({ status: "failed", error: String(why).slice(0, 300) }).eq("id", row.id);
    const number = whatsappNumber(row.chat_phone);
    const messageId = generateMessageIDV2(sock.user.id);
    try {
      const [check] = (await sock.onWhatsApp(number)) ?? [];
      if (!check?.exists) return void (await fail("الرقم ده مالوش واتساب"));
      botSent.add(messageId);
      if (botSent.size > 2000) botSent.delete(botSent.values().next().value);
      await sock.sendMessage(check.jid || `${number}@s.whatsapp.net`, { text: row.body }, { messageId });
    } catch (e) {
      slog("✗ رسالتك من الموقع ما اتبعتتش:", e?.message ?? e);
      reportError(`رسالة من الموقع ما اتبعتتش: ${e?.message ?? e}`);
      return void (await fail(`ما اتبعتتش: ${e?.message ?? e}`));
    }
    const at = new Date().toISOString();
    await db.from("outbox").update({ status: "sent", wa_id: messageId, sent_at: at, error: null }).eq("id", row.id);
    const pnJid = `${number}@s.whatsapp.net`;
    await saveMessage({ id: row.lead_id }, pnJid, { wa_id: messageId, author: "me", kind: "text", body: row.body, sent_at: at });
    // Your message to the clinic itself (not to its management) leaves the clinic to you
    const lead = await leadForPhone(pnJid);
    await afterManual(lead, row.body, at);
    slog(`✉️ رسالتك من الموقع اتبعتت لـ ${lead ? who(lead) : row.chat_phone}`);
  }

  /**
   * A message from a clinic. A real reply gets the next script message REPLY_DELAY minutes
   * later (replyLoop sends it; noted in the database so a restart doesn't lose it).
   */
  async function onIncoming(m, jid) {
    const content = normalizeMessageContent(m.message);
    const text = messageText(content);
    if (text === null) return; // not a message (a removed reaction, a protocol notice…)
    const pnJid = await phoneJidOf(m, jid);
    if (!pnJid) return;
    const lead = await leadForPhone(pnJid);
    if (lead && m.verifiedBizName) waNames.set(lead.id, m.verifiedBizName);
    const ourLast = lead?.last_out_at ?? lead?.greeted_at;
    const at = seconds(m.messageTimestamp) * 1000 || Date.now();
    const secondsAfterOurs = ourLast ? (at - new Date(ourLast).getTime()) / 1000 : null;
    // The first real answer (not an auto-reply), for the analytics page's response time
    const firstReply = lead && !lead.replied_at ? { replied_at: new Date(at).toISOString() } : {};

    // Kept in the record: the clinic's message, or one from the management number it gave
    const owner = lead ?? (await leadForManager(pnJid));
    const info = messageInfo(content);
    const auto = !!lead && isAutoReply(text, secondsAfterOurs);
    if (owner && info) {
      const row = { wa_id: m.key.id, author: "clinic", kind: info.kind, body: info.body, auto, sent_at: new Date(at).toISOString() };
      await saveMessage(owner, pnJid, row);
      askOlderMessages(owner, m);
    }
    // A number in its answer to «may I have the management's number» is that number
    if (lead && info && !auto && lead.greeted_at && (lead.step ?? 0) >= 1 && lead.status !== "not_interested") {
      await captureManagerPhone(lead, info);
    }

    switch (incomingAction(lead, text, secondsAfterOurs, SCRIPT.length)) {
      case "ignore":
        return;
      case "auto":
        slog(`🤖 ${who(lead)}: رد آلي («${snippet(text)}») — مستني رد حقيقي`);
        return;
      case "after-script":
        if (lead.status !== "follow_up") {
          await db.from("leads").update({ status: "follow_up", ...firstReply }).eq("id", lead.id);
          slog(`⭐ ${who(lead)} ردّت على آخر رسالة («${snippet(text)}») — كمّل معاها إنت (اتعلّمت «متابعة»)`);
        }
        return;
      case "refusal":
        await db
          .from("leads")
          .update({ status: "not_interested", reply_pending_at: null, ...firstReply })
          .eq("id", lead.id);
        slog(`🚫 ${who(lead)} مش مهتمة («${snippet(text)}») — وقفت معاها`);
        return;
      case "reply":
        if (lead.reply_pending_at) return; // the next message is already on its way
        await db
          .from("leads")
          .update({ reply_pending_at: new Date().toISOString(), ...firstReply })
          .eq("id", lead.id)
          .is("reply_pending_at", null);
        slog(`↩️ ${who(lead)} ردّت («${snippet(text)}») — الرسالة ${(lead.step ?? 0) + 1} هتتبعت بعد ${REPLY_DELAY} دقايق`);
    }
  }

  /** Sends the next script message to a clinic whose reply is waiting. */
  async function sendNextStep(lead) {
    const step = (lead.step ?? 0) + 1;
    const waName = waNames.get(lead.id);
    const text = scriptMessage(SCRIPT, step, lead, waName);
    const now = new Date().toISOString();
    if (!text) {
      await db.from("leads").update({ reply_pending_at: null }).eq("id", lead.id);
      return;
    }
    await typeAndSend(phoneToJid(lead.phone), text, lead);
    const last = step >= SCRIPT.length;
    const { error } = await db
      .from("leads")
      .update({ step, last_out_at: now, reply_pending_at: null, status: last ? "replied" : "contacted" })
      .eq("id", lead.id);
    if (error) throw error;
    if (last) {
      await db.from("assignments").update({ sent: true, sent_at: now }).eq("lead_id", lead.id);
    }
    if (waName && step === 1) slog(`ℹ️ الاسم على واتساب «${waName}» — في البيانات «${who(lead)}»`);
    slog(`✓ الرسالة ${step} اتبعتت لـ ${who(lead)}${last ? " — دي آخر رسالة، ولو ردّت هتتعلّم «متابعة»" : ""}`);
  }

  /** Every 20 seconds: answers the replies that waited REPLY_DELAY minutes. */
  async function replyLoop() {
    for (;;) {
      try {
        if (connected) for (const lead of await dueReplies()) await sendNextStep(lead);
      } catch (e) {
        slog("خطأ وأنا برد:", e.message);
        reportError(`مقدرتش أرد على عيادة: ${e.message}`);
      }
      await sleep(20_000);
    }
  }

  /**
   * Greets today's clinics of this number one at a time, following SCHEDULE, GAP_MIN–GAP_MAX
   * minutes apart. When the window's greetings are done (or none are waiting), the evening
   * follow-ups use the same spacing.
   */
  async function greetLoop() {
    let gap = randomBetween(GAP_MIN, GAP_MAX);
    let lastNote = "";
    let lastFollowUp = null;
    let lastSent = null; // greeting or follow-up: the next one waits the gap after it
    let failures = 0; // errors in a row
    const failedSends = new Map(); // lead id → failed greetings today
    let failedDay = toISODate(new Date());
    const note = (text) => {
      if (text !== lastNote) slog((lastNote = text));
      // after a reconnect the page shows «متصل» until the loop says what it waits for again
      if (text !== status.note) report({ note: text });
    };
    for (;;) {
      let sending = null; // the clinic being greeted, if the error comes from sending to it
      try {
        if (!connected || !sock?.user?.id) {
          await sleep(30_000);
          continue;
        }
        // Read again every time: switching the number off/on or changing its limit on the site
        // works without restarting the bot
        sender = await findSender(jidNormalizedUser(sock.user.id));
        report({ sender_ok: !!sender?.active });
        if (!sender || !sender.active) {
          note(
            sender
              ? "⏸️ رقم الإرسال ده متوقف في «أرقام الإرسال» على الموقع — مفيش تحيات لحد ما تشغّله"
              : "⚠️ الرقم ده مش متسجل في «أرقام الإرسال» على الموقع — البوت بيرد على العيادات بس ومش بيبعت تحيات",
          );
          await sleep(60_000);
          continue;
        }
        const now = new Date();
        if (toISODate(now) !== failedDay) {
          failedSends.clear();
          failedDay = toISODate(now);
        }
        const assignments = await todaysAssignments(sender.id);
        const greetedToday = assignments.filter((a) => a.leads?.greeted_at && toISODate(new Date(a.leads.greeted_at)) === toISODate(now)).length;
        if (greetedToday !== status.greeted_today) report({ greeted_today: greetedToday });
        // A clinic whose greeting failed twice today is left for tomorrow, so it can't hold up the rest
        const usable = assignments.filter((a) => (failedSends.get(a.leads?.id) ?? 0) < 2);
        const plan = planNextGreeting(now, SCHEDULE, usable, gap, lastFollowUp);
        const followUpTime =
          (plan.reason === "window-full" || plan.reason === "none-left") &&
          withinHours(now, FOLLOW_UP_HOURS.from, FOLLOW_UP_HOURS.to) &&
          (!lastSent || now - lastSent >= gap * 60_000);
        const followUp = followUpTime ? await dueFollowUp() : null;
        if (followUp) {
          await typeAndSend(phoneToJid(followUp.phone), cleanText(FOLLOW_UP), followUp);
          await db
            .from("leads")
            .update({ followed_up_at: now.toISOString(), last_out_at: now.toISOString() })
            .eq("id", followUp.id);
          slog(`🔔 رسالة المتابعة اتبعتت لـ ${who(followUp)} (ما ردّتش على التحية من 24 ساعة)`);
          lastFollowUp = lastSent = now;
          gap = randomBetween(GAP_MIN, GAP_MAX);
          lastNote = "";
          continue;
        }
        if (!plan.send) {
          note(`⏳ ${WAIT_REASON[plan.reason]} — التحية الجاية بعد ${clock(plan.waitUntil)}`);
          // Re-check at least every 10 minutes (new clinics, reconnects, settings)
          await sleep(Math.min(Math.max(plan.waitUntil - Date.now(), 1000), 10 * 60_000));
          continue;
        }
        const lead = plan.send.leads;
        const [check] = (await sock.onWhatsApp(whatsappNumber(lead.phone))) ?? [];
        if (!check?.exists) {
          await db.from("leads").update({ no_whatsapp: true }).eq("id", lead.id);
          slog(`✗ ${lead.name || lead.phone} مالوش واتساب — اتعلّم «بدون واتساب»`);
          continue;
        }
        sending = lead;
        await typeAndSend(check.jid || phoneToJid(lead.phone), GREETING, lead);
        sending = null;
        failures = 0;
        const sentAt = new Date().toISOString();
        await db.from("leads").update({ greeted_at: sentAt, last_out_at: sentAt }).eq("id", lead.id);
        slog(`✓ التحية اتبعتت لـ ${lead.name || lead.phone}`);
        report({ greeted_today: greetedToday + 1, note: `✓ آخر تحية اتبعتت لـ ${lead.name || lead.phone}` });
        lastSent = new Date();
        gap = randomBetween(GAP_MIN, GAP_MAX);
        lastNote = "";
      } catch (e) {
        failures++;
        slog(sending ? `✗ التحية ما اتبعتتش لـ ${who(sending)}:` : "خطأ:", e.message);
        reportError(sending ? `التحية ما اتبعتتش لـ ${who(sending)}: ${e.message}` : e);
        if (sending) failedSends.set(sending.id, (failedSends.get(sending.id) ?? 0) + 1);
        // Three errors in a row (WhatsApp refusing new chats, the network…): wait half an hour
        // instead of trying again every minute
        if (failures >= 3) {
          note(`⚠️ ${failures} أخطاء ورا بعض — البوت هيستنى نص ساعة ويحاول تاني (آخر خطأ: ${e.message})`);
          await sleep(30 * 60_000);
        } else await sleep(60_000);
      }
    }
  }

  const self = {
    name: session,
    get connected() {
      return connected;
    },
    get pendingQr() {
      return pendingQr;
    },
    get phone() {
      return connected && sock?.user?.id ? jidNormalizedUser(sock.user.id).split("@")[0] : null;
    },
    /** its number in «أرقام الإرسال», while connected */
    get senderId() {
      return connected ? (sender?.id ?? null) : null;
    },
    sendFromSite,
    async start() {
      slog("بيبدأ الجلسة…");
      report();
      // The heartbeat: the site says «البوت واقف» when this stops
      setInterval(() => report(), 60_000);
      // The watchdog (not while a QR code waits to be scanned)
      setInterval(watchdog, 60_000);
      scheduleReconnect(0);
      greetLoop();
      replyLoop();
    },
    async stop(signal) {
      await report({ state: "stopped", qr_image: null, note: `البوت اتقفل (${signal})` });
      await auth?.flush().catch(() => {});
      sock?.end(undefined);
    },
  };
  // Tests only (a fake database and WhatsApp drive the session's handlers): never set in use
  if (process.env.MERSAL_HARNESS) {
    self.__t = {
      onIncoming,
      onManual,
      saveHistory,
      typeAndSend,
      greetLoop,
      dueReplies,
      watchdog,
      state: () => ({ connected, attempts, downSince, gen, lastAttemptAt }),
      status,
      botSent,
      statusWrite: () => statusWrite,
      historyQueue: () => historyQueue,
      set: (v) => {
        if ("sock" in v) sock = v.sock;
        if ("connected" in v) connected = v.connected;
        if ("sender" in v) sender = v.sender;
      },
    };
  }
  return self;
}

/* ---------- which sessions run ---------- */

/**
 * «default» always; then one more for each further active sending number (a number added on the
 * site gets its own session and its QR code on «ربط واتساب»), and every session already linked.
 */
async function wantedSessions() {
  const names = new Set(["default"]);
  const { data: senders, error } = await db.from("senders").select("id").eq("active", true);
  if (error) throw error;
  for (let i = 2; i <= (senders?.length ?? 0); i++) names.add(String(i));
  if (SESSION_STORE === "supabase") {
    const { data: linked } = await db.from("wa_auth").select("session").eq("key", "creds");
    for (const r of linked ?? []) names.add(r.session);
  } else if (fs.existsSync(path.join(here, "auth"))) {
    for (const d of fs.readdirSync(path.join(here, "auth"))) {
      if (fs.existsSync(path.join(here, "auth", d, "creds.json"))) names.add(d);
    }
  }
  return [...names];
}

async function ensureSessions() {
  try {
    const names = ONLY_SESSION ? [ONLY_SESSION] : await wantedSessions();
    for (const name of names) {
      if (sessions.has(name)) continue;
      const s = createSession(name);
      sessions.set(name, s);
      s.start().catch((e) => log(`تعذّر تشغيل الجلسة «${name}»:`, e.message));
      // one at a time, so two QR codes don't show up in the same second
      await sleep(3000);
    }
  } catch (e) {
    log("تعذّر أشوف أرقام الإرسال:", e.message);
  }
}

/* ---------- messages written on the site («اكتب رسالة», table outbox) ---------- */

/** The sending number that talks to this chat: the last one that did, else the clinic's own. */
async function chatOwner(row) {
  const { data: last } = await db
    .from("messages")
    .select("sender_id")
    .eq("chat_phone", row.chat_phone)
    .not("sender_id", "is", null)
    .order("sent_at", { ascending: false })
    .limit(1);
  if (last?.[0]?.sender_id) return last[0].sender_id;
  const { data: given } = await db
    .from("assignments")
    .select("sender_id")
    .eq("lead_id", row.lead_id)
    .order("assign_date", { ascending: false })
    .limit(1);
  return given?.[0]?.sender_id ?? null;
}

/** Hands each waiting message to the number that talks to its chat; gives up on old ones. */
async function sendOutbox() {
  const online = [...sessions.values()].filter((s) => s.connected);
  if (!online.length) return;
  const { data: rows, error } = await db
    .from("outbox")
    .select("id, lead_id, chat_phone, body, created_at")
    .eq("status", "pending")
    .order("created_at")
    .limit(10);
  if (error) throw error;
  for (const row of rows) {
    const owner = await chatOwner(row);
    const plan = outboxPlan(row, { now: Date.now(), owner, online });
    if (plan.action === "send") await plan.by.sendFromSite(row);
    else if (plan.action === "expire") {
      const ownerOnline = online.some((s) => s.senderId === owner);
      await db
        .from("outbox")
        .update({ status: "failed", error: outboxExpiredReason(owner, ownerOnline) })
        .eq("id", row.id)
        .eq("status", "pending");
    }
  }
}

/** Every 4 seconds: what you write on the site goes out right away (one loop for all numbers). */
async function outboxLoop() {
  let warned = "";
  for (;;) {
    let wait = 4000;
    try {
      await sendOutbox();
      warned = "";
    } catch (e) {
      const missing = e?.code === "PGRST205" || e?.code === "42P01";
      const text = missing
        ? "⚠️ الرسايل اللي بتتكتب في الموقع مش هتتبعت لحد ما تشغّل كود drizzle/migrations/0014_outbox.sql في Supabase (SQL Editor)"
        : `خطأ وأنا ببعت رسالة من الموقع: ${e?.message ?? e}`;
      if (text !== warned) log((warned = text));
      wait = missing ? 5 * 60_000 : 30_000;
    }
    await sleep(wait);
  }
}

/* ---------- web page (for hosts like Render that expect one) ---------- */

/** /qr is for the site owner only: the browser asks for a password (the site's password). */
function allowed(req) {
  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  if (scheme !== "Basic" || !encoded) return false;
  const pass = Buffer.from(encoded, "base64").toString().split(":").slice(1).join(":");
  return pass === BOT_PASSWORD;
}

if (process.env.PORT) {
  http
    .createServer(async (req, res) => {
      const url = new URL(req.url, "http://x");
      const all = [...sessions.values()];
      if (url.pathname === "/qr") {
        if (!allowed(req)) {
          res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Mersal bot", charset="UTF-8"' });
          return res.end("password needed");
        }
        const parts = [];
        for (const s of all) {
          parts.push(
            s.connected
              ? `<h2>✓ ${s.name}: واتساب متصل (${s.phone})</h2>`
              : s.pendingQr
                ? `<h2>${s.name}: امسح الكود من واتساب: الإعدادات ← الأجهزة المرتبطة ← ربط جهاز</h2>
                   <img src="${await QRCode.toDataURL(s.pendingQr, { width: 360 })}" alt="QR">`
                : `<h2>${s.name}: بيجهّز الكود…</h2>`,
          );
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        return res.end(
          `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">` +
            `<meta http-equiv="refresh" content="15"><title>Mersal bot</title>` +
            `<body dir="rtl" style="font-family:sans-serif;text-align:center;padding:24px">${parts.join("") || "<h2>بيبدأ…</h2>"}</body>`,
        );
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          sessions: all.map((s) => ({ name: s.name, whatsapp: s.connected ? "connected" : s.pendingQr ? "needs-qr" : "connecting" })),
        }),
      );
    })
    // Some hosts (alwaysdata) also say which address to listen on
    .listen(
      ...[Number(process.env.PORT), process.env.IP].filter((v) => v !== undefined && v !== ""),
      () => log(`صفحة الحالة شغالة على البورت ${process.env.PORT}`),
    );

  if (PUBLIC_URL) {
    setInterval(() => fetch(`${PUBLIC_URL}/health`).catch(() => {}), 10 * 60_000);
  }
}

async function stop(signal) {
  log(`البوت وقف (${signal}).`);
  await Promise.all([...sessions.values()].map((s) => s.stop(signal).catch(() => {})));
  process.exit(0);
}
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

log(
  `مِرسال بوت — ${ONLY_SESSION ? `الجلسة «${ONLY_SESSION}» بس` : "جلسة لكل رقم إرسال مفعّل"} · التحيات: ${SCHEDULE.map((w) => `${w.count} من ${w.from} لـ ${w.to}`).join("، ")} · ` +
    `بينهم ${GAP_MIN}–${GAP_MAX} دقيقة · كل رسالة بعد الرد بـ ${REPLY_DELAY} دقايق · المتابعة من ${FOLLOW_UP_HOURS.from} لـ ${FOLLOW_UP_HOURS.to}`,
);
await ensureSessions();
// A number added (or switched on) on the site gets its session within a minute
if (!ONLY_SESSION) setInterval(() => void ensureSessions(), 60_000);
void outboxLoop();
