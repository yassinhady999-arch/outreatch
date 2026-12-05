-- The platform's API for other tools (page «الـ API» on the site, GET /api/v1/...): read-only
-- access to the clients, conversations, management numbers, sending numbers, distribution,
-- categories and the bot's status, with an API key made on the site.
--
-- Keys: only their SHA-256 is stored (the site shows the key once, when it is made). A key reads
-- its owner's data only. Never readable through the API: the WhatsApp session (wa_auth) and the QR
-- code — whoever holds them can send from the linked number.

CREATE TABLE IF NOT EXISTS public.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL DEFAULT '',
  -- the first characters of the key, to tell keys apart on the site
  prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.api_keys TO authenticated;
GRANT ALL ON public.api_keys TO service_role;
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own api_keys select" ON public.api_keys;
DROP POLICY IF EXISTS "own api_keys insert" ON public.api_keys;
DROP POLICY IF EXISTS "own api_keys update" ON public.api_keys;
DROP POLICY IF EXISTS "own api_keys delete" ON public.api_keys;
CREATE POLICY "own api_keys select" ON public.api_keys FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own api_keys insert" ON public.api_keys FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own api_keys update" ON public.api_keys FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own api_keys delete" ON public.api_keys FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- One resource of the key owner's data, as JSON. p_params: limit (1–1000, default 500), offset,
-- since (a date/time: newer rows only), lead_id, phone (a chat's number), status.
CREATE OR REPLACE FUNCTION public.api_get(p_key text, p_resource text, p_params jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text := encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  uid uuid;
  lim integer := least(greatest(coalesce(nullif(p_params->>'limit', '')::integer, 500), 1), 1000);
  off integer := greatest(coalesce(nullif(p_params->>'offset', '')::integer, 0), 0);
  since timestamptz := nullif(p_params->>'since', '')::timestamptz;
  one_lead uuid := nullif(p_params->>'lead_id', '')::uuid;
  one_phone text := nullif(p_params->>'phone', '');
  one_status text := nullif(p_params->>'status', '');
  v_rows jsonb;
BEGIN
  SELECT k.user_id INTO uid FROM public.api_keys k WHERE k.key_hash = v_hash;
  IF uid IS NULL THEN
    RAISE EXCEPTION 'invalid api key' USING ERRCODE = '28000';
  END IF;
  UPDATE public.api_keys SET last_used_at = now()
  WHERE key_hash = v_hash AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute');

  IF p_resource = 'summary' THEN
    RETURN jsonb_build_object(
      'resource', 'summary',
      'data', jsonb_build_object(
        'clients', (SELECT count(*) FROM public.leads WHERE user_id = uid),
        'clients_by_status', coalesce((
          SELECT jsonb_object_agg(s, n) FROM (
            SELECT status::text AS s, count(*) AS n FROM public.leads WHERE user_id = uid GROUP BY 1
          ) t), '{}'::jsonb),
        'greeted', (SELECT count(*) FROM public.leads WHERE user_id = uid AND greeted_at IS NOT NULL),
        'replied', (SELECT count(*) FROM public.leads WHERE user_id = uid AND replied_at IS NOT NULL),
        'management_numbers', (SELECT count(DISTINCT manager_phone) FROM public.leads WHERE user_id = uid AND manager_phone IS NOT NULL),
        'messages', (SELECT count(*) FROM public.messages WHERE user_id = uid),
        'messages_by_author', coalesce((
          SELECT jsonb_object_agg(author, n) FROM (
            SELECT author, count(*) AS n FROM public.messages WHERE user_id = uid GROUP BY 1
          ) t), '{}'::jsonb),
        'sending_numbers', (SELECT count(*) FROM public.senders WHERE user_id = uid),
        'active_sending_numbers', (SELECT count(*) FROM public.senders WHERE user_id = uid AND active),
        'categories', (SELECT count(*) FROM public.categories WHERE user_id = uid),
        'generated_at', now()
      )
    );
  ELSIF p_resource = 'leads' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) - 'user_id' ORDER BY x.created_at, x.id), '[]'::jsonb) INTO v_rows FROM (
      SELECT * FROM public.leads
      WHERE user_id = uid
        AND (since IS NULL OR created_at >= since OR greatest(replied_at, last_msg_at, manager_phone_at) >= since)
        AND (one_status IS NULL OR status::text = one_status)
        AND (one_lead IS NULL OR id = one_lead)
        AND (one_phone IS NULL OR phone = one_phone OR manager_phone = one_phone)
      ORDER BY created_at, id LIMIT lim OFFSET off
    ) x;
  ELSIF p_resource = 'messages' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) - 'user_id' ORDER BY x.sent_at, x.id), '[]'::jsonb) INTO v_rows FROM (
      SELECT * FROM public.messages
      WHERE user_id = uid
        AND (since IS NULL OR sent_at >= since)
        AND (one_lead IS NULL OR lead_id = one_lead)
        AND (one_phone IS NULL OR chat_phone = one_phone)
      ORDER BY sent_at, id LIMIT lim OFFSET off
    ) x;
  ELSIF p_resource = 'managers' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.manager_phone_at DESC NULLS LAST, x.lead_id), '[]'::jsonb) INTO v_rows FROM (
      SELECT
        l.id AS lead_id,
        l.name AS clinic,
        l.city,
        l.phone AS clinic_phone,
        l.status,
        c.name AS category,
        l.manager_phone,
        l.manager_phone_at,
        (SELECT count(*) FROM public.messages m WHERE m.user_id = uid AND m.chat_phone = l.manager_phone) AS messages,
        (SELECT count(*) FROM public.messages m WHERE m.user_id = uid AND m.chat_phone = l.manager_phone AND m.author <> 'clinic') AS sent,
        (SELECT count(*) FROM public.messages m WHERE m.user_id = uid AND m.chat_phone = l.manager_phone AND m.author = 'clinic') AS received,
        (SELECT max(m.sent_at) FROM public.messages m WHERE m.user_id = uid AND m.chat_phone = l.manager_phone) AS last_message_at
      FROM public.leads l
      LEFT JOIN public.categories c ON c.id = l.category_id
      WHERE l.user_id = uid AND l.manager_phone IS NOT NULL
        AND (one_phone IS NULL OR l.manager_phone = one_phone)
        AND (since IS NULL OR l.manager_phone_at >= since)
      ORDER BY l.manager_phone_at DESC NULLS LAST, l.id LIMIT lim OFFSET off
    ) x;
  ELSIF p_resource = 'senders' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) - 'user_id' ORDER BY x.created_at, x.id), '[]'::jsonb) INTO v_rows FROM (
      SELECT * FROM public.senders WHERE user_id = uid ORDER BY created_at, id LIMIT lim OFFSET off
    ) x;
  ELSIF p_resource = 'assignments' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) - 'user_id' ORDER BY x.assign_date, x.created_at, x.id), '[]'::jsonb) INTO v_rows FROM (
      SELECT * FROM public.assignments
      WHERE user_id = uid
        AND (since IS NULL OR assign_date >= since::date)
        AND (one_lead IS NULL OR lead_id = one_lead)
      ORDER BY assign_date, created_at, id LIMIT lim OFFSET off
    ) x;
  ELSIF p_resource = 'categories' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) - 'user_id' ORDER BY x.created_at, x.id), '[]'::jsonb) INTO v_rows FROM (
      SELECT * FROM public.categories WHERE user_id = uid ORDER BY created_at, id LIMIT lim OFFSET off
    ) x;
  ELSIF p_resource = 'bot' THEN
    -- never the QR code: whoever scans it links a device to the number
    SELECT coalesce(jsonb_agg(to_jsonb(x) - 'user_id' - 'qr_image' ORDER BY x.session), '[]'::jsonb) INTO v_rows FROM (
      SELECT * FROM public.bot_status WHERE user_id = uid ORDER BY session LIMIT lim OFFSET off
    ) x;
  ELSE
    RAISE EXCEPTION 'unknown resource: %', p_resource USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object(
    'resource', p_resource,
    'limit', lim,
    'offset', off,
    'count', jsonb_array_length(v_rows),
    'data', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.api_get(text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.api_get(text, text, jsonb) TO anon, authenticated;
