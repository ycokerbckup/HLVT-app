import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { ...CORS, "Content-Type": "application/json" } });
const PURPOSES = ["dues", "equipment", "event", "other"];
const MIN_NAIRA = 100, MAX_NAIRA = 1_000_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const sk = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!sk) return json({ ok: false, error: "wallet_not_configured" });
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
    const { data: u } = await asUser.auth.getUser();
    if (!u?.user) return json({ ok: false, error: "not_allowed" });
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: me } = await db.from("profiles").select("email,role,status").eq("id", u.user.id).maybeSingle();
    if (!me || me.status !== "active" || !me.email) return json({ ok: false, error: "not_allowed" });
    const body = await req.json().catch(() => ({}));

    if (body.action === "init") {
      const naira = Number(body.amount_naira);
      if (!Number.isInteger(naira) || naira < MIN_NAIRA || naira > MAX_NAIRA) return json({ ok: false, error: "wallet_bad_amount" });
      const purpose = PURPOSES.includes(body.purpose) ? body.purpose : "other";
      const note = String(body.note || "").trim().slice(0, 200) || null;
      const reference = "hlvt_" + crypto.randomUUID().replace(/-/g, "");
      const kobo = naira * 100;
      const { error: e1 } = await db.from("wallet_payments").insert({ profile_id: u.user.id, amount_kobo: kobo, purpose, note, reference });
      if (e1) throw e1;
      const origin = req.headers.get("origin") || "";
      const cb = /^https:\/\/[\w.-]+$/.test(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin) ? origin + "/wallet" : undefined;
      const r = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: "Bearer " + sk, "Content-Type": "application/json" },
        body: JSON.stringify({ email: me.email, amount: kobo, currency: "NGN", reference, callback_url: cb, metadata: { profile_id: u.user.id, purpose } }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.status || !j?.data?.authorization_url) { await db.rpc("fail_wallet_payment", { p_reference: reference }); return json({ ok: false, error: "wallet_pay_failed" }); }
      return json({ ok: true, url: j.data.authorization_url, reference });
    }

    if (body.action === "verify") {
      const reference = String(body.reference || "");
      const { data: p } = await db.from("wallet_payments").select("id,profile_id,status").eq("reference", reference).maybeSingle();
      if (!p || (p.profile_id !== u.user.id && !["hod", "assistant_hod"].includes(me.role))) return json({ ok: false, error: "not_allowed" });
      if (p.status === "success") return json({ ok: true, status: "success" });
      const r = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), { headers: { Authorization: "Bearer " + sk } });
      const j = await r.json().catch(() => ({}));
      const d = j?.data;
      if (!r.ok || !d) return json({ ok: false, error: "wallet_pay_failed" });
      if (d.status === "success" && d.currency === "NGN") {
        const { data: res, error } = await db.rpc("record_wallet_payment", { p_reference: reference, p_amount_kobo: d.amount, p_fee_kobo: Number(d.fees) || 0 });
        if (error) throw error;
        return json({ ok: true, status: res === "amount_mismatch" ? "mismatch" : "success" });
      }
      if (d.status === "failed") await db.rpc("fail_wallet_payment", { p_reference: reference });
      return json({ ok: true, status: d.status === "failed" ? "failed" : "pending" });
    }
    return json({ ok: false, error: "wallet_pay_failed" });
  } catch (_e) {
    return json({ ok: false, error: "wallet_pay_failed" });
  }
});
