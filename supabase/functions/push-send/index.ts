// Sends Web Push notifications. Called only by database triggers, which prove themselves with a shared secret kept in public.push_config.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: rows } = await db.from("push_config").select("key,value");
  const cfg: Record<string, string> = Object.fromEntries((rows || []).map((r) => [r.key, r.value]));
  if (!cfg.secret || req.headers.get("x-push-secret") !== cfg.secret) return json({ ok: false }, 403);

  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }

  // First call creates the signing keys and keeps them in the database. They never leave the server.
  if (!cfg.vapid_public || !cfg.vapid_private) {
    const k = webpush.generateVAPIDKeys();
    await db.from("push_config").upsert([{ key: "vapid_public", value: k.publicKey }, { key: "vapid_private", value: k.privateKey }]);
    cfg.vapid_public = k.publicKey; cfg.vapid_private = k.privateKey;
  }
  if (body.init) return json({ ok: true, initialised: true });

  if (!body.profile_id) return json({ ok: false, error: "bad_request" }, 400);
  webpush.setVapidDetails(cfg.subject || "mailto:hlvt.team@gmail.com", cfg.vapid_public, cfg.vapid_private);
  const { data: subs } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("profile_id", body.profile_id);
  const payload = JSON.stringify({ title: String(body.title || "HLVT").slice(0, 120), body: String(body.body || "").slice(0, 200), url: String(body.url || "/") });
  let sent = 0, dropped = 0;
  await Promise.all((subs || []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) { await db.from("push_subscriptions").delete().eq("id", s.id); dropped++; }
    }
  }));
  return json({ ok: true, sent, dropped });
});
