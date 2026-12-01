-- The bot's live status, for the site's «ربط واتساب» page and the header badge: whether it is
-- running (a heartbeat every minute), whether WhatsApp is linked, the QR code to scan when it
-- isn't, what it is doing now, and its last error. One row per bot session (normally "default").

CREATE TABLE IF NOT EXISTS public.bot_status (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  session text NOT NULL DEFAULT 'default',
  -- starting · qr (waiting for the code to be scanned) · connecting · connected · stopped
  state text NOT NULL DEFAULT 'starting',
  -- the QR code to scan, as a picture (data:image/png;base64,…); only while state = 'qr'
  qr_image text,
  -- the linked WhatsApp number (digits)
  phone text,
  -- the linked number is in «أرقام الإرسال» and switched on (otherwise: replies only, no greetings)
  sender_ok boolean,
  -- what it is doing or waiting for, in Arabic («⏳ برّه مواعيد الإرسال…»)
  note text,
  last_error text,
  last_error_at timestamptz,
  greeted_today integer NOT NULL DEFAULT 0,
  started_at timestamptz,
  -- the heartbeat: older than a few minutes = the bot isn't running
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, session)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.bot_status TO authenticated;
GRANT ALL ON public.bot_status TO service_role;
ALTER TABLE public.bot_status ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own bot_status select" ON public.bot_status;
DROP POLICY IF EXISTS "own bot_status insert" ON public.bot_status;
DROP POLICY IF EXISTS "own bot_status update" ON public.bot_status;
DROP POLICY IF EXISTS "own bot_status delete" ON public.bot_status;
CREATE POLICY "own bot_status select" ON public.bot_status FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own bot_status insert" ON public.bot_status FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own bot_status update" ON public.bot_status FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own bot_status delete" ON public.bot_status FOR DELETE TO authenticated USING (auth.uid() = user_id);
