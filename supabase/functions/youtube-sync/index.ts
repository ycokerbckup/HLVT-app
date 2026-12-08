import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { ...CORS, "Content-Type": "application/json" } });
const UA = "Mozilla/5.0 (compatible; HLVT/1.0)";
const STALE_MS = 30 * 60 * 1000;

const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

async function get(url: string) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en", Cookie: "CONSENT=YES+1" } });
  if (!r.ok) throw new Error("yt_http_" + r.status);
  return await r.text();
}

async function resolveChannel(input: string): Promise<string> {
  const raw = input.trim();
  const direct = raw.match(/UC[A-Za-z0-9_-]{22}/);
  if (direct) return direct[0];
  let url: string;
  if (/^https?:\/\//i.test(raw)) {
    const u = new URL(raw);
    if (!["youtube.com", "www.youtube.com", "m.youtube.com"].includes(u.hostname)) throw new Error("yt_bad_input");
    url = u.toString();
  } else if (/^@?[A-Za-z0-9._-]{2,60}$/.test(raw)) {
    url = "https://www.youtube.com/" + (raw.startsWith("@") ? raw : "@" + raw);
  } else throw new Error("yt_bad_input");
  const html = await get(url);
  const m = html.match(/feeds\/videos\.xml\?channel_id=(UC[A-Za-z0-9_-]{22})/) ||
    html.match(/"(?:channelId|externalId)":"(UC[A-Za-z0-9_-]{22})"/);
  if (!m) throw new Error("yt_not_found");
  return m[1];
}

function parseFeed(xml: string) {
  const head = xml.split("<entry>")[0];
  const name = unesc((head.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").trim();
  const videos = xml.split("<entry>").slice(1).map((e) => {
    const id = (e.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/) || [])[1];
    const title = unesc((e.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").trim();
    const published = (e.match(/<published>([^<]+)<\/published>/) || [])[1];
    const desc = unesc((e.match(/<media:description>([\s\S]*?)<\/media:description>/) || [])[1] || "").trim().slice(0, 500);
    return id && title && published ? { video_id: id, title, description: desc || null, published_at: published } : null;
  }).filter(Boolean) as { video_id: string; title: string; description: string | null; published_at: string }[];
  return { name, videos };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const auth = req.headers.get("Authorization") || "";
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: u } = await asUser.auth.getUser();
    if (!u?.user) return json({ ok: false, error: "not_allowed" });
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: me } = await db.from("profiles").select("role,status").eq("id", u.user.id).maybeSingle();
    if (!me || me.status !== "active") return json({ ok: false, error: "not_allowed" });
    const admin = ["hod", "assistant_hod"].includes(me.role);
    const body = await req.json().catch(() => ({}));

    const syncOne = async (ch: { id: string; youtube_id: string }) => {
      const { name, videos } = parseFeed(await get("https://www.youtube.com/feeds/videos.xml?channel_id=" + ch.youtube_id));
      if (videos.length) {
        const { error } = await db.from("learning_videos").upsert(videos.map((v) => ({ ...v, channel_id: ch.id })), { onConflict: "video_id" });
        if (error) throw error;
      }
      await db.from("learning_channels").update({ last_synced_at: new Date().toISOString(), ...(name ? { name } : {}) }).eq("id", ch.id);
      return videos.length;
    };

    if (body.action === "add") {
      if (!admin) return json({ ok: false, error: "not_allowed" });
      const ytId = await resolveChannel(String(body.input || ""));
      const { name } = parseFeed(await get("https://www.youtube.com/feeds/videos.xml?channel_id=" + ytId));
      if (!name) return json({ ok: false, error: "yt_not_found" });
      const handle = String(body.input || "").match(/@[A-Za-z0-9._-]+/)?.[0] || null;
      const { data: ch, error } = await db.from("learning_channels")
        .upsert({ youtube_id: ytId, name, handle, created_by: u.user.id }, { onConflict: "youtube_id" }).select("id,youtube_id").single();
      if (error) throw error;
      const n = await syncOne(ch);
      return json({ ok: true, name, videos: n });
    }

    // sync: any active member can trigger it; only stale channels are fetched
    const { data: chans } = await db.from("learning_channels").select("id,youtube_id,last_synced_at");
    const force = body.force === true && admin;
    const due = (chans || []).filter((c) => force || !c.last_synced_at || Date.now() - new Date(c.last_synced_at).getTime() > STALE_MS).slice(0, 12);
    let n = 0; const failed: string[] = [];
    for (const c of due) { try { n += await syncOne(c); } catch { failed.push(c.youtube_id); } }
    return json({ ok: true, synced: due.length - failed.length, failed: failed.length, videos: n });
  } catch (e) {
    const m = String((e as Error)?.message || e);
    return json({ ok: false, error: /^yt_/.test(m) ? m : "yt_failed" });
  }
});
