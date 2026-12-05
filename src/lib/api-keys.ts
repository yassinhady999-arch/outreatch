import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

/**
 * API keys for other tools (page «الـ API», GET /api/v1/…, drizzle/migrations/0013_api.sql). A key
 * is made in the browser and shown once; only its SHA-256 goes to the database.
 */
export type ApiKey = Database["public"]["Tables"]["api_keys"]["Row"];

/** The page needs the SQL of 0013_api.sql. */
export class ApiMissingError extends Error {}

const missing = (error: { code?: string; message?: string }) =>
  error.code === "42P01" || error.code === "PGRST205" || /api_keys/.test(error.message ?? "");

export async function fetchApiKeys(): Promise<ApiKey[]> {
  const { data, error } = await supabase
    .from("api_keys")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw missing(error) ? new ApiMissingError(error.message) : error;
  return data;
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A new key «mrs_…» (32 random bytes). Returns the key itself: it can't be seen again later. */
export async function createApiKey(name: string): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const body = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const key = `mrs_${body}`;
  const { error } = await supabase.from("api_keys").insert({
    name: name.trim().slice(0, 60),
    prefix: key.slice(0, 10),
    key_hash: await sha256Hex(key),
  });
  if (error) throw missing(error) ? new ApiMissingError(error.message) : error;
  return key;
}

export async function deleteApiKey(id: string) {
  const { error } = await supabase.from("api_keys").delete().eq("id", id);
  if (error) throw error;
}

/** What the API serves, for the page's table (the server route accepts the same names). */
export const API_RESOURCES: { path: string; title: string; params: string }[] = [
  {
    path: "summary",
    title: "ملخص بالأرقام: العملاء وحالاتهم، الردود، الرسايل، أرقام الإدارة",
    params: "—",
  },
  {
    path: "leads",
    title: "العملاء (العيادات) بكل بياناتهم",
    params: "status, since, lead_id, phone",
  },
  {
    path: "messages",
    title: "كل الرسايل المسجلة (البوت، إنت، العيادة/الإدارة)",
    params: "lead_id, phone, since",
  },
  {
    path: "managers",
    title: "أرقام الإدارة: المجمع، المدينة، رقم العيادة، وعدد الرسايل",
    params: "phone, since",
  },
  {
    path: "conversations/<lead_id>",
    title: "عيادة واحدة ومحادثتها كاملة (معاها ومع الإدارة)",
    params: "—",
  },
  { path: "senders", title: "أرقام الإرسال", params: "—" },
  { path: "assignments", title: "التوزيع اليومي للعيادات على الأرقام", params: "since, lead_id" },
  { path: "categories", title: "الفئات", params: "—" },
  { path: "bot", title: "حالة البوت لكل رقم (من غير كود الربط)", params: "—" },
];
