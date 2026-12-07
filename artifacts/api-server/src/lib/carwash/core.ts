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
    "أهلاً {name} 🌟\nحيّاك الله في {shop}، سعداء بخدمتك اليوم.\nسيارتك ({plate}) بين أيدٍ أمينة، ونتمنى أن تعجبك النتيجة.\n\nهذه زيارتك رقم {visits} عندنا 💙\n💳 بطاقة الولاء: {card}",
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
    "أهلاً {name} 🌟\nشكراً لتسجيلك في {shop}.\nهديتك: {offer}\nكودك: {code} — صالح حتى {expires}.\nأعطِ الاستقبال رقم هاتفك عند وصولك ويُطبَّق الخصم تلقائياً.\n\n💳 بطاقة الولاء: {card}",
  card:
    "{name}، هذه بطاقة الولاء الخاصة بك في {shop} 💳\n{card}\nاحفظها: فيها نجومك وكوبوناتك ومستواك.",
  referralProgress:
    "{name}، صديقك {friend} وصل وغسل سيارته عندنا من رابطك ✅\nأصدقاؤك الذين وصلوا: {count} من {goal} — باقي {left} وتأخذ {reward} 🎁\nرابطك: {link}",
  referralReward:
    "مبروك {name} 🎉\nوصل {goal} من أصدقائك إلى {shop} من رابطك، ولك {reward} هدية منّا.\nكودك: {code} — صالح حتى {expires}.\nأعطِ الاستقبال رقم هاتفك ويُطبَّق مباشرة.\nكمّل: كل {goal} أصدقاء يغسلون عندنا = {reward} جديدة.\nرابطك: {link}",
  rewardReminder:
    "{name}، لا تنسَ هديتك 🎁\n{offer} في {shop} بانتظارك.\nكودك: {code} — ينتهي {expires}.",
};

export type Shop = {
  user_id: number; name: string; kiosk_token: string; automation_on: boolean; map_url?: string;
  welcome_tpl: string; reminder_tpl: string; offer1_tpl: string; offer2_tpl: string; referral_thanks_tpl: string;
  reminder_days: number; offer1_days: number; offer2_days: number;
  offer1_label: string; offer2_label: string; loyalty_every: number;
  join_token: string | null; signup_on: boolean; signup_offer_label: string; coupon_valid_days: number;
  loyalty_reward_label: string; loyalty_reward_days: number; double_stamp_dow: number;
  followup_dow?: number; referral_goal?: number;
  tiers_on: boolean; tier_silver: number; tier_gold: number; tier_vip: number;
  tier_silver_perk: string; tier_gold_perk: string; tier_vip_perk: string;
};

export type Coupon = {
  id: number; user_id: number; code: string; title: string; kind: string; customer_id: number | null; parent_id: number | null;
  max_uses: number; used_count: number; expires_at: Date | string | null; active: boolean; created_at: Date | string;
};

export type Customer = {
  id: number; user_id: number; name: string; phone: string; plate: string; visits: number;
  first_visit_at: Date | string | null; last_visit_at: Date | string | null; stage: number; referral_code: string;
  referred_by: number | null; referral_rewarded: boolean; gift: string | null; source: string; created_at: Date | string;
  stamps: number; rewards_earned: number; card_token: string | null;
};

// ── Pure parts ──────────────────────────────────────────────────────

/** {name} {plate} {shop} {link} {visits} {offer} {friend}, and their Arabic spellings. */
export function fill(tpl: string, v: Record<string, string | number | null | undefined>): string {
  const alias: Record<string, string> = { البطاقة: "card", الاسم: "name", اللوحة: "plate", المغسلة: "shop", الرابط: "link", الزيارات: "visits", العرض: "offer", الصديق: "friend", الكود: "code", الصلاحية: "expires" };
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
  // Weekly (owner, 2026-12-06): one step on the chosen day each week; the ladder's
  // rest window keeps it to one step a week.
  const dow = (s as { followup_dow?: number }).followup_dow ?? -1;
  if (dow >= 0) {
    if (dubaiDow(now) !== dow) return null;
    if (c.stage === STAGE.none) return days >= s.reminder_days ? "reminder" : null;
    if (c.stage === STAGE.reminded) return "offer1";
    if (c.stage === STAGE.offer1) return "offer2";
    return null;
  }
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
export function offerOnVisit(c: Pick<Customer, "gift" | "visits">, _s?: unknown): string | null {
  // The loyalty wash is a coupon now (see stampVisit), so it shows up as one.
  return c.gift || null;
}

// ── Loyalty: stamps, tiers, the double-stamp day ────────────────────

/** Paid washes that fill a card: «every 5th free» means 4 stamps, then the reward. 0 = no card. */
export const stampsNeeded = (s: Pick<Shop, "loyalty_every">) => (s.loyalty_every > 1 ? s.loyalty_every - 1 : 0);

export type TierKey = "member" | "silver" | "gold" | "vip";
export const TIER_AR: Record<TierKey, string> = { member: "عضو", silver: "فضي", gold: "ذهبي", vip: "VIP" };

/** The member tier by total visits, with its standing perk and how far the next one is. */
export function tierOf(visits: number, s: Pick<Shop, "tiers_on" | "tier_silver" | "tier_gold" | "tier_vip" | "tier_silver_perk" | "tier_gold_perk" | "tier_vip_perk">):
  { key: TierKey; label: string; perk: string | null; next: { key: TierKey; label: string; at: number; left: number } | null } {
  if (!s.tiers_on) return { key: "member", label: TIER_AR.member, perk: null, next: null };
  const ladder: Array<[TierKey, number, string | null]> = [
    ["member", 0, null], ["silver", s.tier_silver, s.tier_silver_perk], ["gold", s.tier_gold, s.tier_gold_perk], ["vip", s.tier_vip, s.tier_vip_perk],
  ];
  let i = 0;
  for (let k = 1; k < ladder.length; k++) if (visits >= ladder[k]![1]) i = k;
  const [key, , perk] = ladder[i]!;
  const nx = ladder[i + 1];
  return { key, label: TIER_AR[key], perk: perk || null,
    next: nx ? { key: nx[0], label: TIER_AR[nx[0]], at: nx[1], left: Math.max(0, nx[1] - visits) } : null };
}

/** The weekday in Dubai, 0 = Sunday. */
export const dubaiDow = (now = Date.now()) => new Date(now + 4 * 3_600_000).getUTCDay();
export const DOW_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

export const cardUrl = (c: Pick<Customer, "card_token">) => `${PUBLIC_BASE}/w/c/${c.card_token}`;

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
  "signup_on", "signup_offer_label", "coupon_valid_days",
  "loyalty_reward_label", "loyalty_reward_days", "double_stamp_dow", "tiers_on", "tier_silver", "tier_gold", "tier_vip",
  "tier_silver_perk", "tier_gold_perk", "tier_vip_perk", "map_url", "followup_dow", "referral_goal"] as const;

export async function updateShop(userId: number, patch: Record<string, unknown>): Promise<Shop> {
  const cur = await getShop(userId);
  const next: any = { ...cur };
  for (const k of EDITABLE) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (k === "automation_on" || k === "signup_on" || k === "tiers_on") next[k] = Boolean(v);
    else if (k === "followup_dow") {
      const n = Math.floor(Number(v));
      if (!(n >= -1 && n <= 6)) throw new Error("يوم المتابعة الأسبوعية غير صحيح");
      next[k] = n;
    } else if (k === "referral_goal") {
      const n = Math.floor(Number(v));
      if (!(n >= 0 && n <= 50)) throw new Error("عدد الأصدقاء للهدية بين 0 و50");
      next[k] = n;
    } else if (k === "double_stamp_dow") {
      const n = Math.floor(Number(v));
      if (!(n >= -1 && n <= 6)) throw new Error("يوم النجمتين غير صحيح");
      next[k] = n;
    } else if (k.endsWith("_days") || k === "loyalty_every" || /^tier_(silver|gold|vip)$/.test(k)) {
      const n = Math.floor(Number(v));
      if (!Number.isFinite(n) || n < 0 || n > 365) throw new Error("عدد الأيام بين 0 و365");
      next[k] = n;
    } else if (k === "map_url") {
      const s = String(v ?? "").trim();
      if (s && !/^https:\/\/\S+$/.test(s)) throw new Error("رابط الموقع يبدأ بـ https://");
      next[k] = s.slice(0, 500);
    } else {
      const s = String(v ?? "").trim();
      if (k.endsWith("_tpl") && (!s || s.length > 1000)) throw new Error("نص الرسالة مطلوب، وأقل من 1000 حرف");
      if (k.endsWith("_label") && !s) throw new Error("اكتب نص العرض");
      next[k] = s.slice(0, k.endsWith("_label") || k.endsWith("_perk") ? 80 : k === "name" ? 120 : 1000);
    }
  }
  if (!(next.reminder_days < next.offer1_days && next.offer1_days < next.offer2_days)) {
    throw new Error("الترتيب: التذكير قبل العرض الأول، والعرض الأول قبل الثاني");
  }
  if (next.loyalty_every === 1 || next.loyalty_every > 50) throw new Error("الغسلة المجانية كل 2 إلى 50 غسلة (أو 0 لإيقاف البطاقة)");
  if (!(next.tier_silver >= 1 && next.tier_silver < next.tier_gold && next.tier_gold < next.tier_vip)) {
    throw new Error("المستويات بالترتيب: الفضي قبل الذهبي، والذهبي قبل VIP");
  }
  await db.execute(sql`UPDATE carwash_shops SET name = ${next.name}, automation_on = ${next.automation_on},
    welcome_tpl = ${next.welcome_tpl}, reminder_tpl = ${next.reminder_tpl}, offer1_tpl = ${next.offer1_tpl},
    offer2_tpl = ${next.offer2_tpl}, referral_thanks_tpl = ${next.referral_thanks_tpl},
    reminder_days = ${next.reminder_days}, offer1_days = ${next.offer1_days}, offer2_days = ${next.offer2_days},
    offer1_label = ${next.offer1_label}, offer2_label = ${next.offer2_label}, loyalty_every = ${next.loyalty_every},
    signup_on = ${next.signup_on}, signup_offer_label = ${next.signup_offer_label},
    coupon_valid_days = ${Math.max(1, next.coupon_valid_days)},
    loyalty_reward_label = ${next.loyalty_reward_label}, loyalty_reward_days = ${Math.max(1, next.loyalty_reward_days)},
    double_stamp_dow = ${next.double_stamp_dow}, tiers_on = ${next.tiers_on},
    tier_silver = ${next.tier_silver}, tier_gold = ${next.tier_gold}, tier_vip = ${next.tier_vip},
    tier_silver_perk = ${next.tier_silver_perk}, tier_gold_perk = ${next.tier_gold_perk}, tier_vip_perk = ${next.tier_vip_perk},
    map_url = ${next.map_url ?? ""}, followup_dow = ${next.followup_dow ?? -1}, referral_goal = ${next.referral_goal ?? 0},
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

const ORDINAL_F: Record<number, string> = { 2: "الثانية", 3: "الثالثة", 4: "الرابعة", 5: "الخامسة", 6: "السادسة", 7: "السابعة", 8: "الثامنة", 9: "التاسعة", 10: "العاشرة" };
/** «4 غسلات والخامسة مجاناً». Pure. */
export function loyaltyRule(every: number): string | null {
  if (!(every > 1)) return null;
  const paid = every - 1, nth = ORDINAL_F[every];
  return nth ? `${paid} ${paid >= 3 && paid <= 10 ? "غسلات" : "غسلة"} و${nth} مجاناً` : `كل ${paid} غسلة، الغسلة ${every} مجاناً`;
}

/**
 * The lines every message carries (owner, 2026-12-03): the customer's loyalty card
 * with its rule, and the wash's fixed map link — each added once, before the stop
 * line, only when the text does not already hold it. Pure.
 */
/** Owner, 2026-12-06: once per customer, ask them to save the number (links open, fewer reports). */
export const saveLine = (shopName: string) => `📲 احفظ رقمنا باسم «${shopName}» عشان توصلك العروض وتفتح الروابط مباشرة.`;

export function withFooter(text: string, shop: Pick<Shop, "map_url" | "loyalty_every">, c: Pick<Customer, "card_token">, save?: string): string {
  const stopAt = text.lastIndexOf(STOP_LINE.trim());
  let body = stopAt >= 0 ? text.slice(0, stopAt).trimEnd() : text.trimEnd();
  const tail = stopAt >= 0 ? STOP_LINE : "";
  const lines: string[] = [];
  if (save && !body.includes(save)) lines.push(save);
  const rule = loyaltyRule(shop.loyalty_every);
  if (rule && c.card_token) {
    const card = cardUrl(c);
    if (!body.includes(card)) lines.push(`💳 بطاقة الولاء (${rule}): ${card}`);
    else body = body.replace(/💳 بطاقة الولاء:/, `💳 بطاقة الولاء (${rule}):`);
  }
  const map = (shop.map_url ?? "").trim();
  if (map && !body.includes(map)) lines.push(`📍 موقعنا: ${map}`);
  return lines.length ? `${body}\n\n${lines.join("\n")}${tail}` : `${body}${tail}`;
}

// ── The number's pace (owner, 2026-12-06) ───────────────────────────
// Never more than two messages in any eight minutes from one wash's number, and
// a random gap between any two, so the sends look like a person, not a burst.
// Every message waits its turn here: welcomes, follow-ups, broadcasts, cards.
// The window is read from the log, so a restart does not reset it.
const turn = new Map<number, Promise<unknown>>();
const nextAt = new Map<number, number>();
const randGap = () => { const [lo, hi] = pacing.gapMs; return lo + Math.random() * Math.max(0, hi - lo); };

// ── Warm-up and the day's cap (owner, 2026-12-07: «حماية عالية») ─────
// After WhatsApp logs the number out and it is linked again, no marketing for
// the first hours, then a small daily cap that grows day by day. Welcomes to a
// customer standing at the desk are not marketing and are only paced.
const MARKETING_KINDS_SQL = sql`kind NOT IN ('welcome', 'signup_welcome', 'referral_welcome', 'card', 'referral_progress', 'referral_reward')`;

/** When the current link began: the first «connected» after the last logout. Null if unknown. */
export async function linkedSince(userId: number): Promise<number | null> {
  try {
    const r = (await db.execute<{ at: string | null }>(sql`SELECT min(created_at) AS at FROM wa_session_events
      WHERE user_id = ${userId} AND event = 'connected' AND created_at > coalesce((SELECT max(created_at) FROM wa_session_events
        WHERE user_id = ${userId} AND (detail LIKE 'loggedOut%' OR event = 'auto_repair')), 'epoch'::timestamptz)`)).rows[0];
    return r?.at ? new Date(r.at).getTime() : null;
  } catch { return null; }
}

/** Marketing may go now: past the warm-up, and under today's cap for this link's age. */
export async function marketingAllowed(userId: number, now = Date.now()): Promise<boolean> {
  const since = await linkedSince(userId);
  if (since !== null && pacing.warmupMs > 0 && now - since < pacing.warmupMs) return false;
  const age = since === null ? pacing.dailyCaps.length - 1 : Math.floor((now - since) / 86_400_000);
  const cap = pacing.dailyCaps[Math.min(Math.max(age, 0), pacing.dailyCaps.length - 1)]!;
  const today = Number((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM carwash_messages WHERE user_id = ${userId}
    AND status = 'sent' AND ${MARKETING_KINDS_SQL}
    AND at > date_trunc('day', to_timestamp(${now / 1000}) AT TIME ZONE 'Asia/Dubai') AT TIME ZONE 'Asia/Dubai'`)).rows[0]?.n ?? 0);
  return today < cap;
}

/** How long this number must wait before its next message (0 = now). */
export async function waitFor(userId: number, now = Date.now()): Promise<number> {
  const n = Math.max(1, pacing.maxPerWindow);
  const last = (await db.execute<{ at: string }>(sql`SELECT at FROM carwash_messages WHERE user_id = ${userId} AND status = 'sent'
    ORDER BY at DESC LIMIT ${n}`)).rows.map((r) => new Date(r.at).getTime());
  let w = 0;
  if (pacing.windowMs > 0 && last.length >= n) w = Math.max(w, last[n - 1]! + pacing.windowMs - now);
  // The random gap chosen at the last send; never shorter than the minimum, even after a restart.
  const gapEnd = Math.max(nextAt.get(userId) ?? 0, last[0] ? last[0] + pacing.gapMs[0] : 0);
  w = Math.max(w, gapEnd - now);
  return Math.max(0, Math.ceil(w));
}

function inTurn<T>(userId: number, fn: () => Promise<T>): Promise<T> {
  const prev = turn.get(userId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  turn.set(userId, run.catch(() => undefined));
  return run;
}

/** One message to one customer. Never throws: the result is logged and returned.
 *  `wait: false` (a button someone is waiting on) gives «blocked» instead of queueing. */
function deliver(userId: number, c: Customer, kind: string, raw: string, sendKind: "transactional" | "followup", opts: { wait?: boolean } = {}):
  Promise<"sent" | "refused" | "blocked" | "failed"> {
  return inTurn(userId, async () => {
    // Marketing waits out the warm-up after a (re)link and stays under the day's cap.
    if (sendKind === "followup" && !(await marketingAllowed(userId))) return "blocked" as const;
    for (;;) {
      const w = await waitFor(userId);
      if (!w) break;
      if (opts.wait === false) return "blocked" as const;
      await new Promise((r) => setTimeout(r, Math.min(w, 60_000)));
    }
    const r = await deliverNow(userId, c, kind, raw, sendKind);
    if (r === "sent") nextAt.set(userId, Date.now() + randGap());
    return r;
  });
}

async function deliverNow(userId: number, c: Customer, kind: string, raw: string, sendKind: "transactional" | "followup"):
  Promise<"sent" | "refused" | "blocked" | "failed"> {
  try {
    if (await isBlacklisted(userId, c.phone)) { await log(userId, c.id, kind, "skipped", "طلب الإيقاف"); return "refused"; }
    const shop = await getShop(userId);
    const asked = (await db.execute(sql`SELECT 1 FROM carwash_messages WHERE customer_id = ${c.id} AND status = 'sent'
      AND detail LIKE ${"%احفظ رقمنا%"} LIMIT 1`)).rows.length > 0;
    const text = withFooter(raw, shop, c, asked ? undefined : saveLine(shopName(shop)));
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
export async function issueCoupon(shop: Shop, customerId: number, kind: string, title: string, parentId: number | null = null, validDays?: number): Promise<Coupon> {
  const days = Math.max(1, validDays ?? (shop.coupon_valid_days || 14));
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

export type Loyalty = {
  on: boolean; stamps: number; needed: number; left: number; reward: string; double: boolean;
  earned: { code: string; title: string; expires: string } | null;
  tier: { key: TierKey; label: string; perk: string | null; next: { label: string; left: number } | null; upgraded: boolean };
  card: string;
};
export type CheckinResult = { customer: Customer; isNew: boolean; offer: string | null; welcomeQueued: boolean; loyalty: Loyalty };

/** A live free-wash coupon the customer already holds, if any. */
async function liveReward(userId: number, customerId: number): Promise<Coupon | null> {
  return (await db.execute<Coupon>(sql`SELECT * FROM carwash_coupons WHERE user_id = ${userId} AND customer_id = ${customerId} AND kind = 'loyalty'
    AND active AND used_count < max_uses AND (expires_at IS NULL OR expires_at > now()) ORDER BY expires_at ASC NULLS LAST LIMIT 1`)).rows[0] ?? null;
}

/** Where the customer's card stands now: what the desk, the card page and the welcome all show. */
export async function loyaltyOf(shop: Shop, c: Customer, extra: { double?: boolean; earned?: Coupon | null; upgraded?: boolean } = {}): Promise<Loyalty> {
  const needed = stampsNeeded(shop);
  const t = tierOf(c.visits, shop);
  const reward = extra.earned ?? (needed ? await liveReward(shop.user_id, c.id) : null);
  return {
    on: needed > 0, stamps: Math.min(c.stamps, needed), needed, left: Math.max(0, needed - c.stamps), reward: shop.loyalty_reward_label,
    double: !!extra.double,
    earned: reward ? { code: reward.code, title: reward.title, expires: fmtDay(reward.expires_at) } : null,
    tier: { key: t.key, label: t.label, perk: t.perk, next: t.next ? { label: t.next.label, left: t.next.left } : null, upgraded: !!extra.upgraded },
    card: cardUrl(c),
  };
}

/** The lines under a welcome: the stamps, an earned free wash, a new tier, and the card link. */
export function loyaltyLines(l: Loyalty, tpl: string): string {
  const out: string[] = [];
  if (l.on) {
    if (l.earned) out.push(`🎉 ${l.earned.title} بانتظارك على زيارتك القادمة — كود ${l.earned.code}، صالح حتى ${l.earned.expires}.`);
    else out.push(`⭐ نجومك ${"★".repeat(l.stamps)}${"☆".repeat(l.left)} (${l.stamps} من ${l.needed}) — باقي ${l.left} و${l.reward} لك.${l.double ? " اليوم نجمتان 🌟🌟" : ""}`);
  }
  if (l.tier.upgraded && l.tier.perk) out.push(`🏅 مبروك! صرت عضواً ${l.tier.label}: ${l.tier.perk}.`);
  if (!/\{(card|البطاقة)\}/.test(tpl)) out.push(`💳 بطاقتك: ${l.card}`);
  return out.length ? "\n\n" + out.join("\n") : "";
}

/**
 * One stamp for a paid wash (two on the double-stamp day). A full card turns
 * into a free-wash coupon at once, so the desk applies it on the next visit.
 * The free wash itself earns no stamp.
 */
async function stampVisit(shop: Shop, c: Customer, usedKind: string | null): Promise<{ c: Customer; earned: Coupon | null; double: boolean }> {
  const needed = stampsNeeded(shop);
  if (!needed || usedKind === "loyalty") return { c, earned: null, double: false };
  const double = shop.double_stamp_dow >= 0 && dubaiDow() === shop.double_stamp_dow;
  const total = c.stamps + (double ? 2 : 1);
  if (total < needed) {
    const u = (await db.execute<Customer>(sql`UPDATE carwash_customers SET stamps = ${total} WHERE id = ${c.id} RETURNING *`)).rows[0]!;
    return { c: u, earned: null, double };
  }
  const u = (await db.execute<Customer>(sql`UPDATE carwash_customers SET stamps = ${Math.min(total - needed, needed - 1)}, rewards_earned = rewards_earned + 1
    WHERE id = ${c.id} RETURNING *`)).rows[0]!;
  const earned = await issueCoupon(shop, c.id, "loyalty", shop.loyalty_reward_label, null, shop.loyalty_reward_days || 60);
  return { c: u, earned, double };
}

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

  const st = await stampVisit(shop, c, coupon?.kind ?? null);
  c = st.c;
  const upgraded = c.visits > 1 && tierOf(c.visits, shop).key !== tierOf(c.visits - 1, shop).key;
  const loyalty = await loyaltyOf(shop, c, { double: st.double, earned: st.earned, upgraded });

  const welcome = fill(shop.welcome_tpl, { name: c.name || "عميلنا العزيز", plate: c.plate, shop: shopName(shop), visits: c.visits, link: inviteUrl(c), card: cardUrl(c) })
    + loyaltyLines(loyalty, shop.welcome_tpl);
  void deliver(userId, c, "welcome", welcome, "transactional");

  // The friend who sent them: thanked once, with a gift waiting for their next visit.
  if (c.referred_by && !c.referral_rewarded && c.visits === 1) void rewardReferrer(shop, c);

  return { customer: c, isNew: !prev, offer, welcomeQueued: true, loyalty };
}

async function rewardReferrer(shop: Shop, friend: Customer) {
  const ref = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE id = ${friend.referred_by} AND user_id = ${shop.user_id}`)).rows[0];
  await db.execute(sql`UPDATE carwash_customers SET referral_rewarded = true WHERE id = ${friend.id}`);
  if (!ref) return;
  const goal = shop.referral_goal ?? 0;
  if (goal > 0) {
    // Every `goal` friends who came and washed: a free wash, on its own. Each friend counts once.
    const n = (await referralOf(shop, ref)).arrived;
    const vars = { name: ref.name || "عميلنا العزيز", friend: friend.name || "صديقك", shop: shopName(shop), goal, reward: shop.loyalty_reward_label, link: inviteUrl(ref) };
    if (n > 0 && n % goal === 0) {
      const cp = await issueCoupon(shop, ref.id, "referral", shop.loyalty_reward_label, null, shop.loyalty_reward_days);
      await deliver(shop.user_id, ref, "referral_reward", fill(DEFAULT_TEMPLATES.referralReward, { ...vars, code: cp.code, expires: fmtDay(cp.expires_at) }) + STOP_LINE, "transactional");
    } else {
      const count = n % goal;
      await deliver(shop.user_id, ref, "referral_progress", fill(DEFAULT_TEMPLATES.referralProgress, { ...vars, count, left: goal - count }) + STOP_LINE, "transactional");
    }
    return;
  }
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
  const friendGift = (shop.referral_goal ?? 0) > 0 ? shop.signup_offer_label : shop.offer1_label;
  const cp = await issueCoupon(shop, c.id, "referral", friendGift);
  const text = fill(DEFAULT_TEMPLATES.referralWelcome, { name: c.name || "عميلنا العزيز", friend: ref.name || "صديقك", shop: shopName(shop), offer: friendGift, plate: c.plate, code: cp.code, expires: fmtDay(cp.expires_at) });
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
  const text = fill(DEFAULT_TEMPLATES.signupWelcome, { name: c.name || "عميلنا العزيز", shop: shopName(shop), offer: cp.title, code: cp.code, expires: fmtDay(cp.expires_at), plate: c.plate, card: cardUrl(c) });
  void deliver(shop.user_id, c, "signup_welcome", text, "transactional");
  return { shop, customer: c, already: false, coupon: cp };
}

/** The text of a welcome, rebuilt for a second try (the coupon it carried is the same one). */
async function welcomeText(shop: Shop, c: Customer, kind: string): Promise<string | null> {
  if (kind === "welcome") {
    return fill(shop.welcome_tpl, { name: c.name || "عميلنا العزيز", plate: c.plate, shop: shopName(shop), visits: c.visits, link: inviteUrl(c), card: cardUrl(c) })
      + loyaltyLines(await loyaltyOf(shop, c), shop.welcome_tpl);
  }
  const kinds = kind === "signup_welcome" ? ["signup", "campaign"] : ["referral"];
  const cp = (await db.execute<Coupon>(sql`SELECT * FROM carwash_coupons WHERE customer_id = ${c.id}
    AND kind IN (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)}) ORDER BY id ASC LIMIT 1`)).rows[0];
  if (!cp) return null;
  if (kind === "signup_welcome") {
    return fill(DEFAULT_TEMPLATES.signupWelcome, { name: c.name || "عميلنا العزيز", shop: shopName(shop), offer: cp.title, code: cp.code, expires: fmtDay(cp.expires_at), plate: c.plate, card: cardUrl(c) });
  }
  const ref = c.referred_by ? (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE id = ${c.referred_by}`)).rows[0] : null;
  return fill(DEFAULT_TEMPLATES.referralWelcome, { name: c.name || "عميلنا العزيز", friend: ref?.name || "صديقك", shop: shopName(shop), offer: cp.title, plate: c.plate, code: cp.code, expires: fmtDay(cp.expires_at) });
}

// ── The ladder ──────────────────────────────────────────────────────

const PER_SHOP_PER_TICK = 5;

/**
 * Owner, 2026-12-06: everyone on the list gets at least one follow-up, never in
 * a burst. A broadcast goes a couple per pass with a pause between sends, and no
 * customer gets a second marketing message within `restHours` of the last one
 * (a welcome on the day of a visit is not marketing and is not held).
 */
export const pacing = {
  broadcastPerTick: 2,
  /** A random gap between any two messages of one number: 4 to 10 minutes. */
  gapMs: [4 * 60_000, 10 * 60_000] as [number, number],
  /** At most `maxPerWindow` messages in any `windowMs`. */
  maxPerWindow: 2, windowMs: 20 * 60_000,
  restHours: 24,
  /** No marketing for this long after the number is linked again. */
  warmupMs: 3 * 3_600_000,
  /** Marketing messages a day, by days since the link: day 1, day 2, day 3, then on. */
  dailyCaps: [10, 20, 30, 40],
};
const restedSql = (now: number, minHours = 0) => sql`NOT EXISTS (SELECT 1 FROM carwash_messages r WHERE r.customer_id = c.id AND r.status = 'sent'
  AND r.kind NOT IN ('welcome', 'signup_welcome', 'referral_welcome', 'card')
  AND r.at > to_timestamp(${now / 1000}) - make_interval(hours => ${Math.max(pacing.restHours, minHours)}))`;
let running = false;

/** One pass over every wash with the automation on. Returns how many messages went out. */
export async function runLadder(now = Date.now(), opts: { ignoreHours?: boolean; ignoreConnection?: boolean; userId?: number } = {}): Promise<number> {
  if (running) return 0;
  running = true;
  let sent = 0;
  try {
    if (!(await ensureCarwashTables())) return 0;
    if (!opts.ignoreHours && !isWithinSendingHours(new Date(now))) return 0;
    // A broadcast the owner started goes out even with the automatic ladder switched off.
    const shops = (await db.execute<Shop>(opts.userId
      ? sql`SELECT * FROM carwash_shops s WHERE (automation_on OR EXISTS (SELECT 1 FROM carwash_broadcasts b WHERE b.user_id = s.user_id AND b.active)) AND user_id = ${opts.userId}`
      : sql`SELECT * FROM carwash_shops s WHERE automation_on OR EXISTS (SELECT 1 FROM carwash_broadcasts b WHERE b.user_id = s.user_id AND b.active)`)).rows;
    for (const shop of shops) {
      if (!opts.ignoreConnection && !(getStatus(shop.user_id) as { connected?: boolean })?.connected) continue;
      if (!shop.automation_on) { sent += await runBroadcasts(shop, now); continue; }
      // A welcome that failed (WhatsApp was down at that moment) goes again within three days,
      // with the same coupon: the desk welcome, the QR sign-up's and the invited friend's.
      const missed = (await db.execute<{ customer_id: number; kind: string }>(sql`SELECT m.customer_id, m.kind FROM carwash_messages m
          WHERE m.user_id = ${shop.user_id} AND m.kind IN ('welcome', 'signup_welcome', 'referral_welcome') AND m.status = 'failed'
            AND m.at > now() - interval '6 hours' AND m.customer_id IS NOT NULL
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
      // An earned free wash about to run out (5 days left, never used): one reminder.
      const ending = (await db.execute<Coupon & { phone: string }>(sql`SELECT k.* FROM carwash_coupons k
          JOIN carwash_customers c ON c.id = k.customer_id
          WHERE k.user_id = ${shop.user_id} AND k.kind = 'loyalty' AND k.active AND k.used_count = 0 AND k.reminded_at IS NULL
            AND k.expires_at > now() AND k.expires_at < now() + interval '5 days' AND k.created_at < now() - interval '2 days'
            AND c.stage <> ${STAGE.stopped}
          ORDER BY k.expires_at ASC LIMIT ${PER_SHOP_PER_TICK}`)).rows;
      for (const k of ending) {
        const c = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE id = ${k.customer_id}`)).rows[0];
        if (!c) continue;
        const text = fill(DEFAULT_TEMPLATES.rewardReminder, { name: c.name || "عميلنا العزيز", offer: k.title, shop: shopName(shop), code: k.code, expires: fmtDay(k.expires_at) }) + STOP_LINE;
        const r = await deliver(shop.user_id, c, "reward_reminder", text, "followup");
        if (r === "sent" || r === "refused") await db.execute(sql`UPDATE carwash_coupons SET reminded_at = now() WHERE id = ${k.id}`);
        if (r === "sent") sent++;
        if (r === "blocked") break;
      }
      const due = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers c WHERE user_id = ${shop.user_id}
          AND stage IN (0, 1, 2) AND ${restedSql(now, (shop.followup_dow ?? -1) >= 0 ? 6 * 24 : 0)} ORDER BY coalesce(last_visit_at, created_at) ASC LIMIT 200`)).rows
        .map((c) => ({ c, step: dueStep(c, shop, now) }))
        .filter((x) => x.step)
        .slice(0, PER_SHOP_PER_TICK);
      for (const { c, step } of due) {
        const tpl = step === "reminder" ? shop.reminder_tpl : step === "offer1" ? shop.offer1_tpl : shop.offer2_tpl;
        const offer = step === "offer1" ? shop.offer1_label : step === "offer2" ? shop.offer2_label : "";
        // The offer is a personal code, made once per step (a failed send reuses it next time).
        let cp: Coupon | null = null;
        if (step !== "reminder" && tpl.includes("{code}")) {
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
      sent += await runBroadcasts(shop, now);
    }
  } catch (err: any) {
    logger.warn({ err: String(err?.message ?? err).slice(0, 200) }, "حلقة متابعة المغسلة تعثّرت");
  } finally {
    running = false;
  }
  return sent;
}

// ── Broadcasts (owner, 2026-12-03) ──────────────────────────────────
// One text to every customer still on the list, a few per pass: each goes as a
// follow-up, so the firewall spaces them (one in two minutes) and keeps its hours,
// budget and «إيقاف». Who got it is the message log (kind «bc:<id>»).

export type Broadcast = { id: number; user_id: number; text: string; active: boolean; created_at: string; done_at: string | null };
export const bcKind = (id: number) => `bc:${id}`;

export async function createBroadcast(userId: number, text: string): Promise<Broadcast> {
  await ensureCarwashTables();
  const t = String(text ?? "").trim();
  if (!t || t.length > 1000) throw new Error("نص الرسالة مطلوب، وأقل من 1000 حرف");
  return (await db.execute<Broadcast>(sql`INSERT INTO carwash_broadcasts (user_id, text) VALUES (${userId}, ${t}) RETURNING *`)).rows[0]!;
}

export async function listBroadcasts(userId: number) {
  await ensureCarwashTables();
  return (await db.execute<any>(sql`SELECT b.*,
      (SELECT count(*)::int FROM carwash_customers c WHERE c.user_id = b.user_id AND c.stage <> ${STAGE.stopped}) AS audience,
      (SELECT count(DISTINCT m.customer_id)::int FROM carwash_messages m WHERE m.user_id = b.user_id AND m.kind = 'bc:' || b.id AND m.status = 'sent') AS sent,
      (SELECT count(DISTINCT m.customer_id)::int FROM carwash_messages m WHERE m.user_id = b.user_id AND m.kind = 'bc:' || b.id AND m.status = 'skipped') AS skipped
    FROM carwash_broadcasts b WHERE b.user_id = ${userId} ORDER BY b.id DESC LIMIT 20`)).rows;
}

export async function stopBroadcast(userId: number, id: number): Promise<boolean> {
  const r = await db.execute(sql`UPDATE carwash_broadcasts SET active = false, done_at = coalesce(done_at, now()) WHERE id = ${id} AND user_id = ${userId}`);
  return (r.rowCount ?? 0) > 0;
}

async function runBroadcasts(shop: Shop, now = Date.now()): Promise<number> {
  let sent = 0;
  const live = (await db.execute<Broadcast>(sql`SELECT * FROM carwash_broadcasts WHERE user_id = ${shop.user_id} AND active ORDER BY id`)).rows;
  for (const b of live) {
    const kind = bcKind(b.id);
    const todo = (await db.execute<Customer>(sql`SELECT c.* FROM carwash_customers c WHERE c.user_id = ${shop.user_id} AND c.stage <> ${STAGE.stopped}
        AND NOT EXISTS (SELECT 1 FROM carwash_messages m WHERE m.customer_id = c.id AND m.kind = ${kind} AND m.status IN ('sent', 'skipped'))
        AND (SELECT count(*) FROM carwash_messages m WHERE m.customer_id = c.id AND m.kind = ${kind} AND m.status = 'failed') < 3
        ORDER BY c.id`)).rows;
    if (!todo.length) { await db.execute(sql`UPDATE carwash_broadcasts SET active = false, done_at = now() WHERE id = ${b.id}`); continue; }
    // Someone who just had a follow-up waits for the next day; the broadcast stays open for them.
    const rested = new Set((await db.execute<{ id: number }>(sql`SELECT c.id FROM carwash_customers c WHERE c.user_id = ${shop.user_id} AND ${restedSql(now)}`)).rows.map((r) => r.id));
    const batch = todo.filter((c) => rested.has(c.id)).slice(0, pacing.broadcastPerTick);
    for (const c of batch) {
      const text = fill(b.text, { name: c.name || "عميلنا العزيز", plate: c.plate, shop: shopName(shop), link: inviteUrl(c), card: cardUrl(c), visits: c.visits }) + STOP_LINE;
      const r = await deliver(shop.user_id, c, kind, text, "followup");
      if (r === "sent") sent++;
      if (r === "refused") await db.execute(sql`UPDATE carwash_customers SET stage = ${STAGE.stopped} WHERE id = ${c.id}`);
      if (r === "blocked") return sent;
    }
    return sent; // one broadcast per pass
  }
  return sent;
}

export function startCarwashLoop(): void {
  const tick = () => { void runLadder(); };
  // Not right after a restart: a reconnect followed by a burst looks like a bot.
  setTimeout(tick, (10 + Math.random() * 10) * 60_000).unref?.();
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
      (SELECT count(*)::int FROM carwash_coupons WHERE user_id = ${userId} AND customer_id IS NOT NULL AND active AND used_count < max_uses AND (expires_at IS NULL OR expires_at > now())) AS coupons_live,
      (SELECT count(*)::int FROM carwash_coupons WHERE user_id = ${userId} AND kind = 'loyalty' AND created_at > now() - interval '30 days') AS rewards_30d,
      (SELECT count(*)::int FROM carwash_coupon_uses u JOIN carwash_coupons k ON k.id = u.coupon_id WHERE k.user_id = ${userId} AND k.kind = 'loyalty' AND u.at > now() - interval '30 days') AS rewards_used_30d`)).rows[0];
  return r;
}

// ── The loyalty card ────────────────────────────────────────────────

/** Friends who came and washed from this customer's link, toward the next free wash. */
export async function referralOf(shop: Pick<Shop, "referral_goal" | "loyalty_reward_label">, c: Pick<Customer, "id">) {
  const goal = shop.referral_goal ?? 0;
  const n = Number((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM carwash_customers
    WHERE referred_by = ${c.id} AND referral_rewarded`)).rows[0]?.n ?? 0);
  return { goal, arrived: n, count: goal ? n % goal : n, left: goal ? goal - (n % goal) : 0, earned: goal ? Math.floor(n / goal) : 0, reward: shop.loyalty_reward_label };
}

/** What a customer's card page shows: theirs alone, by the card's own token. */
export async function cardInfo(token: string) {
  await ensureCarwashTables();
  if (!token || token.length > 24) return null;
  const c = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE card_token = ${token}`)).rows[0];
  if (!c) return null;
  const shop = await getShop(c.user_id);
  const l = await loyaltyOf(shop, c);
  const coupons = (await db.execute<Coupon>(sql`SELECT * FROM carwash_coupons WHERE customer_id = ${c.id} AND active AND used_count < max_uses
    AND (expires_at IS NULL OR expires_at > now()) ORDER BY expires_at ASC NULLS LAST LIMIT 10`)).rows;
  const t = tierOf(c.visits, shop);
  return {
    shop: shopName(shop), name: (c.name || "").split(" ")[0] || "", plate: c.plate, visits: c.visits, since: fmtDay(c.first_visit_at ?? c.created_at),
    stamps: l.stamps, needed: l.needed, left: l.left, reward: l.reward, on: l.on, rewardsEarned: c.rewards_earned,
    doubleDay: shop.double_stamp_dow >= 0 ? DOW_AR[shop.double_stamp_dow] : null,
    tier: { key: t.key, label: t.label, perk: t.perk, next: t.next ? { label: t.next.label, left: t.next.left } : null },
    tiers: shop.tiers_on ? [
      { key: "silver", label: TIER_AR.silver, at: shop.tier_silver, perk: shop.tier_silver_perk },
      { key: "gold", label: TIER_AR.gold, at: shop.tier_gold, perk: shop.tier_gold_perk },
      { key: "vip", label: TIER_AR.vip, at: shop.tier_vip, perk: shop.tier_vip_perk },
    ] : [],
    coupons: coupons.map((k) => ({ title: k.title, code: k.code, expires: fmtDay(k.expires_at), kind: k.kind })),
    invite: inviteUrl(c),
    referral: await referralOf(shop, c),
  };
}

/** Sends a customer their card link. «customer» asks from the sign-up page; «owner» from the panel. */
export async function sendCard(shop: Shop, customerId: number, by: "customer" | "owner"): Promise<"sent" | "refused" | "blocked" | "failed" | "recent" | "none"> {
  const c = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE id = ${customerId} AND user_id = ${shop.user_id}`)).rows[0];
  if (!c) return "none";
  const recent = (await db.execute(sql`SELECT 1 FROM carwash_messages WHERE customer_id = ${c.id} AND kind = 'card' AND status = 'sent' AND at > now() - interval '10 minutes'`)).rows.length > 0;
  if (recent) return "recent";
  const text = fill(DEFAULT_TEMPLATES.card, { name: c.name || "عميلنا العزيز", shop: shopName(shop), card: cardUrl(c) });
  return deliver(shop.user_id, c, "card", by === "owner" ? text + STOP_LINE : text, by === "owner" ? "followup" : "transactional", { wait: false });
}

/** The owner's loyalty view: tiers, the fullest cards, and the rewards. */
export async function loyaltyBoard(userId: number) {
  const shop = await getShop(userId);
  const rows = (await db.execute<Customer>(sql`SELECT * FROM carwash_customers WHERE user_id = ${userId} ORDER BY visits DESC, stamps DESC, last_visit_at DESC NULLS LAST LIMIT 300`)).rows;
  const tiers: Record<TierKey, number> = { member: 0, silver: 0, gold: 0, vip: 0 };
  for (const c of rows) tiers[tierOf(c.visits, shop).key]++;
  const needed = stampsNeeded(shop);
  const close = needed ? rows.filter((c) => c.stamps === needed - 1).length : 0;
  return {
    needed, tiers, close,
    top: rows.slice(0, 50).map((c) => ({ id: c.id, name: c.name, phone: c.phone, plate: c.plate, visits: c.visits, stamps: c.stamps,
      rewards: c.rewards_earned, tier: tierOf(c.visits, shop).label, card: cardUrl(c) })),
  };
}
