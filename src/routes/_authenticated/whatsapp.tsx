import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Power, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { addSender, fetchSenders, updateSender, whatsappNumber } from "@/lib/leads";
import { botHealth, BotStatusMissingError, fetchBotStatus, type BotStatus } from "@/lib/bot-status";
import { fullTime, timeAgo } from "@/lib/replies";

export const Route = createFileRoute("/_authenticated/whatsapp")({
  head: () => ({
    meta: [
      { title: "ربط واتساب — مِرسال" },
      { name: "description", content: "كود QR لربط رقم الإرسال بالبوت، وحالة البوت دلوقتي." },
      { property: "og:title", content: "ربط واتساب — مِرسال" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: WhatsAppPage,
});

const card = "glass rise mt-4 rounded-2xl p-5 sm:p-6";

function WhatsAppPage() {
  const status = useQuery({
    queryKey: ["bot-status"],
    queryFn: fetchBotStatus,
    // The QR code changes every ~20 seconds: keep it fresh while the page is open
    refetchInterval: 4000,
    retry: (count, error) => !(error instanceof BotStatusMissingError) && count < 2,
  });
  const s = status.data ?? null;
  const health = botHealth(s);

  return (
    <AppShell>
      <div className="rise mt-6">
        <h1 className="text-xl font-semibold">ربط واتساب</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          حالة البوت دلوقتي، وكود QR لما رقم الإرسال يحتاج يتربط تاني. الصفحة بتتحدّث لوحدها.
        </p>
      </div>

      {status.error instanceof BotStatusMissingError ? (
        <div className={`${card} text-sm leading-relaxed`}>
          <p className="font-semibold text-accent">الصفحة دي محتاجة خطوة واحدة في Supabase.</p>
          <p className="mt-2 text-muted-foreground">
            افتح Supabase ← SQL Editor، والصق محتوى الملف{" "}
            <span dir="ltr" className="num font-medium text-foreground">
              drizzle/migrations/0012_bot_status.sql
            </span>{" "}
            ودوس Run. بعدها ارفع ملفات البوت الجديدة على bot-hosting.net واعمل Restart.
          </p>
        </div>
      ) : status.isLoading ? (
        <div className={`${card} text-center text-sm text-muted-foreground`}>
          بنحمّل حالة البوت…
        </div>
      ) : status.error ? (
        <div className={`${card} text-center text-sm text-accent`}>
          تعذّر تحميل حالة البوت. جرّب تاني بعد شوية.
        </div>
      ) : health === "qr" && s ? (
        <QrCard status={s} />
      ) : health === "connected" && s ? (
        <ConnectedCard status={s} />
      ) : health === "connecting" && s ? (
        <div className={card}>
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <Loader2 className="size-5 animate-spin text-primary" aria-hidden /> البوت بيتصل
            بواتساب…
          </div>
          {s.note ? <p className="mt-2 text-sm text-muted-foreground">{s.note}</p> : null}
          <p className="mt-2 text-xs text-muted-foreground">
            لو محتاج يتربط، الكود هيظهر هنا خلال ثواني.
          </p>
        </div>
      ) : (
        <OfflineCard status={s} />
      )}

      {s?.last_error &&
      s.last_error_at &&
      Date.now() - new Date(s.last_error_at).getTime() < 2 * 86400_000 ? (
        <div className="glass rise mt-3 rounded-2xl p-4 text-sm">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-medium">آخر خطأ</span>
            <span title={fullTime(s.last_error_at)}>{timeAgo(s.last_error_at)}</span>
          </div>
          <p className="mt-1 break-words" dir="auto">
            {s.last_error}
          </p>
        </div>
      ) : null}
    </AppShell>
  );
}

function QrCard({ status: s }: { status: BotStatus }) {
  return (
    <div
      className={`${card} flex flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:text-right`}
    >
      <div className="shrink-0 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-border">
        {/* The bot draws the code (data:image/png); it changes every ~20 seconds */}
        <img
          data-testid="qr"
          src={s.qr_image ?? ""}
          alt="كود QR لربط واتساب"
          className="size-64 sm:size-72"
        />
      </div>
      <div className="min-w-0 text-sm leading-relaxed">
        <p className="text-[15px] font-semibold">امسح الكود من موبايل رقم الإرسال</p>
        <ol className="mt-2 list-inside list-decimal space-y-1 text-muted-foreground">
          <li>افتح واتساب على الموبايل اللي عليه رقم الإرسال.</li>
          <li>
            الإعدادات ← <span className="font-medium text-foreground">الأجهزة المرتبطة</span> ← ربط
            جهاز.
          </li>
          <li>وجّه الكاميرا على الكود.</li>
        </ol>
        <p className="mt-3 text-xs text-muted-foreground">
          الكود بيتغير كل 20 ثانية تقريبًا، والصفحة بتجيب الجديد لوحدها. أول ما يتربط هتظهر هنا
          «واتساب متصل».
        </p>
      </div>
    </div>
  );
}

function ConnectedCard({ status: s }: { status: BotStatus }) {
  const qc = useQueryClient();
  const senders = useQuery({ queryKey: ["senders"], queryFn: fetchSenders });
  const phone = s.phone ?? "";
  const mine = (senders.data ?? []).find((x) => whatsappNumber(x.phone) === phone);

  const fix = useMutation({
    mutationFn: async () => {
      if (mine) await updateSender(mine.id, { active: true });
      else await addSender({ phone: `+${phone}`, label: "رقم البوت", daily_limit: 20 });
    },
    onSuccess: () => {
      qc.invalidateQueries();
      toast.success(mine ? "الرقم اشتغل — التحيات هترجع خلال دقيقة" : "الرقم اتضاف لأرقام الإرسال");
    },
    onError: () => toast.error("تعذّر الحفظ"),
  });

  return (
    <div className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <CheckCircle2 className="size-6 text-primary" aria-hidden />
        <span className="text-[15px] font-semibold">واتساب متصل</span>
        {phone ? (
          <span className="num text-sm text-muted-foreground" dir="ltr">
            +{phone}
          </span>
        ) : null}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-xl bg-muted/50 p-3 ring-1 ring-border">
          <dt className="text-xs text-muted-foreground">تحيات النهارده</dt>
          <dd className="num mt-1 text-xl font-bold">{s.greeted_today}</dd>
        </div>
        <div className="rounded-xl bg-muted/50 p-3 ring-1 ring-border">
          <dt className="text-xs text-muted-foreground">آخر إشارة من البوت</dt>
          <dd className="mt-1 font-medium" title={fullTime(s.seen_at)}>
            {timeAgo(s.seen_at)}
          </dd>
        </div>
        {s.started_at ? (
          <div className="rounded-xl bg-muted/50 p-3 ring-1 ring-border">
            <dt className="text-xs text-muted-foreground">شغال من</dt>
            <dd className="mt-1 font-medium" title={fullTime(s.started_at)}>
              {timeAgo(s.started_at)}
            </dd>
          </div>
        ) : null}
      </dl>
      {s.note ? (
        <p
          className="mt-4 rounded-xl bg-muted/50 p-3 text-sm ring-1 ring-border"
          data-testid="bot-note"
        >
          {s.note}
        </p>
      ) : null}
      {s.sender_ok === false ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-warning p-3 text-sm text-warning-foreground">
          <span className="flex items-center gap-2">
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            {mine
              ? "الرقم ده متوقف في «أرقام الإرسال»، فالبوت مش بيبعت تحيات."
              : "الرقم ده مش متسجل في «أرقام الإرسال»، فالبوت مش بيبعت تحيات."}
          </span>
          <button
            type="button"
            onClick={() => fix.mutate()}
            disabled={fix.isPending || senders.isLoading || !phone}
            className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            <Power className="size-3.5" aria-hidden /> {mine ? "شغّل الرقم" : "ضيف الرقم"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function OfflineCard({ status: s }: { status: BotStatus | null }) {
  return (
    <div className={card}>
      <div className="flex items-center gap-2 text-[15px] font-semibold text-destructive">
        <TriangleAlert className="size-5" aria-hidden />
        {s ? "البوت واقف" : "البوت لسه ماكلّمش الموقع"}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {s ? (
          <>
            آخر إشارة منه: <span title={fullTime(s.seen_at)}>{timeAgo(s.seen_at)}</span>. غالبًا
            السيرفر على <bdi dir="ltr">bot-hosting.net</bdi> وقف لأنه محتاج تجديد (كل 4 أيام).
          </>
        ) : (
          <>
            ارفع ملفات البوت الجديدة على <bdi dir="ltr">bot-hosting.net</bdi> وشغّله، وحالته هتظهر
            هنا.
          </>
        )}
      </p>
      <ol className="mt-3 list-inside list-decimal space-y-1 text-sm">
        <li>
          افتح{" "}
          <a
            href="https://bot-hosting.net"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary hover:underline"
          >
            bot-hosting.net
          </a>{" "}
          وادخل على السيرفر.
        </li>
        <li>
          دوس <span className="font-medium">Renew</span> لو طالب تجديد، وبعدين{" "}
          <span className="font-medium">Restart</span>.
        </li>
        <li>ارجع للصفحة دي: لو واتساب محتاج يتربط، الكود هيظهر هنا.</li>
      </ol>
      <p className="mt-3 text-xs text-muted-foreground">
        لو السيرفر اتمسح، اعمل سيرفر جديد وارفع ملفات البوت تاني مع ملف <bdi dir="ltr">.env</bdi>.
      </p>
    </div>
  );
}
