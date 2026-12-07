// Flow Car Wash: the front desk, the welcome, the follow-up ladder, invites and «إيقاف».
//   DATABASE_URL=postgres://t:t@127.0.0.1:55439/t npx tsx src/lib/__tests__/carwash.test.ts
// No WhatsApp: the sender is swapped for a recorder; every row it makes is for user 1 and removed first.
export {};
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`FAIL  ${name}`, detail ?? ""); } };

const { CARWASH_SQL, ensureCarwashTables } = await import("../carwash/schema");
const here = dirname(fileURLToPath(import.meta.url));
const file = readFileSync(join(here, "../../../../../lib/db/migrations/082_carwash.sql"), "utf8");
const norm = (s: string) => s.replace(/--.*$/gm, "").replace(/\s+/g, " ").replace(/;/g, "").trim();
check("082_carwash.sql says what CARWASH_SQL says", norm(file) === norm(CARWASH_SQL.join(" ")));
const { LOYALTY_SQL } = await import("../carwash/schema");
const file2 = readFileSync(join(here, "../../../../../lib/db/migrations/083_carwash_loyalty.sql"), "utf8");
check("083_carwash_loyalty.sql says what LOYALTY_SQL says", norm(file2) === norm(LOYALTY_SQL.join(" ")));
const { BROADCAST_SQL } = await import("../carwash/schema");
const file3 = readFileSync(join(here, "../../../../../lib/db/migrations/084_carwash_broadcast.sql"), "utf8");
check("084_carwash_broadcast.sql says what BROADCAST_SQL says", norm(file3) === norm(BROADCAST_SQL.join(" ")));

const { WEEKLY_SQL } = await import("../carwash/schema");
const file4 = readFileSync(join(here, "../../../../../lib/db/migrations/085_carwash_weekly_referral.sql"), "utf8");
check("085_carwash_weekly_referral.sql says what WEEKLY_SQL says", norm(file4) === norm(WEEKLY_SQL.join(" ")));

const C = await import("../carwash/core");
const { fill, cleanPhone, dueStep, offerOnVisit, STAGE } = C;
// The number's pace is tested on its own below; the flows run without it.
C.pacing.gapMs = [0, 0]; C.pacing.windowMs = 0; C.pacing.restHours = 0; C.pacing.broadcastPerTick = 5; C.pacing.warmupMs = 0; C.pacing.dailyCaps = [10_000];

// ── pure ──
check("fill: names and Arabic aliases", fill("أهلاً {name} {الاسم} — {plate}", { name: "سالم", plate: "A 123" }) === "أهلاً سالم سالم — A 123");
check("fill: an empty plate leaves no empty brackets", fill("سيارتك ({plate}) جاهزة", { plate: "" }) === "سيارتك جاهزة");
check("cleanPhone: a UAE mobile typed locally", cleanPhone("050 123 4567") === "971501234567", cleanPhone("050 123 4567"));
check("cleanPhone: international form", cleanPhone("+971 50 123 4567") === "971501234567");
check("cleanPhone: rubbish refused", cleanPhone("12") === null && cleanPhone("") === null);
const S = { reminder_days: 5, offer1_days: 14, offer2_days: 21 };
const day = 86_400_000, t0 = Date.parse("2026-11-01T10:00:00Z");
const cust = (stage: number, daysAgo: number) => ({ stage, last_visit_at: new Date(t0 - daysAgo * day), created_at: new Date(t0 - 90 * day) });
check("ladder: nothing before 5 days", dueStep(cust(0, 4.9), S, t0) === null);
check("ladder: reminder at 5 days", dueStep(cust(0, 5), S, t0) === "reminder");
check("ladder: 20% only after the reminder, at 14 days", dueStep(cust(1, 13), S, t0) === null && dueStep(cust(1, 14), S, t0) === "offer1");
check("ladder: 50% at 21 days", dueStep(cust(2, 21), S, t0) === "offer2");
check("ladder: then silence", dueStep(cust(3, 60), S, t0) === null && dueStep(cust(9, 60), S, t0) === null);
check("ladder: a reminded customer never jumps two steps", dueStep(cust(0, 30), S, t0) === "reminder");
// Weekly (owner, 2026-12-06): only on the chosen day, one step each week, the 20% third.
{
  const W = { ...S, followup_dow: 4 };
  let thu = t0; while (C.dubaiDow(thu) !== 4) thu += 86_400_000;
  const wed = thu - 86_400_000;
  const at = (stage: number, days: number, now: number) => ({ stage, last_visit_at: new Date(now - days * 86_400_000), created_at: new Date(now - days * 86_400_000) });
  check("weekly: nothing on a Wednesday", dueStep(at(0, 9, wed), W, wed) === null);
  check("weekly: Thursday, 5+ days since the visit → the reminder", dueStep(at(0, 6, thu), W, thu) === "reminder");
  check("weekly: Thursday, visited 2 days ago → nothing yet", dueStep(at(0, 2, thu), W, thu) === null);
  check("weekly: next Thursday the second, the one after the third", dueStep(at(1, 13, thu), W, thu) === "offer1" && dueStep(at(2, 20, thu), W, thu) === "offer2");
  check("weekly: then silence until the next visit", dueStep(at(3, 27, thu), W, thu) === null);
}
const L = { offer1_label: "خصم 20%", offer2_label: "خصم 50%", loyalty_every: 5 };
check("desk: without a coupon, nothing from the ladder's stage", offerOnVisit({ gift: null, visits: 3 }, L) === null);
check("desk: a gift from before the coupons still counts", offerOnVisit({ gift: "هدية", visits: 3 }, L) === "هدية");
check("desk: the free wash is a coupon now, not a count", offerOnVisit({ gift: null, visits: 5 }, L) === null);
const T = { tiers_on: true, tier_silver: 5, tier_gold: 12, tier_vip: 25, tier_silver_perk: "5%", tier_gold_perk: "10%", tier_vip_perk: "15%" };
check("tiers: member, then silver at 5, gold at 12, VIP at 25", C.tierOf(4, T).key === "member" && C.tierOf(5, T).key === "silver" && C.tierOf(12, T).perk === "10%" && C.tierOf(30, T).key === "vip" && C.tierOf(30, T).next === null);
check("tiers: how far the next one is", C.tierOf(7, T).next?.left === 5 && C.tierOf(7, T).next?.label === "ذهبي");
check("tiers off: no perk", C.tierOf(40, { ...T, tiers_on: false }).perk === null);
check("stamps: every 5th free means 4 stamps", C.stampsNeeded({ loyalty_every: 5 }) === 4 && C.stampsNeeded({ loyalty_every: 0 }) === 0);

// ── with the database ──
const { db } = await import("@workspace/db");
const { sql } = await import("drizzle-orm");
await ensureCarwashTables();
await db.execute(sql`INSERT INTO users (id, phone, password_hash, display_name) VALUES (1, '971500000001', '!x', 'مغسلة الاختبار') ON CONFLICT (id) DO NOTHING`);
await db.execute(sql`DELETE FROM carwash_coupons WHERE user_id = 1`);
await db.execute(sql`DELETE FROM carwash_messages WHERE user_id = 1`);
await db.execute(sql`DELETE FROM carwash_visits WHERE user_id = 1`);
await db.execute(sql`DELETE FROM carwash_customers WHERE user_id = 1`);
await db.execute(sql`DELETE FROM carwash_shops WHERE user_id = 1`);
await db.execute(sql`DELETE FROM unsubscribed_phones WHERE user_id = 1 AND phone LIKE '97150555%'`);

const sent: Array<{ phone: string; text: string; kind: string }> = [];
C.setSender(async (_u, phone, text, kind) => { sent.push({ phone, text, kind }); });
const settle = () => new Promise((r) => setTimeout(r, 150));

const shop = await C.getShop(1);
check("a shop is made on first use, named after the account", shop.name === "مغسلة الاختبار" && shop.kiosk_token.length >= 12 && shop.automation_on);
check("the kiosk is found by its token, not by anything else", (await C.shopByToken(shop.kiosk_token))?.user_id === 1 && (await C.shopByToken("nope")) === null);

let r = await C.checkIn(shop, { name: "سالم", phone: "0505550001", plate: "dubai a 12345" });
await settle();
check("check-in: a new customer, one visit, no offer", r.isNew && r.customer.visits === 1 && r.offer === null && r.customer.plate === "DUBAI A 12345");
check("check-in: the welcome goes at once, as a notification", sent.length === 1 && sent[0]!.kind === "transactional" && sent[0]!.phone === "971505550001" && sent[0]!.text.includes("سالم") && sent[0]!.text.includes("مغسلة الاختبار"), sent);
r = await C.checkIn(shop, { phone: "+971505550001" });
await settle();
check("check-in again: the same customer, two visits, the name kept", !r.isNew && r.customer.visits === 2 && r.customer.name === "سالم" && sent.at(-1)!.text.includes("2"));
check("check-in: a bad phone is refused", await C.checkIn(shop, { phone: "abc" }).then(() => false, () => true));

const id = r.customer.id;
const ago = (d: number) => sql`now() - ${`${d} days`}::interval`;
const setVisit = async (d: number) => db.execute(sql`UPDATE carwash_customers SET last_visit_at = ${ago(d)} WHERE id = ${id}`);
const ladder = () => C.runLadder(Date.now(), { ignoreHours: true, ignoreConnection: true, userId: 1 });
const stage = async () => Number((await db.execute<{ stage: number }>(sql`SELECT stage FROM carwash_customers WHERE id = ${id}`)).rows[0]!.stage);

sent.length = 0;
await setVisit(3);
check("ladder: 3 days after the visit, nothing", (await ladder()) === 0 && sent.length === 0);
await setVisit(6);
check("ladder: 6 days, the reminder with the invite link and the stop line", (await ladder()) === 1 && sent[0]!.kind === "followup" && sent[0]!.text.includes("/w/r/") && sent[0]!.text.includes("إيقاف") && (await stage()) === STAGE.reminded, sent);
check("ladder: not twice", (await ladder()) === 0);
await setVisit(15);
check("ladder: 15 days, 20% with a personal code and its end date", (await ladder()) === 1 && sent.at(-1)!.text.includes("20%") && /كودك: [A-Z2-9]{6}/.test(sent.at(-1)!.text) && sent.at(-1)!.text.includes("صالح حتى") && (await stage()) === STAGE.offer1, sent.at(-1));
await setVisit(22);
check("ladder: 22 days, 50% outside wash", (await ladder()) === 1 && sent.at(-1)!.text.includes("50%") && (await stage()) === STAGE.offer2);
await setVisit(60);
check("ladder: then it stops", (await ladder()) === 0 && sent.length === 3);

r = await C.checkIn(shop, { phone: "0505550001" });
await settle();
check("back at the desk: the 50% coupon (not the older 20%) is applied and the ladder starts over", !!r.offer?.startsWith(shop.offer2_label) && r.offer.includes("كود") && (await stage()) === STAGE.none, r.offer);
const lastVisit = (await db.execute<{ offer: string | null }>(sql`SELECT offer FROM carwash_visits WHERE customer_id = ${id} ORDER BY id DESC LIMIT 1`)).rows[0];
check("the visit records the coupon used", lastVisit?.offer === r.offer);
const used = (await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM carwash_coupons WHERE customer_id = ${id} AND used_count = 1`)).rows[0]!.n;
check("the coupon is spent", Number(used) === 1);
r = await C.checkIn(shop, { phone: "0505550001" });
check("a spent coupon does not apply twice", r.offer === null, r.offer);

// ── invites ──
sent.length = 0;
const code = r.customer.referral_code;
check("invite page shows the shop and the friend's first name", (await C.inviteInfo(code))?.friend === "سالم");
const j = await C.joinByInvite(code, { name: "خالد", phone: "0505550002", plate: "B 9" });
await settle();
check("a friend joins from the invite: saved with who sent them, a coupon and a welcome", !j.already && j.customer.referred_by === id && j.customer.source === "referral" && sent.some((m) => m.phone === "971505550002" && m.text.includes("سالم") && m.text.includes("كودك")), sent);
check("your own invite link is refused", await C.joinByInvite(code, { phone: "0505550001" }).then(() => false, () => true));
check("the same friend twice is not a second customer", (await C.joinByInvite(code, { phone: "0505550002" })).already);
sent.length = 0;
r = await C.checkIn(shop, { phone: "0505550002" });
await settle();
check("the friend's first visit: the invite coupon is applied", !!r.offer?.startsWith(shop.offer1_label));
check("and the one who invited is thanked, with a coupon of their own", sent.some((m) => m.phone === "971505550001" && m.text.includes("خالد") && m.text.includes("كودك")), sent);
r = await C.checkIn(shop, { phone: "0505550001" });
check("the inviter's next visit uses that coupon", !!r.offer?.startsWith(shop.offer1_label));

// ── «إيقاف» ──
sent.length = 0;
await C.checkIn(shop, { name: "منى", phone: "0505550003" });
await settle();
const mona = (await db.execute<{ id: number }>(sql`SELECT id FROM carwash_customers WHERE user_id = 1 AND phone = '971505550003'`)).rows[0]!.id;
await db.execute(sql`INSERT INTO unsubscribed_phones (user_id, phone) VALUES (1, '971505550003')`).catch((e) => console.log("unsub insert", String(e)));
await db.execute(sql`UPDATE carwash_customers SET last_visit_at = ${ago(6)} WHERE id = ${mona}`);
sent.length = 0;
await ladder();
const mStage = Number((await db.execute<{ stage: number }>(sql`SELECT stage FROM carwash_customers WHERE id = ${mona}`)).rows[0]!.stage);
check("someone who said «إيقاف» gets nothing, and is set aside for good", !sent.some((m) => m.phone === "971505550003") && mStage === STAGE.stopped, { sent, mStage });

// ── the customers' own sign-up (QR) and campaign codes ──
const shopJ = await C.getShop(1);
check("a sign-up link is made for the shop", !!shopJ.join_token && (await C.shopByJoinToken(shopJ.join_token!))?.user_id === 1);
sent.length = 0;
const q1 = await C.joinBySignup(shopJ.join_token!, { name: "نورة", phone: "0505550005", plate: "C 77" });
await settle();
check("QR sign-up: saved as a QR customer with the sign-up discount on WhatsApp", !q1.already && q1.customer.source === "qr" && q1.coupon?.kind === "signup" &&
  sent.some((m) => m.phone === "971505550005" && m.text.includes(q1.coupon!.code)), sent);
check("QR sign-up twice: nothing new", (await C.joinBySignup(shopJ.join_token!, { phone: "0505550005" })).already);
const camp = await C.createCampaign(1, { code: "eid30", title: "خصم 30% بمناسبة العيد", maxUses: 1, days: 10 });
check("a campaign code is saved upper-case", camp.code === "EID30" && camp.max_uses === 1);
check("the same campaign code twice is refused", await C.createCampaign(1, { code: "EID30", title: "x" }).then(() => false, () => true));
const q2 = await C.joinBySignup(shopJ.join_token!, { name: "فهد", phone: "0505550006", campaign: "eid30" });
check("signing up from a campaign link gives the campaign's coupon", q2.coupon?.kind === "campaign" && q2.coupon.title === "خصم 30% بمناسبة العيد" && q2.customer.source === "campaign");
const q3 = await C.joinBySignup(shopJ.join_token!, { name: "سعد", phone: "0505550007", campaign: "EID30" });
check("a campaign that ran out falls back to the sign-up discount", q3.coupon?.kind === "signup");
r = await C.checkIn(shop, { phone: "0505550006" });
check("the campaign coupon is applied at the desk", !!r.offer?.startsWith("خصم 30%"));
await db.execute(sql`UPDATE carwash_coupons SET expires_at = now() - interval '1 day' WHERE customer_id = ${q3.customer.id}`);
r = await C.checkIn(shop, { phone: "0505550007" });
check("an expired coupon is not applied", r.offer === null, r.offer);
await C.updateShop(1, { signup_on: false });
check("sign-up switched off: refused", await C.joinBySignup(shopJ.join_token!, { phone: "0505550008" }).then(() => false, () => true));
await C.updateShop(1, { signup_on: true });

// ── a welcome lost to a dead line goes again ──
let flaky = true;
C.setSender(async (_u, phone, text, kind) => { if (flaky && kind === "transactional") throw new Error("WhatsApp غير متصل"); sent.push({ phone, text, kind }); });
sent.length = 0;
await C.checkIn(shop, { name: "ريم", phone: "0505550004" });
await settle();
check("welcome failed at the desk: nothing went", !sent.some((m) => m.phone === "971505550004"));
flaky = false;
await ladder();
check("the next pass sends the missed welcome", sent.filter((m) => m.phone === "971505550004" && m.kind === "transactional").length === 1, sent);
await ladder();
check("and only once", sent.filter((m) => m.phone === "971505550004" && m.kind === "transactional").length === 1);
// the QR sign-up's welcome carries its coupon, and goes again with the same code
flaky = true;
const q4 = await C.joinBySignup(shopJ.join_token!, { name: "هند", phone: "0505550009" });
await settle();
flaky = false;
sent.length = 0;
await ladder();
check("a missed QR welcome goes again with the same code", sent.some((m) => m.phone === "971505550009" && m.text.includes(q4.coupon!.code)), sent);
C.setSender(async (_u, phone, text, kind) => { sent.push({ phone, text, kind }); });

// ── loyalty card ──
{
  await db.execute(sql`UPDATE carwash_shops SET loyalty_every = 5, double_stamp_dow = -1 WHERE user_id = 1`);
  const ls = await C.getShop(1);
  sent.length = 0;
  let x = await C.checkIn(ls, { name: "نورة", phone: "0505550020", plate: "L 1" });
  await settle();
  check("loyalty: the first wash is one star of four, and the card link goes with the welcome", x.loyalty.stamps === 1 && x.loyalty.needed === 4 && sent.at(-1)!.text.includes("/w/c/") && sent.at(-1)!.text.includes("1 من 4"), sent.at(-1));
  for (let i = 0; i < 3; i++) x = await C.checkIn(ls, { phone: "0505550020" });
  await settle();
  check("loyalty: the fourth wash fills the card into a free-wash coupon", !!x.loyalty.earned && x.customer.stamps === 0 && x.customer.rewards_earned === 1 && sent.at(-1)!.text.includes(x.loyalty.earned!.code), x.loyalty);
  const freeCode = x.loyalty.earned!.code;
  x = await C.checkIn(ls, { phone: "0505550020" });
  check("loyalty: the fifth wash is free, applied by itself, and earns no star", !!x.offer?.includes(freeCode) && x.customer.stamps === 0, x);
  check("tiers: the fifth visit makes them silver, said once", x.loyalty.tier.key === "silver" && x.loyalty.tier.upgraded);
  x = await C.checkIn(ls, { phone: "0505550020" });
  check("tiers: not upgraded twice", !x.loyalty.tier.upgraded && x.loyalty.stamps === 1);
  await db.execute(sql`UPDATE carwash_shops SET double_stamp_dow = ${C.dubaiDow()} WHERE user_id = 1`);
  x = await C.checkIn(await C.getShop(1), { phone: "0505550020" });
  check("double-stamp day: two stars", x.loyalty.stamps === 3 && x.loyalty.double, x.loyalty);
  await db.execute(sql`UPDATE carwash_shops SET double_stamp_dow = -1 WHERE user_id = 1`);
  const tok = (await db.execute<{ card_token: string }>(sql`SELECT card_token FROM carwash_customers WHERE id = ${x.customer.id}`)).rows[0]!.card_token;
  const card = await C.cardInfo(tok);
  check("card page: their stars, tier and live coupons, by the card token alone", card?.stamps === 3 && card?.tier.label === "فضي" && card?.name === "نورة" && Array.isArray(card?.coupons), card);
  check("card page: a wrong token finds nothing", (await C.cardInfo("nope")) === null);
  sent.length = 0;
  check("send card: goes once", (await C.sendCard(ls, x.customer.id, "owner")) === "sent" && sent.at(-1)!.text.includes(tok));
  check("send card: not again within minutes", (await C.sendCard(ls, x.customer.id, "owner")) === "recent");
  // an earned free wash about to end: one reminder
  const y = await C.checkIn(ls, { name: "هند", phone: "0505550021" });
  for (let i = 0; i < 3; i++) await C.checkIn(ls, { phone: "0505550021" });
  await db.execute(sql`UPDATE carwash_coupons SET expires_at = now() + interval '3 days', created_at = now() - interval '57 days' WHERE customer_id = ${y.customer.id} AND kind = 'loyalty'`);
  await db.execute(sql`UPDATE carwash_customers SET stage = 9 WHERE user_id = 1 AND id <> ${y.customer.id}`);
  await db.execute(sql`UPDATE carwash_customers SET last_visit_at = now() WHERE id = ${y.customer.id}`);
  await settle();
  sent.length = 0;
  await ladder();
  check("reward reminder: once, before the free wash ends", sent.filter((m) => m.phone === "971505550021" && m.text.includes("لا تنسَ")).length === 1, sent);
  sent.length = 0;
  await ladder();
  check("reward reminder: not twice", !sent.some((m) => m.text.includes("لا تنسَ")));
  const board = await C.loyaltyBoard(1);
  check("loyalty board: tiers counted", board.needed === 4 && board.tiers.silver >= 1 && board.top.length >= 2, board.tiers);
  check("settings: tiers out of order refused", await C.updateShop(1, { tier_gold: 3 }).then(() => false, () => true));
  check("settings: loyalty every 1 refused", await C.updateShop(1, { loyalty_every: 1 }).then(() => false, () => true));
  await db.execute(sql`UPDATE carwash_customers SET stage = 0 WHERE user_id = 1`);
}

// ── settings ──
check("settings: the order of the days is kept", await C.updateShop(1, { offer1_days: 3 }).then(() => false, () => true));
const up = await C.updateShop(1, { name: "التجوال لغسيل السيارات", offer1_label: "خصم 25%", automation_on: false });
check("settings: saved", up.name === "التجوال لغسيل السيارات" && up.offer1_label === "خصم 25%" && !up.automation_on);
await db.execute(sql`UPDATE carwash_customers SET stage = 0, last_visit_at = ${ago(6)} WHERE user_id = 1`);
sent.length = 0;
check("automation off: the ladder sends nothing", (await ladder()) === 0 && sent.length === 0);
const old = up.kiosk_token;
check("a new kiosk link retires the old one", (await C.rotateKiosk(1)).kiosk_token !== old && (await C.shopByToken(old)) === null);

// ── footer and broadcasts (owner, 2026-12-03) ──
check("loyaltyRule: 5 → «4 غسلات والخامسة مجاناً»", C.loyaltyRule(5) === "4 غسلات والخامسة مجاناً", C.loyaltyRule(5));
check("loyaltyRule: off when 0", C.loyaltyRule(0) === null);
const MAP = "https://maps.google.com/maps?q=25.58,56.26";
const ft = C.withFooter("مرحبا" + C.STOP_LINE, { map_url: MAP, loyalty_every: 5 }, { card_token: "abc123" });
check("footer: card with its rule and the map, before the stop line", ft.includes("💳 بطاقة الولاء (4 غسلات والخامسة مجاناً): ") && ft.includes("/w/c/abc123") && ft.includes(`📍 موقعنا: ${MAP}`) && ft.trimEnd().endsWith("إيقاف") && ft.indexOf("📍") < ft.indexOf("لإيقاف"), ft);
const ft2 = C.withFooter(`أهلاً\n\n💳 بطاقة الولاء: ${C.PUBLIC_BASE}/w/c/abc123`, { map_url: MAP, loyalty_every: 5 }, { card_token: "abc123" });
check("footer: a card already in the text is not repeated, its line gains the rule", (ft2.match(/w\/c\/abc123/g) ?? []).length === 1 && ft2.includes("بطاقة الولاء (4 غسلات والخامسة مجاناً):"), ft2);
{
  const sv = C.withFooter("مرحبا" + C.STOP_LINE, { map_url: "", loyalty_every: 0 }, { card_token: null }, C.saveLine("مغسلة التجوال"));
  check("footer: the save-our-number line, before the stop line", sv.includes("📲 احفظ رقمنا باسم «مغسلة التجوال»") && sv.indexOf("📲") < sv.indexOf("لإيقاف"), sv);
}
check("footer: no map set, no map line", !C.withFooter("x", { map_url: "", loyalty_every: 0 }, { card_token: "z" }).includes("📍"));
let bad = ""; try { await C.updateShop(1, { map_url: "javascript:alert(1)" }); } catch (e: any) { bad = String(e.message); }
check("map_url must be https", /https/.test(bad), bad);
await C.updateShop(1, { map_url: MAP, name: "مغسلة التجوال لغسيل السيارات" });
sent.length = 0;
C.setSender(async (_u, phone, text, kind) => { sent.push({ phone, text, kind }); });
const active = Number((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM carwash_customers WHERE user_id = 1 AND stage <> 9`)).rows[0]!.n);
const bc = await C.createBroadcast(1, "مساء الخير {name} من {shop}");
for (let i = 0; i < 6; i++) await ladder();
const bcSent = sent.filter((m) => m.text.startsWith("مساء الخير"));
const skippedBc = Number((await db.execute<{ n: number }>(sql`SELECT count(DISTINCT customer_id)::int AS n FROM carwash_messages WHERE user_id = 1 AND kind = ${C.bcKind(bc.id)} AND status = 'skipped'`)).rows[0]!.n);
check("broadcast reaches every customer still on the list once; «إيقاف» is skipped, not sent", bcSent.length + skippedBc === active && skippedBc >= 1 && new Set(bcSent.map((m) => m.phone)).size === bcSent.length, { got: bcSent.length, skippedBc, active });
check("broadcast goes as a follow-up (firewall pacing), named, with card, map and stop line", bcSent.every((m) => m.kind === "followup" && m.text.includes("مغسلة التجوال لغسيل السيارات") && m.text.includes("📍 موقعنا") && m.text.includes("بطاقة الولاء") && m.text.includes("إيقاف")), bcSent[0]);
const lb = (await C.listBroadcasts(1)).find((x: any) => x.id === bc.id);
check("broadcast closes itself when done and counts what went", lb && !lb.active && Number(lb.sent) === bcSent.length && Number(lb.skipped) === skippedBc, lb);
// Owner 2026-12-06: no burst, and no customer gets two marketing messages within a day.
C.pacing.restHours = 24; C.pacing.broadcastPerTick = 2;
const bc3 = await C.createBroadcast(1, "رسالة ثالثة {name}");
sent.length = 0;
await ladder();
check("paced broadcast: someone who just had a follow-up is held for a day", sent.filter((m) => m.text.startsWith("رسالة ثالثة")).length === 0, sent.length);
check("paced broadcast stays open for them", (await C.listBroadcasts(1)).find((x: any) => x.id === bc3.id)?.active === true);
await C.runLadder(Date.now() + 25 * 3_600_000, { ignoreHours: true, ignoreConnection: true, userId: 1 });
const third = sent.filter((m) => m.text.startsWith("رسالة ثالثة"));
check("paced broadcast: a day later, at most two per pass", third.length >= 1 && third.length <= 2, third.length);
await C.stopBroadcast(1, bc3.id);
C.pacing.restHours = 0; C.pacing.broadcastPerTick = 5;
const bc2 = await C.createBroadcast(1, "ثانية");
check("a broadcast can be stopped", (await C.stopBroadcast(1, bc2.id)) && (await C.stopBroadcast(2, bc2.id)) === false);
let empty = ""; try { await C.createBroadcast(1, "  "); } catch (e: any) { empty = String(e.message); }
check("an empty broadcast is refused", !!empty);
await db.execute(sql`DELETE FROM carwash_broadcasts WHERE user_id = 1`);

const st = await C.stats(1);
check("stats count customers, visits and invites", Number(st.customers) === 10 && Number(st.referrals) === 1 && Number(st.visits_30d) >= 6, st);

await db.execute(sql`DELETE FROM carwash_coupons WHERE user_id = 1`);
{
  const firsts = (await db.execute<{ n: number }>(sql`SELECT count(DISTINCT customer_id)::int AS n FROM carwash_messages WHERE user_id = 1 AND status = 'sent' AND detail LIKE ${"%احفظ رقمنا%"}`)).rows[0]!.n;
  const twice = (await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM (SELECT customer_id FROM carwash_messages WHERE user_id = 1 AND status = 'sent' AND detail LIKE ${"%احفظ رقمنا%"} GROUP BY 1 HAVING count(*) > 1) x`)).rows[0]!.n;
  check("save-our-number: asked once per customer, never twice", Number(firsts) > 0 && Number(twice) === 0, { firsts, twice });
}
// ── The number's pace (owner, 2026-12-06): never more than 2 in 8 minutes, random gaps ──
{
  C.pacing.windowMs = 8 * 60_000;
  const now = Date.now();
  const w = await C.waitFor(1, now);
  check("pace: two sent just now → the third waits about eight minutes", w > 7 * 60_000 && w <= 8 * 60_000, w);
  check("pace: nine minutes later the number is free again", (await C.waitFor(1, now + 9 * 60_000)) === 0);
  C.pacing.windowMs = 0;
  C.pacing.gapMs = [90_000, 230_000];
  const g = await C.waitFor(1, now);
  check("pace: a random gap after the last message (at least 90 s)", g > 0, g);
  C.pacing.gapMs = [0, 0];
}
// ── Warm-up and the day's cap (owner, 2026-12-07) ──
{
  await db.execute(sql`CREATE TABLE IF NOT EXISTS wa_session_events (id serial PRIMARY KEY, user_id integer NOT NULL, event varchar(32) NOT NULL, detail text, created_at timestamptz NOT NULL DEFAULT now())`);
  await db.execute(sql`DELETE FROM wa_session_events WHERE user_id = 1`);
  await db.execute(sql`INSERT INTO wa_session_events (user_id, event, detail, created_at) VALUES
    (1, 'reconnecting', 'loggedOut attempt 1, retry in 60s', now() - interval '2 hours'),
    (1, 'connected', '9715', now() - interval '1 hour'), (1, 'connected', '9715', now() - interval '10 minutes')`);
  const since = await C.linkedSince(1);
  check("warm-up: the link began at the first «connected» after the logout, not at a restart", since !== null && Math.abs(Date.now() - since - 3_600_000) < 60_000, since);
  C.pacing.warmupMs = 3 * 3_600_000;
  check("warm-up: no marketing in the first hours after a link", (await C.marketingAllowed(1)) === false);
  C.pacing.warmupMs = 0; C.pacing.dailyCaps = [1];
  check("day cap: marketing stops at the cap for the link's first day", (await C.marketingAllowed(1)) === false);
  C.pacing.dailyCaps = [10_000];
  check("day cap: under it, marketing may go", (await C.marketingAllowed(1)) === true);
  await db.execute(sql`DELETE FROM wa_session_events WHERE user_id = 1`);
}
// ── Referral goal (owner, 2026-12-06): every 5 friends who come and wash = a free wash ──
{
  await C.updateShop(1, { referral_goal: 5 });
  const shopR = await C.getShop(1);
  const host = (await C.checkIn(shopR, { name: "ريم", phone: "0505559000" })).customer;
  sent.length = 0;
  for (let i = 1; i <= 6; i++) await C.joinByInvite(host.referral_code, { name: `صديق${i}`, phone: `050555910${i}` });
  check("referral goal: signing up alone counts nothing", (await C.referralOf(shopR, host)).arrived === 0);
  check("referral goal: the friend's own gift is the sign-up offer", sent.some((m) => m.phone === "971505559101" && m.text.includes(shopR.signup_offer_label)), sent.map((m) => m.text).slice(0, 1));
  sent.length = 0;
  for (let i = 1; i <= 4; i++) await C.checkIn(shopR, { phone: `050555910${i}` });
  await new Promise((r) => setTimeout(r, 300));
  const prog = sent.filter((m) => m.phone === "971505559000");
  check("referral goal: the host hears each arrival — «4 من 5»", prog.length === 4 && prog.at(-1)!.text.includes("4 من 5") && prog.at(-1)!.text.includes("باقي 1"), prog.map((m) => m.text));
  await C.checkIn(shopR, { phone: "0505559101" });
  await new Promise((r) => setTimeout(r, 300));
  check("referral goal: a second visit by the same friend counts nothing", (await C.referralOf(shopR, host)).arrived === 4);
  sent.length = 0;
  await C.checkIn(shopR, { phone: "0505559105" });
  await new Promise((r) => setTimeout(r, 300));
  const won = (await db.execute<{ title: string }>(sql`SELECT title FROM carwash_coupons WHERE customer_id = ${host.id} AND kind = 'referral'`)).rows;
  check("referral goal: the 5th friend who washes → a free wash coupon, on its own", won.length === 1 && won[0]!.title === shopR.loyalty_reward_label && sent.some((m) => m.phone === "971505559000" && m.text.includes("مبروك")), { won, sent: sent.map((m) => m.text) });
  const ro = await C.referralOf(shopR, host);
  check("referral goal: the counter starts again", ro.arrived === 5 && ro.count === 0 && ro.left === 5 && ro.earned === 1, ro);
  check("referral goal: the card shows the progress", (await C.cardInfo(host.card_token!))?.referral?.earned === 1);
}

await db.execute(sql`DELETE FROM carwash_coupons WHERE user_id = 1`);
await db.execute(sql`DELETE FROM carwash_messages WHERE user_id = 1`);
await db.execute(sql`DELETE FROM carwash_visits WHERE user_id = 1`);
await db.execute(sql`DELETE FROM carwash_customers WHERE user_id = 1`);
await db.execute(sql`DELETE FROM carwash_shops WHERE user_id = 1`);
await db.execute(sql`DELETE FROM unsubscribed_phones WHERE user_id = 1 AND phone LIKE '97150555%'`);

console.log(`\n${pass} ok, ${fail} failed`);
process.exit(fail ? 1 : 0);
