// ── Flow Car Wash: the front desk, the welcome and the ladder ────────
// The owner (2026-11-27): the wash keeps a page open on an iPad or a phone, no
// sign-in. The attendant types the customer's name, phone and plate and taps
// OK; the system saves the customer and the date, and sends the welcome from
// the wash's own WhatsApp. Then, without anyone touching it:
//   · after 5 days without a visit, a reminder with the customer's invite link;
//   · after 2 weeks, 20% off;
//   · after 3 weeks, 50% off the outside wash;
// and nothing more until the customer comes back, which starts it over.
// A friend who signs up from an invite link gets a first-visit gift, and the
// friend who invited is thanked with a gift when that visit happens.
// A customer can also sign up alone from a QR code at the wash and gets a
// sign-up discount. Every offer is a coupon: a personal code, once, with an
// end date, applied by itself when the seller records the customer's phone.
//
// Every message goes through sendMessage and so through the number's
// firewall: sending hours, the cold budget, pacing, and «إيقاف» for good.

import crypto from "crypto";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { canonical } from "../dedupe";
import { sendMessage, getStatus } from "../whatsapp";
import { FirewallBlocked, FirewallRefused, isBlacklisted } from "../wa-firewall";
import { isWithinSendingHours } from "../sending-hours";
import { ensureCarwashTables } from "./schema";

export const PUBLIC_BASE = (process.env["PUBLIC_APP_URL"] ?? "https://flow.getmihwar.com").replace(/\/$/, "");
export const STOP_LINE = "\n\nلإيقاف الرسائل أرسل: إيقاف";

export const DEFAULT_TEMPLATES = {
  welcome:
    "أهلاً {name} 🌟\nحيّاك الله في {shop}، سعداء بخدمتك اليوم.\nسيارتك ({plate}) بين أيدٍ أمينة، ونتمنى أن تعجبك النتيجة.\n\nهذه زيارتك رقم {visits} عندنا 💙",
  reminder:
    "مرحباً {name} 👋\nسيارتك تستاهل لمعة جديدة! ننتظرك في {shop}.\n\n🎁 شارك رابطك مع أصدقائك، وكل صديق يزورنا من طرفك تحصل على هدية:\n{link}",
  offer1:
    "{name}، اشتقنا لك! 💙\nخصّصنا لك {offer} على غسلتك القادمة في {shop}.\nكودك: {code} — صالح حتى {expires}.\nأعطِ الاستقبال رقم هاتفك ويُطبَّق الخصم مباشرة.",
  offer2:
    "{name}، عرض خاص لك وحدك ✨\n{offer} في {shop}.\nكودك: {code} — صالح حتى {expires}.\nننتظرك، أعطِ الاستقبال رقم هاتفك.",
  referralThanks:
    "شكراً {name} 🙏\nصديقك {friend} زارنا من طرفك.\nهديتك: {offer} على زيارتك القادمة في {shop}.\nكودك: {code} — صالح حتى {expires}.",
  referralWelcome:
    "أهلاً {name} 🌟\nصديقك {friend} دعاك إلى {shop}.\nهديتك على أول زيارة: {offer}.\nكودك: {code} — صالح حتى {expires}. أعطِ الاستقبال رقم هاتفك عند وصولك.",
  signupWelcome:
    "أهلاً {name} 🌟\nشكراً لتسجيلك في {shop}.\nهديتك: {offer}\nكودك: {code} — صالح حتى {expires}.\nأعطِ الاستقبال رقم هاتفك عند وصولك ويُطبَّق الخصم تلقائياً.",
};

export type Shop = {
  user_id: number; name: string; kiosk_token: string; automation_on: boolean;
  welcome_tpl: string; reminder_tpl: string; offer1_tpl: string; offer2_tpl: string; referral_thanks_tpl: string;
  reminder_days: number; offer1_days: number; offer2_days: number;
  offer1_label: string; offer2_label: string; loyalty_every: number;
  join_token: string | null; signup_on: boolean; signup_offer_label: string; coupon_valid_days: number;
};

export type Coupon = {
  id: number; user_id: number; code: string; title: string; kind: string; customer_id: number | null; parent_id: number | null;
  max_uses: number; used_count: number; expires_at: Date | string | null; active: boolean; created_at: Date | string;
};

export type Customer = {
  id: number; user_id: number; name: string; phone: string; plate: string; visits: number;
  first_visit_at: Date | string | null; last_visit_at: Date | string | null; stage: number; referral_code: string;
  referred_by: number | null; referral_rewarded: boolean; gift: string | null; source: string; created_at: Date | string;
};

// ── Pure parts ──────────────────────────────────────────────────────

/** {name} {plate} {shop} {link} {visits} {offer} {friend}, and their Arabic spellings. */
export function fill(tpl: string, v: Record<string, string | number | null | undefined>): string {
  const alias: Record<string, string> = { الاسم: "name", اللوحة: "plate", المغسلة: "shop", الرابط: "link", الزيارات: "visits", العرض: "offer", الصديق: "friend", الكود: "code", الصلاحية: "expires" };
  return tpl.replace(/\{([^{}\s]+)\}/g, (all, k: string) => {
    const key = alias[k] ?? k;
    const val = v[key];
    return val === undefined || val === null ? "" : String(val);
  }).replace(/\(\s*\)/g, "").replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n").trim();
}

/** The phone as the wash's WhatsApp will dial it: digits, country code first (UAE by default). */
export function cleanPhone(raw: string): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const digits = canonical(s, "AE").replace(/\D/g, "");
  return /^\d{9,15}$/.test(digits) ? digits : null;
}

export function cleanPlate(raw: string): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim().toUpperCase().slice(0, 30);
}

export const STAGE = { none: 0, reminded: 1, offer1: 2, offer2: 3, stopped: 9 } as const;

/** Which message a customer is due, if any: one step at a time, and only after the days set for it. */
export function dueStep(c: Pick<Customer, "stage" | "last_visit_at" | "created_at">, s: Pick<Shop, "reminder_days" | "offer1_days" | "offer2_days">, now = Date.now()):
  "reminder" | "offer1" | "offer2" | null {
  // Raw SQL hands timestamps back as strings; new Date takes either.
  const since = new Date(c.last_visit_at ?? c.created_at).getTime();
  const days = (now - since) / 86_400_000;
  if (c.stage === STAGE.none && days >= s.reminder_days) return "reminder";
  if (c.stage === STAGE.reminded && days >= s.offer1_days) return "offer1";
  if (c.stage === STAGE.offer1 && days >= s.offer2_days) return "offer2";
  return null;
}

/**
 * What applies on this visit when the customer holds no coupon: a gift left
 * from before the coupons, or the loyalty wash. The ladder's offers are
 * coupons now, so an expired one is really expired.
 */
export function offerOnVisit(c: Pick<Customer, "gift" | "visits">, s: Pick<Shop, "loyalty_every">): string | null {
  if (c.gift) return c.gift;
  // c.visits is the count including this visit.
  if (s.loyalty_every > 1 && c.visits > 0 && c.visits % s.loyalty_every === 0) return "غسلة مجانية (برنامج الولاء)";
  return null;
}

export function newToken(bytes = 12): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

function newCode(): string {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.randomBytes(8), (b) => abc[b % abc.length]).join("");
}

// ── The shop ────────────────────────────────────────────────────────

export async function getShop(userId: number): Promise<Shop> {
  await ensureCarwashTables();
  const r = await db.execute<Shop>(sql`SELECT * FROM carwash_shops WHERE user_id = ${userId}`);
  if (r.rows[0]) return r.rows[0].join_token ? r.rows[0] : withJoinToken(r.rows[0]);
  const name = (await db.execute<{ display_name: string | null }>(sql`SELECT display_name FROM users WHERE id = ${userId}`)).rows[0]?.display_name ?? "";
  const t = DEFAULT_TEMPLATES;
  await db.execute(sql`INSERT INTO carwash_shops (user_id, name, kiosk_token, welcome_tpl, reminder_tpl, offer1_tpl, offer2_tpl, referral_thanks_tpl)
    VALUES (${userId}, ${name}, ${newToken()}, ${t.welcome}, ${t.reminder}, ${t.offer1}, ${t.offer2}, ${t.referralThanks})
    ON CONFLICT (user_id) DO NOTHING`);
  const made = (await db.execute<Shop>(sql`SELECT * FROM carwash_shops WHERE user_id = ${userId}`)).rows[0]!;
  if (!made.join_token) return withJoinToken(made);
  return made;
}

async function withJoinToken(shop: Shop): Promise<Shop> {
  await db.execute(sql`UPDATE carwash_shops SET join_token = ${newToken(9)} WHERE user_id = ${shop.user_id} AND join_token IS NULL`);
  return (await db.execute<Shop>(sql`SELECT * FROM carwash_shops WHERE user_id = ${shop.user_id}`)).rows[0]!;
}

/** The customers' own sign-up page (the QR on the wall), by its token. */
export async function shopByJoinToken(token: string): Promise<Shop | null> {
  await ensureCarwashTables();
  if (!token || token.length > 40) return null;
  return (await db.execute<Shop>(sql`SELECT * FROM carwash_shops WHERE join_token = ${token}`)).rows[0] ?? null;
}

export async function shopByToken(token: string): Promise<Shop | null> {
  await ensureCarwashTables();
  if (!token || token.length > 40) return null;
  return (await db.execute<Shop>(sql`SELECT * FROM carwash_shops WHERE kiosk_token = ${token}`)).rows[0] ?? null;
}

const EDITABLE = ["name", "automation_on", "welcome_tpl", "reminder_tpl", "offer1_tpl", "offer2_tpl", "referral_thanks_tpl",
  "reminder_days", "offer1_days", "offer2_days", "offer1_label", "offer2_label", "loyalty_every",
  "signup_on", "signup_offer_label", "coupon_valid_days"] as const;

export async function updateShop(userId: number, patch: Record<string, unknown>): Promise<Shop> {
  const cur = await getShop(userId);
  const next: any = { ...cur };
  for (const k of EDITABLE) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (k === "automation_on" || k === "signup_on") next[k] = Boolean(v);
    else if (k.endsWith("_days") || k === "loyalty_every") {
      const n = Math.floor(Number(v));
      if (!Number.isFinite(n) || n < 0 || n > 365) throw new Error("عدد الأيام بين 0 و365");
      next[k] = n;
    } else {
      const s = String(v ?? "").trim();
      if (k.endsWith("_tpl") && (!s || s.length > 1000)) throw new Error("نص الرسالة مطلوب، وأقل من 1000 حرف");
      next[k] = s.slice(0, k.endsWith("_label") ? 80 : k === "name" ? 120 : 1000);
    }
  }
  if (!(next.reminder_days < next.offer1_days && next.offer1_days < next.offer2_days)) {
    throw new Error("الترتيب: التذكير قبل العرض الأول، والعرض الأول قبل الثاني");
  }
  await db.execute(sql`UPDATE carwash_shops SET name = ${next.name}, automation_on = ${next.automation_on},
    welcome_tpl = ${next.welcome_tpl}, reminder_tpl = ${next.reminder_tpl}, offer1_tpl = ${next.offer1_tpl},
    offer2_tpl = ${next.offer2_tpl}, referral_thanks_tpl = ${next.referral_thanks_tpl},
    reminder_days = ${next.reminder_days}, offer1_days = ${next.offer1_days}, offer2_days = ${next.offer2_days},
    offer1_label = ${next.offer1_label}, offer2_label = ${next.offer2_label}, loyalty_every = ${next.loyalty_every},
    signup_on = ${next.signup_on}, signup_offer_label = ${next.signup_offer_label},
    coupon_valid_days = ${Math.max(1, next.coupon_valid_days)},
    updated_at = now() WHERE user_id = ${userId}`);
  return getShop(userId);
}

export async function rotateKiosk(userId: number): Promise<Shop> {
  await getShop(userId);
  await db.execute(sql`UPDATE carwash_shops SET kiosk_token = ${newToken()}, updated_at = now() WHERE user_id = ${userId}`);
  return getShop(userId);
}

export async function rotateJoin(userId: number): Promise<Shop> {
  await getShop(userId);
  await db.execute(sql`UPDATE carwash_shops SET join_token = ${newToken(9)}, updated_at = now() WHERE user_id = ${userId}`);
  return getShop(userId);
}

export const kioskUrl = (s: Pick<Shop, "kiosk_token">) => `${PUBLIC_BASE}/w/${s.kiosk_token}`;
export const joinUrl = (s: Pick<Shop, "join_token">, campaign?: string) => `${PUBLIC_BASE}/w/j/${s.join_token}${campaign ? `?c=${encodeURIComponent(campaign)}` : ""}`;
export const inviteUrl = (c: Pick<Customer, "referral_code">) => `${PUBLIC_BASE}/w/r/${c.referral_code}`;

function shopName(s: Shop): string { return s.name || "مغسلتنا"; }

// ── Sending ─────────────────────────────────────────────────────────

async function log(userId: number, customerId: number | null, kind: string, status: "sent" | "failed" | "skipped", detail?: string) {
  await db.execute(sql`INSERT INTO carwash_messages (user_id, customer_id, kind, status, detail)
    VALUES (${userId}, ${customerId}, ${kind}, ${status}, ${detail?.slice(0, 500) ?? null})`).catch(() => {});
}

export type SendFn = (userId: number, phone: string, text: string, kind: "transactional" | "followup") => Promise<unknown>;
const realSend: SendFn = (userId, phone, text, kind) => sendMessage(userId, phone, text, undefined, undefined, undefined, undefined, { kind });
let sender: SendFn = realSend;
/** Tests swap the WhatsApp line for a recorder. */
export function setSender(fn: SendFn | null) { sender = fn ?? realSend; }

/** One message to one customer. Never throws: the result is logged and returned. */
async function deliver(userId: number, c: Customer, kind: string, text: string, sendKind: "transactional" | "followup"):
  Promise<"sent" | "refused" | "blocked" | "failed"> {
  try {
    if (await isBlacklisted(userId, c.phone)) { await log(userId, c.id, kind, "skipped", "طلب الإيقاف"); return "refused"; }
    await sender(userId, c.phone, text, sendKind);
    await log(userId, c.id, kind, "sent", text);
    return "sent";
  } catch (err: any) {
    const m = String(err?.message ?? err);
    if (err instanceof FirewallRefused) { await log(userId, c.id, kind, "skipped", m); return "refused"; }
    if (err instanceof FirewallBlocked) { await log(userId, c.id, kind, "skipped", m); return "blocked"; }
    await log(userId, c.id, kind, "failed", m);
    logger.warn({ userId, customerId: c.id, kind, err: m.slice(0, 160) }, "رسالة المغسلة لم تُرسل");
    return "failed";
  }
}

// ── Coupons ─────────────────────────────────────────────────────────
// personal kinds: signup, referral, offer1, offer2, campaign (a child of a
// campaign code). A campaign row itself has no customer: its code is shared,
// each claim makes a personal child, and max_uses counts the claims.

export function couponCode(prefix = ""): string {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return (prefix ? prefix + "-" : "") + Array.from(crypto.randomBytes(6), (b) => abc[b % abc.length]).join("");
}

export const fmtDay = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("ar-AE", { day: "numeric", month: "long", timeZone: "Asia/Dubai" }) : "";

/** A personal coupon for one customer, once, until the shop's validity runs out. */
export async function issueCoupon(shop: Shop, customerId: number, kind: string, title: string, parentId: number | null = null): Promise<Coupon> {
  const days = Math.max(1, shop.coupon_valid_days || 14);
  for (let i = 0; i < 5; i++) {
    const code = couponCode();
    const r = await db.execute<Coupon>(sql`INSERT INTO carwash_coupons (user_id, code, title, kind, customer_id, parent_id, max_uses, expires_at)
      VALUES (${shop.user_id}, ${code}, ${title.slice(0, 80)}, ${kind}, ${customerId}, ${parentId}, 1, now() + ${`${days} days`}::interval)
      ON CONFLICT (user_id, code) DO NOTHING RETURNING *`);
    if (r.rows[0]) return r.rows[0];
  }
  throw new Error("تعذّر إنشاء كود");
}

/** The coupon the seller should apply now: the customer's, alive, the one that ends first. */
export async function bestCoupon(userId: number, customerId: number): Promise<Coupon | null> {
  return (await db.execute<Coupon>(sql`SELECT * FROM carwash_coupons WHERE user_id = ${userId} AND customer_id = ${customerId}
    AND active AND used_count < max_uses AND (expires_at IS NULL OR expires_at > now())
    ORDER BY expires_at ASC NULLS LAST, id ASC LIMIT 1`)).rows[0] ?? null;
}

async function redeem(c: Coupon, customerId: number, visitId: number | null) {
  await db.execute(sql`UPDATE carwash_coupons SET used_count = used_count + 1 WHERE id = ${c.id}`);
  await db.execute(sql`INSERT INTO carwash_coupon_uses (coupon_id, customer_id, visit_id) VALUES (${c.id}, ${customerId}, ${visitId})`);
}

const CAMPAIGN_CODE = /^[A-Z0-9][A-Z0-9-]{2,19}$/;

/** A shared code the owner hands out (a poster, a post): each claim is a personal coupon. */
export async function createCampaign(userId: number, input: { code?: string; title?: string; maxUses?: number; days?: number }): Promise<Coupon> {
  await getShop(userId);
  const code = String(input.code ?? "").trim().toUpperCase();
  const title = String(input.title ?? "").trim();
  if (!CAMPAIGN_CODE.test(code)) throw new Error("الكود من 3 إلى 20 حرفاً إنجليزياً أو رقماً، مثل EID30");
  if (!title) throw new Error("اكتب ما يحصل عليه الزبون، مثل: خصم 30% على الغسيل الكامل");
  const maxUses = Math.floor(Number(input.maxUses ?? 100));
  const days = Math.floor(Number(input.days ?? 30));
  if (!(maxUses >= 1 && maxUses <= 100000)) throw new Error("عدد المستفيدين بين 1 و100000");
  if (!(days >= 1 && days <= 365)) throw new Error("المدة بين 1 و365 يوماً");
  const r = await db.execute<Coupon>(sql`INSERT INTO carwash_coupons (user_id, code, title, kind, max_uses, expires_at)
    VALUES (${userId}, ${code}, ${title.slice(0, 80)}, 'campaign', ${maxUses}, now() + ${`${days} days`}::interval)
    ON CONFLICT (user_id, code) DO NOTHING RETURNING *`);
  if (!r.rows[0]) throw new Error("هذا الكود مستعمل من قبل");
  return r.rows[0];
}

export async function setCouponActive(userId: number, id: number, active: boolean) {
  await db.execute(sql`UPDATE carwash_coupons SET active = ${active} WHERE id = ${id} AND user_id = ${userId}`);
}

async function campaignFor(userId: number, code: string): Promise<Coupon | null> {
  const c = String(code ?? "").trim().toUpperCase();
  if (!CAMPAIGN_CODE.test(c)) return null;
  return (await db.execute<Coupon>(sql`SELECT * FROM carwash_coupons WHERE user_id = ${userId} AND code = ${c} AND kind = 'campaign'
    AND customer_id IS NULL AND active AND used_count < max_uses AND (expires_at IS NULL OR expires_at > now())`)).rows[0] ?? null;
}

// ── The front desk ──────────────────────────────────────────────────

export type CheckinResult = { customer: Customer; isNew: boolean; offer: string | null; welcomeQueued: boolean };

/** Saves the customer and the visit, says what offer applies, and sends the welcome in the background. */
export async function checkIn(shop: Shop, input: { name?: string; phone: string; plate?: string }): Promise<CheckinResult> {
  const phone = cleanPhone(input.phone);
  if (!phone) throw new Error("رقم الهاتف غير صحيح");
  const name = String(input.name ?? "").trim().slice(0, 120);
  const plate = cleanPlate(input.plate ?? "");
  const userId = shop.user_id;

  const prev = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE user_id = ${userId} AND phone = ${phone}`)).rows[0];
  let c: Customer;
  if (prev) {
    c = (await db.execute<Customer>(sql`UPDATE carwash_customers SET
        name = CASE WHEN ${name} <> '' THEN ${name} ELSE name END,
        plate = CASE WHEN ${plate} <> '' THEN ${plate} ELSE plate END,
        visits = visits + 1, last_visit_at = now(), first_visit_at = coalesce(first_visit_at, now())
      WHERE id = ${prev.id} RETURNING *`)).rows[0]!;
  } else {
    c = (await db.execute<Customer>(sql`INSERT INTO carwash_customers (user_id, name, phone, plate, visits, first_visit_at, last_visit_at, referral_code, source)
      VALUES (${userId}, ${name}, ${phone}, ${plate}, 1, now(), now(), ${newCode()}, 'kiosk') RETURNING *`)).rows[0]!;
  }

  // A live coupon first (applied and spent now), else a gift from before the coupons, else the loyalty wash.
  const coupon = await bestCoupon(userId, c.id);
  const offer = coupon ? `${coupon.title} — كود ${coupon.code}` : offerOnVisit({ gift: c.gift, visits: c.visits }, shop);
  const visit = (await db.execute<{ id: number }>(sql`INSERT INTO carwash_visits (user_id, customer_id, plate, offer)
    VALUES (${userId}, ${c.id}, ${c.plate}, ${offer}) RETURNING id`)).rows[0]!;
  if (coupon) await redeem(coupon, c.id, visit.id);
  const wasStopped = c.stage === STAGE.stopped;
  c = (await db.execute<Customer>(sql`UPDATE carwash_customers SET stage = ${wasStopped ? STAGE.stopped : STAGE.none}, gift = NULL
    WHERE id = ${c.id} RETURNING *`)).rows[0]!;

  const welcome = fill(shop.welcome_tpl, { name: c.name || "عميلنا العزيز", plate: c.plate, shop: shopName(shop), visits: c.visits, link: inviteUrl(c) });
  void deliver(userId, c, "welcome", welcome, "transactional");

  // The friend who sent them: thanked once, with a gift waiting for their next visit.
  if (c.referred_by && !c.referral_rewarded && c.visits === 1) void rewardReferrer(shop, c);

  return { customer: c, isNew: !prev, offer, welcomeQueued: true };
}

async function rewardReferrer(shop: Shop, friend: Customer) {
  const ref = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE id = ${friend.referred_by} AND user_id = ${shop.user_id}`)).rows[0];
  await db.execute(sql`UPDATE carwash_customers SET referral_rewarded = true WHERE id = ${friend.id}`);
  if (!ref) return;
  const cp = await issueCoupon(shop, ref.id, "referral", shop.offer1_label);
  const text = fill(shop.referral_thanks_tpl, { name: ref.name || "عميلنا العزيز", friend: friend.name || "صديقك", offer: shop.offer1_label, shop: shopName(shop), plate: ref.plate, code: cp.code, expires: fmtDay(cp.expires_at) });
  await deliver(shop.user_id, ref, "referral_thanks", text + STOP_LINE, "followup");
}

/** A friend signs up from an invite link: saved, welcomed, a first-visit gift waiting. */
export async function joinByInvite(code: string, input: { name?: string; phone: string; plate?: string }): Promise<{ shop: Shop; customer: Customer; already: boolean }> {
  await ensureCarwashTables();
  const ref = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE referral_code = ${String(code).slice(0, 16)}`)).rows[0];
  if (!ref) throw new Error("رابط الدعوة غير صحيح");
  const shop = await getShop(ref.user_id);
  const phone = cleanPhone(input.phone);
  if (!phone) throw new Error("رقم الهاتف غير صحيح");
  if (phone === ref.phone) throw new Error("هذا رابطك أنت — أرسله لأصدقائك");
  const existing = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE user_id = ${ref.user_id} AND phone = ${phone}`)).rows[0];
  if (existing) return { shop, customer: existing, already: true };
  const name = String(input.name ?? "").trim().slice(0, 120);
  const plate = cleanPlate(input.plate ?? "");
  const c = (await db.execute<Customer>(sql`INSERT INTO carwash_customers (user_id, name, phone, plate, referral_code, referred_by, source)
    VALUES (${ref.user_id}, ${name}, ${phone}, ${plate}, ${newCode()}, ${ref.id}, 'referral') RETURNING *`)).rows[0]!;
  const cp = await issueCoupon(shop, c.id, "referral", shop.offer1_label);
  const text = fill(DEFAULT_TEMPLATES.referralWelcome, { name: c.name || "عميلنا العزيز", friend: ref.name || "صديقك", shop: shopName(shop), offer: shop.offer1_label, plate: c.plate, code: cp.code, expires: fmtDay(cp.expires_at) });
  void deliver(ref.user_id, c, "referral_welcome", text, "transactional");
  return { shop, customer: c, already: false };
}

export async function inviteInfo(code: string): Promise<{ shop: string; friend: string; offer: string } | null> {
  await ensureCarwashTables();
  const r = (await db.execute<{ shop: string; friend: string; offer: string }>(sql`SELECT s.name AS shop, c.name AS friend, s.offer1_label AS offer
    FROM carwash_customers c JOIN carwash_shops s ON s.user_id = c.user_id WHERE c.referral_code = ${String(code).slice(0, 16)}`)).rows[0];
  return r ? { shop: r.shop || "مغسلتنا", friend: (r.friend || "").split(" ")[0] || "صديقك", offer: r.offer } : null;
}

/**
 * A customer signs up alone from the QR at the wash (optionally from a
 * campaign link ?c=CODE): saved, and given the campaign's coupon or the
 * sign-up discount. Someone already on the books gets nothing new.
 */
export async function joinBySignup(token: string, input: { name?: string; phone: string; plate?: string; campaign?: string }):
  Promise<{ shop: Shop; customer: Customer; already: boolean; coupon: Coupon | null }> {
  const shop = await shopByJoinToken(token);
  if (!shop) throw new Error("الرابط غير صحيح");
  if (!shop.signup_on) throw new Error("التسجيل متوقف حالياً");
  const phone = cleanPhone(input.phone);
  if (!phone) throw new Error("رقم الهاتف غير صحيح");
  const existing = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE user_id = ${shop.user_id} AND phone = ${phone}`)).rows[0];
  if (existing) return { shop, customer: existing, already: true, coupon: null };
  const name = String(input.name ?? "").trim().slice(0, 120);
  const plate = cleanPlate(input.plate ?? "");
  const camp = input.campaign ? await campaignFor(shop.user_id, input.campaign) : null;
  const c = (await db.execute<Customer>(sql`INSERT INTO carwash_customers (user_id, name, phone, plate, referral_code, source)
    VALUES (${shop.user_id}, ${name}, ${phone}, ${plate}, ${newCode()}, ${camp ? "campaign" : "qr"}) RETURNING *`)).rows[0]!;
  let cp: Coupon;
  if (camp) {
    const claimed = (await db.execute(sql`UPDATE carwash_coupons SET used_count = used_count + 1 WHERE id = ${camp.id} AND used_count < max_uses RETURNING id`)).rows.length > 0;
    cp = claimed ? await issueCoupon(shop, c.id, "campaign", camp.title, camp.id) : await issueCoupon(shop, c.id, "signup", shop.signup_offer_label);
  } else {
    cp = await issueCoupon(shop, c.id, "signup", shop.signup_offer_label);
  }
  const text = fill(DEFAULT_TEMPLATES.signupWelcome, { name: c.name || "عميلنا العزيز", shop: shopName(shop), offer: cp.title, code: cp.code, expires: fmtDay(cp.expires_at), plate: c.plate });
  void deliver(shop.user_id, c, "signup_welcome", text, "transactional");
  return { shop, customer: c, already: false, coupon: cp };
}

/** The text of a welcome, rebuilt for a second try (the coupon it carried is the same one). */
async function welcomeText(shop: Shop, c: Customer, kind: string): Promise<string | null> {
  if (kind === "welcome") {
    return fill(shop.welcome_tpl, { name: c.name || "عميلنا العزيز", plate: c.plate, shop: shopName(shop), visits: c.visits, link: inviteUrl(c) });
  }
  const kinds = kind === "signup_welcome" ? ["signup", "campaign"] : ["referral"];
  const cp = (await db.execute<Coupon>(sql`SELECT * FROM carwash_coupons WHERE customer_id = ${c.id}
    AND kind IN (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)}) ORDER BY id ASC LIMIT 1`)).rows[0];
  if (!cp) return null;
  if (kind === "signup_welcome") {
    return fill(DEFAULT_TEMPLATES.signupWelcome, { name: c.name || "عميلنا العزيز", shop: shopName(shop), offer: cp.title, code: cp.code, expires: fmtDay(cp.expires_at), plate: c.plate });
  }
  const ref = c.referred_by ? (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE id = ${c.referred_by}`)).rows[0] : null;
  return fill(DEFAULT_TEMPLATES.referralWelcome, { name: c.name || "عميلنا العزيز", friend: ref?.name || "صديقك", shop: shopName(shop), offer: cp.title, plate: c.plate, code: cp.code, expires: fmtDay(cp.expires_at) });
}

// ── The ladder ──────────────────────────────────────────────────────

const PER_SHOP_PER_TICK = 5;
let running = false;

/** One pass over every wash with the automation on. Returns how many messages went out. */
export async function runLadder(now = Date.now(), opts: { ignoreHours?: boolean; ignoreConnection?: boolean; userId?: number } = {}): Promise<number> {
  if (running) return 0;
  running = true;
  let sent = 0;
  try {
    if (!(await ensureCarwashTables())) return 0;
    if (!opts.ignoreHours && !isWithinSendingHours(new Date(now))) return 0;
    const shops = (await db.execute<Shop>(opts.userId
      ? sql`SELECT * FROM carwash_shops WHERE automation_on AND user_id = ${opts.userId}`
      : sql`SELECT * FROM carwash_shops WHERE automation_on`)).rows;
    for (const shop of shops) {
      if (!opts.ignoreConnection && !(getStatus(shop.user_id) as { connected?: boolean })?.connected) continue;
      // A welcome that failed (WhatsApp was down at that moment) goes again within the day,
      // with the same coupon: the desk welcome, the QR sign-up's and the invited friend's.
      const missed = (await db.execute<{ customer_id: number; kind: string }>(sql`SELECT m.customer_id, m.kind FROM carwash_messages m
          WHERE m.user_id = ${shop.user_id} AND m.kind IN ('welcome', 'signup_welcome', 'referral_welcome') AND m.status = 'failed'
            AND m.at > now() - interval '24 hours' AND m.customer_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM carwash_messages x WHERE x.customer_id = m.customer_id AND x.kind = m.kind
              AND x.status IN ('sent', 'skipped') AND x.at >= m.at)
          GROUP BY m.customer_id, m.kind HAVING count(*) < 4
          ORDER BY min(m.at) ASC LIMIT ${PER_SHOP_PER_TICK}`)).rows;
      for (const mm of missed) {
        const c = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE id = ${mm.customer_id}`)).rows[0];
        if (!c) continue;
        const text = await welcomeText(shop, c, mm.kind);
        if (text && (await deliver(shop.user_id, c, mm.kind, text, "transactional")) === "sent") sent++;
      }
      const due = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE user_id = ${shop.user_id}
          AND stage IN (0, 1, 2) ORDER BY coalesce(last_visit_at, created_at) ASC LIMIT 200`)).rows
        .map((c) => ({ c, step: dueStep(c, shop, now) }))
        .filter((x) => x.step)
        .slice(0, PER_SHOP_PER_TICK);
      for (const { c, step } of due) {
        const tpl = step === "reminder" ? shop.reminder_tpl : step === "offer1" ? shop.offer1_tpl : shop.offer2_tpl;
        const offer = step === "offer1" ? shop.offer1_label : step === "offer2" ? shop.offer2_label : "";
        // The offer is a personal code, made once per step (a failed send reuses it next time).
        let cp: Coupon | null = null;
        if (step !== "reminder") {
          cp = (await db.execute<Coupon>(sql`SELECT * FROM carwash_coupons WHERE customer_id = ${c.id} AND kind = ${step}
            AND used_count = 0 AND created_at > coalesce(${c.last_visit_at}::timestamptz, ${c.created_at}::timestamptz) ORDER BY id DESC LIMIT 1`)).rows[0]
            ?? await issueCoupon(shop, c.id, step!, offer);
          // The bigger offer replaces the smaller one still unused, so the desk applies the 50%, not the 20%.
          if (step === "offer2") await db.execute(sql`UPDATE carwash_coupons SET active = false
            WHERE customer_id = ${c.id} AND kind = 'offer1' AND used_count = 0 AND id <> ${cp.id}`);
        }
        const text = fill(tpl, { name: c.name || "عميلنا العزيز", plate: c.plate, shop: shopName(shop), link: inviteUrl(c), visits: c.visits, offer,
          code: cp?.code ?? "", expires: fmtDay(cp?.expires_at) }) + STOP_LINE;
        const r = await deliver(shop.user_id, c, step!, text, "followup");
        if (r === "sent") {
          const next = step === "reminder" ? STAGE.reminded : step === "offer1" ? STAGE.offer1 : STAGE.offer2;
          await db.execute(sql`UPDATE carwash_customers SET stage = ${next} WHERE id = ${c.id}`);
          sent++;
        } else if (r === "refused") {
          await db.execute(sql`UPDATE carwash_customers SET stage = ${STAGE.stopped} WHERE id = ${c.id}`);
        } else if (r === "blocked") {
          break; // the number's budget or hours: this wash waits for the next pass
        } else {
          const fails = Number((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM carwash_messages
            WHERE customer_id = ${c.id} AND kind = ${step} AND status = 'failed' AND at > now() - interval '7 days'`)).rows[0]?.n ?? 0);
          if (fails >= 3) await db.execute(sql`UPDATE carwash_customers SET stage = ${STAGE.stopped} WHERE id = ${c.id}`);
        }
      }
    }
  } catch (err: any) {
    logger.warn({ err: String(err?.message ?? err).slice(0, 200) }, "حلقة متابعة المغسلة تعثّرت");
  } finally {
    running = false;
  }
  return sent;
}

export function startCarwashLoop(): void {
  const tick = () => { void runLadder(); };
  setTimeout(tick, 60_000).unref?.();
  setInterval(tick, 10 * 60_000).unref?.();
}

// ── What the owner sees ─────────────────────────────────────────────

export async function stats(userId: number) {
  await getShop(userId);
  const r = (await db.execute<any>(sql`SELECT
      (SELECT count(*)::int FROM carwash_customers WHERE user_id = ${userId}) AS customers,
      (SELECT count(*)::int FROM carwash_visits WHERE user_id = ${userId} AND at > date_trunc('day', now() AT TIME ZONE 'Asia/Dubai') AT TIME ZONE 'Asia/Dubai') AS visits_today,
      (SELECT count(*)::int FROM carwash_visits WHERE user_id = ${userId} AND at > now() - interval '30 days') AS visits_30d,
      (SELECT count(*)::int FROM carwash_customers WHERE user_id = ${userId} AND visits > 1) AS returning,
      (SELECT count(*)::int FROM carwash_customers WHERE user_id = ${userId} AND source = 'referral') AS referrals,
      (SELECT count(*)::int FROM carwash_messages WHERE user_id = ${userId} AND status = 'sent' AND at > now() - interval '30 days') AS sent_30d,
      (SELECT count(*)::int FROM carwash_visits WHERE user_id = ${userId} AND offer IS NOT NULL AND at > now() - interval '30 days') AS offers_used_30d,
      (SELECT count(*)::int FROM carwash_customers WHERE user_id = ${userId} AND source IN ('qr', 'campaign')) AS self_signups,
      (SELECT count(*)::int FROM carwash_coupons WHERE user_id = ${userId} AND customer_id IS NOT NULL AND active AND used_count < max_uses AND (expires_at IS NULL OR expires_at > now())) AS coupons_live`)).rows[0];
  return r;
}
