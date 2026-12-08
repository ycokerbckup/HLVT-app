import { createClient } from "npm:@supabase/supabase-js@2";

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function sign(secret: string, body: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  const sk = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (req.method !== "POST" || !sk) return new Response("no", { status: 405 });
  const raw = await req.text();
  const sig = req.headers.get("x-paystack-signature") || "";
  if (!same(await sign(sk, raw), sig.toLowerCase())) return new Response("bad signature", { status: 401 });
  let evt: { event?: string; data?: { reference?: string } };
  try { evt = JSON.parse(raw); } catch { return new Response("ok"); }
  if (evt.event !== "charge.success" || !evt.data?.reference) return new Response("ok");
  const reference = evt.data.reference;
  // never trust the webhook body for the amount: confirm with Paystack first
  const r = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), { headers: { Authorization: "Bearer " + sk } });
  if (!r.ok) return new Response("retry", { status: 500 });
  const d = (await r.json())?.data;
  if (!d || d.status !== "success" || d.currency !== "NGN") return new Response("ok");
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { error } = await db.rpc("record_wallet_payment", { p_reference: reference, p_amount_kobo: d.amount, p_fee_kobo: Number(d.fees) || 0 });
  return error ? new Response("retry", { status: 500 }) : new Response("ok");
});
