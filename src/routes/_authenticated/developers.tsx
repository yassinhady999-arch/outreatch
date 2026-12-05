import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Copy, KeyRound, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { copyText } from "@/lib/clipboard";
import {
  API_RESOURCES,
  ApiMissingError,
  createApiKey,
  deleteApiKey,
  fetchApiKeys,
} from "@/lib/api-keys";
import { fullTime, timeAgo } from "@/lib/replies";

export const Route = createFileRoute("/_authenticated/developers")({
  head: () => ({
    meta: [
      { title: "الـ API — مِرسال" },
      { name: "description", content: "مفاتيح الـ API عشان أي أداة تانية تقرا بيانات المنصة." },
      { property: "og:title", content: "الـ API — مِرسال" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: DevelopersPage,
});

const card = "glass rise rounded-2xl p-5 sm:p-6";

function CopyButton({ text, dark = false }: { text: string; dark?: boolean }) {
  return (
    <button
      type="button"
      onClick={async () => toast[(await copyText(text)) ? "success" : "error"]("اتنسخ")}
      className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ring-1 ${
        dark
          ? "bg-white/10 text-white ring-white/20 hover:bg-white/20"
          : "bg-muted ring-border hover:bg-muted/70"
      }`}
    >
      <Copy className="size-3.5" aria-hidden /> نسخ
    </button>
  );
}

function Code({ children }: { children: string }) {
  return (
    <div className="relative">
      <pre
        dir="ltr"
        className="overflow-x-auto rounded-xl bg-[#14201d] p-3 pl-16 text-left text-[12px] leading-relaxed text-[#d8efe7]"
      >
        <code>{children}</code>
      </pre>
      <div className="absolute top-2 left-2">
        <CopyButton text={children} dark />
      </div>
    </div>
  );
}

function DevelopersPage() {
  const qc = useQueryClient();
  const keys = useQuery({
    queryKey: ["api-keys"],
    queryFn: fetchApiKeys,
    retry: (count, error) => !(error instanceof ApiMissingError) && count < 2,
  });
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://mersal-887.pages.dev";
  const base = `${origin}/api/v1`;

  const create = useMutation({
    mutationFn: () => createApiKey(name || "مفتاح"),
    onSuccess: (key) => {
      setFresh(key);
      setName("");
      qc.invalidateQueries({ queryKey: ["api-keys"] });
    },
    onError: () => toast.error("تعذّر عمل المفتاح"),
  });
  const remove = useMutation({
    mutationFn: deleteApiKey,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["api-keys"] });
      toast.success("المفتاح اتمسح، وأي أداة بتستخدمه مش هتقدر توصل تاني");
    },
    onError: () => toast.error("تعذّر المسح"),
  });

  const sample = fresh ?? "mrs_…";

  return (
    <AppShell>
      <div className="rise mt-6">
        <h1 className="text-xl font-semibold">الـ API</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          بيخلّي أي أداة تانية (n8n، Make، Zapier، Google Sheets، أو برنامج خاص) تقرا كل بيانات
          المنصة: العملاء، والمحادثات، وأرقام الإدارة، وأرقام الإرسال، والتوزيع، وحالة البوت.{" "}
          <b className="text-foreground">قراية بس</b>: مش بيقدر يعدّل حاجة ولا يبعت رسايل.
        </p>
      </div>

      {keys.error instanceof ApiMissingError ? (
        <div className={`${card} mt-4 text-sm leading-relaxed`}>
          <p className="font-semibold text-accent">الصفحة دي محتاجة خطوة واحدة في Supabase.</p>
          <p className="mt-2 text-muted-foreground">
            افتح Supabase ← SQL Editor، والصق محتوى الملف{" "}
            <span dir="ltr" className="num font-medium text-foreground">
              drizzle/migrations/0013_api.sql
            </span>{" "}
            ودوس Run مرة واحدة.
          </p>
        </div>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <section className={card} aria-label="المفاتيح">
            <h2 className="flex items-center gap-2 font-semibold">
              <KeyRound className="size-5 text-primary" aria-hidden /> المفاتيح
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
              className="mt-3 flex gap-2"
            >
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="اسم الأداة (مثلاً n8n)"
                maxLength={60}
                className="min-w-0 flex-1 rounded-lg bg-input px-3 py-2 text-sm outline-none ring-1 ring-border focus:ring-ring"
              />
              <button
                type="submit"
                disabled={create.isPending}
                className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
              >
                اعمل مفتاح
              </button>
            </form>

            {fresh ? (
              <div
                className="mt-3 rounded-xl bg-warning p-3 text-sm text-warning-foreground"
                data-testid="new-key"
              >
                <p className="font-semibold">انسخ المفتاح دلوقتي — مش هيظهر تاني.</p>
                <div className="mt-2 flex items-center gap-2">
                  <code
                    dir="ltr"
                    className="min-w-0 flex-1 truncate rounded-md bg-card px-2 py-1.5 text-xs text-foreground"
                  >
                    {fresh}
                  </code>
                  <CopyButton text={fresh} />
                </div>
                <p className="mt-2 text-xs">
                  اللي معاه المفتاح يقدر يقرا كل بياناتك، فماتبعتهوش لحد.
                </p>
              </div>
            ) : null}

            <ul className="mt-4 divide-y divide-border">
              {keys.isLoading ? (
                <li className="py-3 text-sm text-muted-foreground">بنحمّل…</li>
              ) : (keys.data ?? []).length === 0 ? (
                <li className="py-3 text-sm text-muted-foreground">لسه مفيش مفاتيح.</li>
              ) : (
                (keys.data ?? []).map((k) => (
                  <li key={k.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{k.name || "مفتاح"}</div>
                      <div className="text-xs text-muted-foreground">
                        <span dir="ltr" className="num">
                          {k.prefix}…
                        </span>{" "}
                        · اتعمل <span title={fullTime(k.created_at)}>{timeAgo(k.created_at)}</span>{" "}
                        ·{" "}
                        {k.last_used_at ? (
                          <>
                            آخر استخدام{" "}
                            <span title={fullTime(k.last_used_at)}>{timeAgo(k.last_used_at)}</span>
                          </>
                        ) : (
                          "لسه ماتستخدمش"
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `تمسح المفتاح «${k.name || "مفتاح"}»؟ الأداة اللي بتستخدمه هتقف.`,
                          )
                        )
                          remove.mutate(k.id);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-xs text-destructive ring-1 ring-border hover:bg-destructive/10"
                    >
                      <Trash2 className="size-3.5" aria-hidden /> مسح
                    </button>
                  </li>
                ))
              )}
            </ul>
          </section>

          <section className={card} aria-label="طريقة الاستخدام">
            <h2 className="font-semibold">طريقة الاستخدام</h2>
            <div className="mt-3 space-y-3 text-sm">
              <div>
                <div className="mb-1 text-xs text-muted-foreground">العنوان الأساسي</div>
                <div className="flex items-center gap-2">
                  <code
                    dir="ltr"
                    className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 text-xs"
                  >
                    {base}
                  </code>
                  <CopyButton text={base} />
                </div>
              </div>
              <p className="text-muted-foreground">
                كل طلب <b className="text-foreground">GET</b>، والمفتاح في الـ header ده:
              </p>
              <Code>{`Authorization: Bearer ${sample}`}</Code>
              <p className="text-muted-foreground">مثال: هات كل أرقام الإدارة</p>
              <Code>{`curl -H "Authorization: Bearer ${sample}" ${base}/managers`}</Code>
              <p className="text-muted-foreground">مثال: الرسايل الجديدة من أول ديسمبر</p>
              <Code>{`curl -H "Authorization: Bearer ${sample}" "${base}/messages?since=2026-12-01&limit=1000"`}</Code>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-right text-xs text-muted-foreground">
                    <th className="py-2 pl-3 font-medium">المسار</th>
                    <th className="py-2 pl-3 font-medium">بيرجّع</th>
                    <th className="py-2 font-medium">فلاتر</th>
                  </tr>
                </thead>
                <tbody>
                  {API_RESOURCES.map((r) => (
                    <tr key={r.path} className="border-b border-border/60 align-top">
                      <td className="py-2 pl-3">
                        <code dir="ltr" className="whitespace-nowrap text-xs">
                          /{r.path}
                        </code>
                      </td>
                      <td className="py-2 pl-3">{r.title}</td>
                      <td className="py-2 text-xs text-muted-foreground" dir="ltr">
                        {r.params}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="mt-4 list-disc space-y-1 pr-5 text-xs leading-relaxed text-muted-foreground">
              <li>
                <code dir="ltr">limit</code> لحد 1000 صف في الطلب (الافتراضي 500)، و
                <code dir="ltr">offset</code> للصفحات اللي بعدها.
              </li>
              <li>
                <code dir="ltr">since</code> تاريخ زي <code dir="ltr">2026-12-01</code>: الجديد بس
                من بعده.
              </li>
              <li>
                <code dir="ltr">phone</code> رقم كامل بكود الدولة زي{" "}
                <code dir="ltr">+966501234567</code>.
              </li>
              <li>
                الرد دايمًا JSON فيه <code dir="ltr">data</code> و<code dir="ltr">count</code>.
                مفتاح غلط ← 401.
              </li>
              <li>جلسة واتساب وكود الربط مش بيطلعوا من الـ API أبدًا.</li>
            </ul>
          </section>
        </div>
      )}
    </AppShell>
  );
}
