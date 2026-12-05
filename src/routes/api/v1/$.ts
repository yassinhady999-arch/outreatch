import { createFileRoute } from "@tanstack/react-router";

/**
 * The platform's read-only API for other tools: GET /api/v1/<resource>, with an API key made on
 * the site's «الـ API» page in the header `Authorization: Bearer mrs_…` (or `X-API-Key`). The key is
 * checked, and the data read, by the database function api_get (drizzle/migrations/0013_api.sql),
 * so this route needs no secret of its own: it forwards the request with the public site key.
 */

const RESOURCES = [
  "summary",
  "leads",
  "messages",
  "managers",
  "senders",
  "assignments",
  "categories",
  "bot",
];
const PARAMS = ["limit", "offset", "since", "lead_id", "phone", "status"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, X-API-Key, Content-Type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS,
    },
  });

const SUPABASE_URL = import.meta.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"];
const SUPABASE_KEY =
  import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_PUBLISHABLE_KEY"];

type Result = { ok: true; body: Record<string, unknown> } | { ok: false; response: Response };

async function apiGet(
  key: string,
  resource: string,
  params: Record<string, string>,
): Promise<Result> {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return { ok: false, response: json({ error: "server_misconfigured" }, 500) };
  }
  const headers: Record<string, string> = {
    apikey: SUPABASE_KEY,
    "Content-Type": "application/json",
  };
  if (!SUPABASE_KEY.startsWith("sb_")) headers["Authorization"] = `Bearer ${SUPABASE_KEY}`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/api_get`, {
    method: "POST",
    headers,
    body: JSON.stringify({ p_key: key, p_resource: resource, p_params: params }),
  });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok && body) return { ok: true, body };
  const code = String(body?.["code"] ?? "");
  const message = String(body?.["message"] ?? "");
  if (code === "28000") {
    return {
      ok: false,
      response: json({ error: "invalid_key", message: "مفتاح الـ API غلط أو اتمسح." }, 401),
    };
  }
  if (code === "22023")
    return { ok: false, response: json({ error: "unknown_resource", message }, 404) };
  if (code === "22P02" || code === "22007" || code === "22008") {
    return {
      ok: false,
      response: json(
        {
          error: "bad_parameter",
          message: "قيمة غلط في الطلب (since لازم تاريخ زي 2026-12-01، وlimit رقم).",
        },
        400,
      ),
    };
  }
  if (code === "PGRST202" || code === "42883") {
    return {
      ok: false,
      response: json(
        { error: "api_not_set_up", message: "شغّل drizzle/migrations/0013_api.sql في Supabase." },
        503,
      ),
    };
  }
  return { ok: false, response: json({ error: "server_error", message }, 502) };
}

function index(origin: string) {
  return {
    name: "Mersal API",
    version: 1,
    auth: "Authorization: Bearer <your key>  (make a key on the site: «الـ API»)",
    read_only: true,
    resources: [
      ...RESOURCES.map((r) => `${origin}/api/v1/${r}`),
      `${origin}/api/v1/conversations/<lead_id>`,
    ],
    parameters: {
      limit: "1–1000 (default 500)",
      offset: "skip this many rows (paging)",
      since: "only newer rows, a date/time like 2026-12-01",
      lead_id: "one client (leads, messages, assignments)",
      phone: "one number like +966501234567 (leads, messages: a chat's number, managers)",
      status:
        "leads only: new, assigned, contacted, replied, interested, not_interested, follow_up, closed",
    },
  };
}

export const Route = createFileRoute("/api/v1/$")({
  server: {
    handlers: {
      OPTIONS: () => new Response(null, { status: 204, headers: CORS }),
      GET: async ({ request, params }) => {
        const url = new URL(request.url);
        const parts = (params._splat ?? "").split("/").filter(Boolean);
        if (!parts.length) return json(index(url.origin));

        const key =
          /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ??
          request.headers.get("x-api-key") ??
          "";
        if (!key) {
          return json(
            { error: "missing_key", message: "ابعت مفتاح الـ API في Authorization: Bearer <key>." },
            401,
          );
        }
        const query: Record<string, string> = {};
        for (const p of PARAMS) {
          const v = url.searchParams.get(p);
          if (v) query[p] = v;
        }

        // One clinic with its whole conversation (its own chat and its management number's)
        if (parts[0] === "conversations") {
          const leadId = parts[1] ?? "";
          if (!/^[0-9a-f-]{36}$/i.test(leadId)) {
            return json(
              { error: "bad_parameter", message: "اكتب رقم العميل (lead_id) بعد conversations/." },
              400,
            );
          }
          const lead = await apiGet(key, "leads", { lead_id: leadId });
          if (!lead.ok) return lead.response;
          const clinic = (lead.body["data"] as Record<string, unknown>[] | undefined)?.[0];
          if (!clinic) return json({ error: "not_found", message: "مفيش عميل بالرقم ده." }, 404);
          const own = await apiGet(key, "messages", { lead_id: leadId, limit: "1000" });
          if (!own.ok) return own.response;
          const manager =
            typeof clinic["manager_phone"] === "string" ? (clinic["manager_phone"] as string) : "";
          let managerChat: unknown[] = [];
          if (manager) {
            const m = await apiGet(key, "messages", { phone: manager, limit: "1000" });
            if (!m.ok) return m.response;
            managerChat = (m.body["data"] as unknown[]) ?? [];
          }
          const ownChat = ((own.body["data"] as Record<string, unknown>[]) ?? []).filter(
            (x) => x["chat_phone"] !== manager,
          );
          return json({
            resource: "conversation",
            data: { client: clinic, clinic_chat: ownChat, management_chat: managerChat },
          });
        }

        if (parts.length > 1 || !RESOURCES.includes(parts[0]!)) {
          return json(
            { error: "not_found", message: "المسار ده مش موجود.", resources: RESOURCES },
            404,
          );
        }
        const r = await apiGet(key, parts[0]!, query);
        return r.ok ? json(r.body) : r.response;
      },
    },
  },
});
