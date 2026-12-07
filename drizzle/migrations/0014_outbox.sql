-- Messages written on the site («اكتب رسالة» under a conversation), waiting for the bot to send
-- them on WhatsApp. The bot picks each one up within seconds and sends it from the sending number
-- that talks to that chat; once sent it is also kept in messages, as yours (author 'me'), and the
-- bot leaves that clinic to you, like a message you write from the phone.
--
-- One that waits more than a few minutes (the bot was off, or that chat's number wasn't
-- connected) is never sent late: it is marked failed, and the site offers to try again.

CREATE TABLE IF NOT EXISTS public.outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  -- the other side of the chat: the clinic's number, or its management's ("+digits")
  chat_phone text NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  -- pending (waiting for the bot) · sending · sent · failed
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  -- why it wasn't sent, in Arabic
  error text,
  -- the sending number it went out from, and WhatsApp's id of the message
  sender_id uuid REFERENCES public.senders(id) ON DELETE SET NULL,
  wa_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS outbox_pending_idx ON public.outbox (created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS outbox_chat_idx ON public.outbox (lead_id, chat_phone, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.outbox TO authenticated;
GRANT ALL ON public.outbox TO service_role;
ALTER TABLE public.outbox ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own outbox select" ON public.outbox;
DROP POLICY IF EXISTS "own outbox insert" ON public.outbox;
DROP POLICY IF EXISTS "own outbox update" ON public.outbox;
DROP POLICY IF EXISTS "own outbox delete" ON public.outbox;
CREATE POLICY "own outbox select" ON public.outbox FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own outbox insert" ON public.outbox FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own outbox update" ON public.outbox FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own outbox delete" ON public.outbox FOR DELETE TO authenticated USING (auth.uid() = user_id);
