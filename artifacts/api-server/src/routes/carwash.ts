// ── Flow Car Wash routes ─────────────────────────────────────────────
// /api/carwash/*        the wash owner's panel (signed in)
// /api/w/*              the front-desk page and the invite page (no sign-in;
//                       the kiosk token is the key, and requests are rate-limited)

import { Router, type Request } from "express";
import QRCode from "qrcode";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { getStatus } from "../lib/whatsapp";
import {
  getShop, updateShop, rotateKiosk, shopByToken, checkIn, joinByInvite, inviteInfo, stats,
  createBroadcast, listBroadcasts, stopBroadcast,
  kioskUrl, inviteUrl, offerOnVisit, cleanPhone, DEFAULT_TEMPLATES,
  shopByJoinToken, joinBySignup, referralOf, joinUrl, rotateJoin, createCampaign, setCouponActive, bestCoupon, fmtDay,
  loyaltyOf, cardInfo, cardUrl, sendCard, loyaltyBoard, tierOf, stampsNeeded,
} from "../lib/carwash/core";

// ── A small fixed-window limiter, per IP and key ────────────────────
const hits = new Map<string, number[]>();
function limited(req: Request, key: string, max: number, windowMs = 60_000): boolean {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0]!.trim();
  const k = `${key}|${ip}`;
  const now = Date.now();
  const ts = (hits.get(k) ?? []).filter((t) => t > now - windowMs);
  ts.push(now);
  hits.set(k, ts);
  if (hits.size > 5000) for (const [kk, v] of hits) if (!v.some((t) => t > now - windowMs)) hits.delete(kk);
  return ts.length > max;
}

// ── Public ──────────────────────────────────────────────────────────
export const carwashPublicRouter = Router();

carwashPublicRouter.get("/w/kiosk/:token", async (req, res) => {
  if (limited(req, "kiosk-get", 60)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  const shop = await shopByToken(req.params.token!);
  if (!shop) return res.status(404).json({ error: "الرابط غير صحيح أو تغيّر" });
  res.json({ name: shop.name || "مغسلتنا", loyaltyEvery: shop.loyalty_every });
});

carwashPublicRouter.get("/w/kiosk/:token/manifest.webmanifest", async (req, res) => {
  const shop = await shopByToken(req.params.token!);
  if (!shop) return res.status(404).end();
  res.setHeader("Content-Type", "application/manifest+json");
  res.json({
    name: `${shop.name || "المغسلة"} — الاستقبال`, short_name: shop.name?.slice(0, 12) || "الاستقبال",
    start_url: `/w/${shop.kiosk_token}`, scope: `/w/${shop.kiosk_token}`, display: "standalone",
    orientation: "any", background_color: "#0b1f3a", theme_color: "#0b1f3a", lang: "ar", dir: "rtl",
    icons: [{ src: "/carwash-icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/carwash-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }],
  });
});

/** Look a customer up by phone before saving: the attendant sees the name and any offer. */
carwashPublicRouter.post("/w/kiosk/:token/lookup", async (req, res) => {
  if (limited(req, "kiosk-lookup", 60)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  const shop = await shopByToken(req.params.token!);
  if (!shop) return res.status(404).json({ error: "الرابط غير صحيح أو تغيّر" });
  const phone = cleanPhone(String(req.body?.phone ?? ""));
  if (!phone) return res.json({ found: false });
  const c = (await db.execute<any>(sql`SELECT * FROM carwash_customers WHERE user_id = ${shop.user_id} AND phone = ${phone}`)).rows[0];
  if (!c) return res.json({ found: false });
  const cp = await bestCoupon(shop.user_id, c.id);
  const l = await loyaltyOf(shop, c);
  res.json({ found: true, name: c.name, plate: c.plate, visits: c.visits, offer: cp ? `${cp.title} — كود ${cp.code}` : offerOnVisit({ gift: c.gift, visits: c.visits + 1 }, shop),
    loyalty: { ...l, card: undefined } });
});

/** The counter check (owner, 2026-12-06): by phone, before the wash — free wash? coupons? who sent them? */
carwashPublicRouter.post("/w/kiosk/:token/desk", async (req, res) => {
  if (limited(req, "kiosk-desk", 60)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  const shop = await shopByToken(req.params.token!);
  if (!shop) return res.status(404).json({ error: "الرابط غير صحيح أو تغيّر" });
  const phone = cleanPhone(String(req.body?.phone ?? ""));
  if (!phone) return res.status(400).json({ error: "اكتب رقم الهاتف كاملاً" });
  const c = (await db.execute<any>(sql`SELECT * FROM carwash_customers WHERE user_id = ${shop.user_id} AND phone = ${phone}`)).rows[0];
  if (!c) return res.json({ found: false, phone });
  const coupons = (await db.execute<any>(sql`SELECT * FROM carwash_coupons WHERE customer_id = ${c.id} AND active AND used_count < max_uses
    AND (expires_at IS NULL OR expires_at > now()) ORDER BY expires_at ASC NULLS LAST, id ASC LIMIT 10`)).rows;
  const ref = c.referred_by ? (await db.execute<any>(sql`SELECT name, phone FROM carwash_customers WHERE id = ${c.referred_by}`)).rows[0] : null;
  const l = await loyaltyOf(shop, c);
  const free = (t: string) => t === shop.loyalty_reward_label || /مجان/.test(t);
  res.json({
    found: true, name: c.name, plate: c.plate, visits: c.visits, phone,
    referredBy: ref ? { name: ref.name || "صديق", phone: `${String(ref.phone).slice(0, 5)}•••${String(ref.phone).slice(-3)}` } : null,
    referralCountsToday: Boolean(ref) && !c.referral_rewarded && c.visits === 0,
    coupons: coupons.map((k: any) => ({ title: k.title, code: k.code, expires: fmtDay(k.expires_at), free: free(k.title), kind: k.kind })),
    applies: coupons[0] ? coupons[0].title : offerOnVisit({ gift: c.gift, visits: c.visits + 1 }, shop),
    loyalty: { on: l.on, stamps: l.stamps, needed: l.needed, left: l.left, reward: l.reward },
    friends: await referralOf(shop, c),
  });
});

carwashPublicRouter.post("/w/kiosk/:token/checkin", async (req, res) => {
  if (limited(req, "kiosk-checkin", 30)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  const shop = await shopByToken(req.params.token!);
  if (!shop) return res.status(404).json({ error: "الرابط غير صحيح أو تغيّر" });
  try {
    const r = await checkIn(shop, { name: req.body?.name, phone: String(req.body?.phone ?? ""), plate: req.body?.plate });
    const ref = r.customer.referred_by ? (await db.execute<any>(sql`SELECT name FROM carwash_customers WHERE id = ${r.customer.referred_by}`)).rows[0] : null;
    res.json({ ok: true, isNew: r.isNew, name: r.customer.name, visits: r.customer.visits, offer: r.offer, loyalty: { ...r.loyalty, card: undefined },
      referredBy: ref ? { name: ref.name || "صديق", counted: r.customer.visits === 1 } : null });
  } catch (err: any) {
    res.status(400).json({ error: String(err?.message ?? err) });
  }
});

// The customers' own sign-up: the QR on the wall, or a campaign link ?c=CODE.
carwashPublicRouter.get("/w/join/:token", async (req, res) => {
  if (limited(req, "join-get", 60)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  const shop = await shopByJoinToken(req.params.token!);
  if (!shop) return res.status(404).json({ error: "الرابط غير صحيح" });
  const code = String(req.query["c"] ?? "").trim().toUpperCase();
  let offer = shop.signup_offer_label;
  if (code) {
    const camp = (await db.execute<any>(sql`SELECT title FROM carwash_coupons WHERE user_id = ${shop.user_id} AND code = ${code} AND kind = 'campaign'
      AND customer_id IS NULL AND active AND used_count < max_uses AND (expires_at IS NULL OR expires_at > now())`)).rows[0];
    if (camp) offer = camp.title;
  }
  res.json({ shop: shop.name || "مغسلتنا", offer, open: shop.signup_on,
    loyalty: stampsNeeded(shop) ? { every: shop.loyalty_every, reward: shop.loyalty_reward_label } : null });
});

/** «I already have a card»: the card link goes to the phone on WhatsApp, never to the page, so a number tells a stranger nothing. */
carwashPublicRouter.post("/w/join/:token/card", async (req, res) => {
  if (limited(req, "card-ask", 5)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  const shop = await shopByJoinToken(req.params.token!);
  if (!shop) return res.status(404).json({ error: "الرابط غير صحيح" });
  const phone = cleanPhone(String(req.body?.phone ?? ""));
  if (!phone) return res.status(400).json({ error: "رقم الهاتف غير صحيح" });
  const c = (await db.execute<{ id: number }>(sql`SELECT id FROM carwash_customers WHERE user_id = ${shop.user_id} AND phone = ${phone}`)).rows[0];
  if (c) void sendCard(shop, c.id, "customer");
  res.json({ ok: true });
});

carwashPublicRouter.get("/w/card/:token", async (req, res) => {
  if (limited(req, "card-get", 60)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  const info = await cardInfo(req.params.token!);
  if (!info) return res.status(404).json({ error: "البطاقة غير موجودة" });
  res.setHeader("Cache-Control", "no-store");
  res.json(info);
});

carwashPublicRouter.get("/w/card/:token/manifest.webmanifest", async (req, res) => {
  const info = await cardInfo(req.params.token!);
  if (!info) return res.status(404).end();
  res.setHeader("Content-Type", "application/manifest+json");
  res.json({
    name: `بطاقة ${info.shop}`, short_name: "بطاقتي", start_url: `/w/c/${req.params.token}`, scope: `/w/c/${req.params.token}`,
    display: "standalone", background_color: "#0b1f3a", theme_color: "#0b1f3a", lang: "ar", dir: "rtl",
    icons: [{ src: "/carwash-icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/carwash-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }],
  });
});

carwashPublicRouter.post("/w/join/:token", async (req, res) => {
  if (limited(req, "join-post", 10)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  try {
    const r = await joinBySignup(req.params.token!, { name: req.body?.name, phone: String(req.body?.phone ?? ""), plate: req.body?.plate, campaign: req.body?.c });
    if (r.already) void sendCard(r.shop, r.customer.id, "customer");
    res.json({ ok: true, already: r.already, shop: r.shop.name || "مغسلتنا", offer: r.coupon?.title ?? null, code: r.coupon?.code ?? null, expires: fmtDay(r.coupon?.expires_at),
      card: r.already ? null : cardUrl(r.customer) });
  } catch (err: any) {
    res.status(400).json({ error: String(err?.message ?? err) });
  }
});

carwashPublicRouter.get("/w/invite/:code", async (req, res) => {
  if (limited(req, "invite-get", 60)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  const info = await inviteInfo(req.params.code!);
  if (!info) return res.status(404).json({ error: "رابط الدعوة غير صحيح" });
  res.json(info);
});

carwashPublicRouter.post("/w/invite/:code", async (req, res) => {
  if (limited(req, "invite-post", 10)) return res.status(429).json({ error: "طلبات كثيرة — انتظر دقيقة" });
  try {
    const r = await joinByInvite(req.params.code!, { name: req.body?.name, phone: String(req.body?.phone ?? ""), plate: req.body?.plate });
    res.json({ ok: true, already: r.already, shop: r.shop.name || "مغسلتنا", offer: r.already ? null : r.shop.offer1_label });
  } catch (err: any) {
    res.status(400).json({ error: String(err?.message ?? err) });
  }
});

// ── The owner's panel ───────────────────────────────────────────────
const router = Router();
router.use(requireAuth);
// The panel belongs to car-wash accounts alone: an account from the main
// entrance never sees it, and no wash is ever made for it.
router.use(async (req, res, next) => {
  const v = (await db.execute<{ vertical: string | null }>(sql`SELECT vertical FROM users WHERE id = ${req.session.userId!}`)).rows[0]?.vertical;
  if (v !== "carwash") return res.status(403).json({ error: "هذا القسم لحسابات المغاسل فقط" });
  next();
});

function view(shop: Awaited<ReturnType<typeof getShop>>) {
  return { ...shop, kiosk_url: kioskUrl(shop), join_url: joinUrl(shop) };
}

router.get("/shop", async (req, res) => {
  const shop = await getShop(req.session.userId!);
  const wa = getStatus(req.session.userId!) as { connected?: boolean; phone?: string | null };
  res.json({ shop: view(shop), defaults: DEFAULT_TEMPLATES, whatsapp: { connected: !!wa?.connected, phone: wa?.phone ?? null } });
});

router.put("/shop", async (req, res) => {
  try { res.json({ shop: view(await updateShop(req.session.userId!, req.body ?? {})) }); }
  catch (err: any) { res.status(400).json({ error: String(err?.message ?? err) }); }
});

// One message to every customer (owner, 2026-12-03). It leaves a few at a time,
// one follow-up in two minutes, under the firewall's hours and «إيقاف».
router.get("/broadcasts", async (req, res) => res.json({ broadcasts: await listBroadcasts(req.session.userId!) }));
router.post("/broadcasts", async (req, res) => {
  try { res.json({ broadcast: await createBroadcast(req.session.userId!, String((req.body ?? {}).text ?? "")) }); }
  catch (err: any) { res.status(400).json({ error: String(err?.message ?? err) }); }
});
router.post("/broadcasts/:id/stop", async (req, res) => {
  const ok = await stopBroadcast(req.session.userId!, Number(req.params.id));
  res.status(ok ? 200 : 404).json({ ok });
});

router.post("/shop/rotate-kiosk", async (req, res) => {
  res.json({ shop: view(await rotateKiosk(req.session.userId!)) });
});

/** The front-desk link as a QR code, made here so the link never leaves the server. */
router.get("/shop/qr.png", async (req, res) => {
  const shop = await getShop(req.session.userId!);
  const png = await QRCode.toBuffer(kioskUrl(shop), { type: "png", width: 640, margin: 2, errorCorrectionLevel: "M" });
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "no-store");
  res.send(png);
});

/** The customers' sign-up QR (to print), optionally carrying a campaign code. */
router.get("/shop/join-qr.png", async (req, res) => {
  const shop = await getShop(req.session.userId!);
  const c = String(req.query["c"] ?? "").trim().toUpperCase().slice(0, 20);
  const png = await QRCode.toBuffer(joinUrl(shop, c || undefined), { type: "png", width: 900, margin: 2, errorCorrectionLevel: "M" });
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "no-store");
  if (req.query["download"]) res.setHeader("Content-Disposition", `attachment; filename="qr-${c || "signup"}.png"`);
  res.send(png);
});

router.post("/shop/rotate-join", async (req, res) => {
  res.json({ shop: view(await rotateJoin(req.session.userId!)) });
});

router.get("/coupons", async (req, res) => {
  const userId = req.session.userId!;
  const shop = await getShop(userId);
  const rows = (await db.execute<any>(sql`SELECT k.id, k.code, k.title, k.kind, k.customer_id, k.max_uses, k.used_count, k.expires_at, k.active, k.created_at,
      c.name AS customer_name, c.phone AS customer_phone, p.code AS campaign_code,
      (SELECT count(*)::int FROM carwash_coupons ch WHERE ch.parent_id = k.id) AS claimed,
      (SELECT count(*)::int FROM carwash_coupons ch WHERE ch.parent_id = k.id AND ch.used_count > 0) AS claimed_used
    FROM carwash_coupons k LEFT JOIN carwash_customers c ON c.id = k.customer_id LEFT JOIN carwash_coupons p ON p.id = k.parent_id
    WHERE k.user_id = ${userId} ORDER BY (k.kind = 'campaign' AND k.customer_id IS NULL) DESC, k.created_at DESC LIMIT 500`)).rows;
  res.json(rows.map((r: any) => r.kind === "campaign" && !r.customer_id ? { ...r, link: joinUrl(shop, r.code) } : r));
});

router.post("/coupons", async (req, res) => {
  try { res.json(await createCampaign(req.session.userId!, req.body ?? {})); }
  catch (err: any) { res.status(400).json({ error: String(err?.message ?? err) }); }
});

router.patch("/coupons/:id", async (req, res) => {
  await setCouponActive(req.session.userId!, Number(req.params.id), Boolean(req.body?.active));
  res.json({ ok: true });
});

/** Who brought whom: every referrer with the friends that came from their link. */
router.get("/referrals", async (req, res) => {
  const userId = req.session.userId!;
  await getShop(userId);
  const rows = (await db.execute<any>(sql`SELECT r.id, r.name, r.phone, r.plate,
      json_agg(json_build_object('name', f.name, 'phone', f.phone, 'plate', f.plate, 'joined', f.created_at, 'visits', f.visits) ORDER BY f.created_at DESC) AS friends,
      count(*)::int AS invited, count(*) FILTER (WHERE f.visits > 0)::int AS came
    FROM carwash_customers f JOIN carwash_customers r ON r.id = f.referred_by
    WHERE f.user_id = ${userId} GROUP BY r.id ORDER BY count(*) DESC, max(f.created_at) DESC LIMIT 200`)).rows;
  res.json(rows);
});

router.get("/loyalty", async (req, res) => {
  res.json(await loyaltyBoard(req.session.userId!));
});

router.post("/customers/:id/send-card", async (req, res) => {
  const shop = await getShop(req.session.userId!);
  const r = await sendCard(shop, Number(req.params.id), "owner");
  const msg: Record<string, string> = { sent: "أُرسلت البطاقة على واتساب", recent: "أُرسلت قبل دقائق", refused: "الزبون أوقف الرسائل", blocked: "خارج أوقات الإرسال أو الحصة — حاول لاحقاً", failed: "تعذّر الإرسال — تأكد من ربط الواتساب", none: "الزبون غير موجود" };
  res.status(r === "sent" ? 200 : r === "none" ? 404 : 409).json({ ok: r === "sent", result: r, message: msg[r] });
});

router.get("/stats", async (req, res) => {
  res.json(await stats(req.session.userId!));
});

// Every customer as one contacts file (owner, 2026-12-06): opened on the shop's phone, all saved at once.
router.get("/customers.vcf", async (req, res) => {
  const userId = req.session.userId!;
  const shop = await getShop(userId);
  const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, " ");
  const rows = (await db.execute<any>(sql`SELECT name, phone, plate, visits FROM carwash_customers WHERE user_id = ${userId} ORDER BY id`)).rows;
  const org = shop.name || "المغسلة";
  const cards = rows.map((c: any) => {
    const who = String(c.name || "").trim() || `زبون ${String(c.phone).slice(-4)}`;
    const fn = c.plate ? `${who} · ${c.plate}` : who;
    return ["BEGIN:VCARD", "VERSION:3.0", `FN:${esc(fn)}`, `N:${esc(fn)};;;;`, `ORG:${esc(org)}`,
      `TEL;TYPE=CELL:+${String(c.phone).replace(/\D/g, "")}`, `NOTE:${esc(`زبون ${org} — ${c.visits} زيارة`)}`, "END:VCARD"].join("\r\n");
  });
  res.setHeader("Content-Type", "text/vcard; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="carwash-customers.vcf"`);
  res.send(cards.join("\r\n") + "\r\n");
});

router.get("/customers", async (req, res) => {
  const userId = req.session.userId!;
  const shop = await getShop(userId);
  const q = String(req.query["q"] ?? "").trim().slice(0, 60);
  const like = `%${q}%`;
  const rows = (await db.execute<any>(sql`SELECT c.id, c.name, c.phone, c.plate, c.visits, c.first_visit_at, c.last_visit_at, c.stage, c.source,
      c.referral_code, c.gift, c.stamps, c.rewards_earned, c.card_token, r.name AS referred_by_name,
      (SELECT count(*)::int FROM carwash_customers x WHERE x.referred_by = c.id) AS invited
    FROM carwash_customers c LEFT JOIN carwash_customers r ON r.id = c.referred_by
    WHERE c.user_id = ${userId} AND (${q} = '' OR c.name ILIKE ${like} OR c.phone ILIKE ${like} OR c.plate ILIKE ${like})
    ORDER BY coalesce(c.last_visit_at, c.created_at) DESC LIMIT 500`)).rows;
  res.json(rows.map((r: any) => ({ ...r, invite_url: inviteUrl(r), card_url: cardUrl(r), tier: tierOf(r.visits, shop).label, card_token: undefined })));
});

router.get("/messages", async (req, res) => {
  const userId = req.session.userId!;
  await getShop(userId);
  const rows = (await db.execute<any>(sql`SELECT m.id, m.kind, m.status, m.detail, m.at, c.name, c.phone
    FROM carwash_messages m LEFT JOIN carwash_customers c ON c.id = m.customer_id
    WHERE m.user_id = ${userId} ORDER BY m.at DESC LIMIT 200`)).rows;
  res.json(rows);
});

export default router;
