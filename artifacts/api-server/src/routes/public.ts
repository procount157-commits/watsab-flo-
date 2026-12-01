import { Router } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getQr, initWhatsApp, getStatus, isLinked, requestPairingCode } from "../lib/whatsapp";
import { readSettings } from "../lib/settings";

const router = Router();

// When each account was last woken from its link, and the codes asked for from it.
const lastWake = new Map<number, number>();
const codeAsks = new Map<number, number[]>();

/**
 * Public uptime ping — no authentication required.
 * Use this URL with UptimeRobot / BetterUptime / any external monitor
 * to keep the server alive 24/7 and prevent Replit Autoscale scale-to-zero.
 *
 * Monitor URL: GET https://<your-domain>/api/ping
 * Recommended interval: every 5 minutes
 */
router.get("/ping", (_req, res) => {
  res.json({ ok: true, ts: Date.now(), uptime: Math.round(process.uptime()) });
});

router.get("/settings", (_req, res) => {
  const s = readSettings();
  res.json({
    whatsappNumber: s.whatsappNumber,
    heroTitleAr:    s.heroTitleAr,
    heroTitleEn:    s.heroTitleEn,
    heroSubAr:      s.heroSubAr,
    heroSubEn:      s.heroSubEn,
  });
});

/**
 * Public QR endpoint — no authentication required.
 * Used by the /wa/:token page so the subscriber can connect their WhatsApp
 * without needing to log in to the dashboard.
 *
 * ?force=1 → asks for the next QR now instead of waiting for it (never unlinks)
 */
router.get("/whatsapp/qr-public/:token", async (req, res) => {
  const { token } = req.params;
  const force = req.query["force"] === "1";

  if (!token || token.length < 10) {
    return res.status(400).json({ error: "رمز غير صالح" });
  }

  const [user] = await db
    .select({
      id:          usersTable.id,
      qrDisabled:  usersTable.qrDisabled,
      currentQr:   usersTable.currentQr,
      qrExpiresAt: usersTable.qrExpiresAt,
    })
    .from(usersTable)
    .where(eq(usersTable.connectToken, token));

  if (!user) {
    return res.status(404).json({ error: "الرابط غير صالح أو منتهي الصلاحية" });
  }

  if (user.qrDisabled) {
    return res.status(403).json({ error: "ربط الواتساب معطّل لهذا الحساب. تواصل مع الدعم للتفعيل." });
  }

  // Starts the session when it is down. «force» only skips the wait before the
  // next QR: whoever holds this link must never be able to unlink a paired number.
  const current = getStatus(user.id);
  const wake = current.status === "disconnected" || (force && current.status === "reconnecting" && !(await isLinked(user.id)));
  if (wake && Date.now() - (lastWake.get(user.id) ?? 0) > 20_000) {
    lastWake.set(user.id, Date.now());
    initWhatsApp(user.id).catch(() => {});
  }

  // Wait up to 5 s for a QR or connected state — polling every 200 ms.
  // This avoids returning null immediately when the socket just started.
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const s = getStatus(user.id);
    const q = getQr(user.id);
    if (s.connected || q.qr) break;
    await new Promise((r) => setTimeout(r, 200));
  }

  const qrData = getQr(user.id);
  const status  = getStatus(user.id);

  // Fall back to DB-persisted QR (covers multi-instance / autoscale scenarios)
  let qrImage = qrData.qr;
  if (!qrImage && user.currentQr && user.qrExpiresAt && user.qrExpiresAt > new Date()) {
    qrImage = user.currentQr;
  }

  res.json({
    qr:        qrImage,
    status:    qrData.status,
    connected: status.connected,
    phone:     status.phone,
    name:      status.name,
  });
});

/**
 * The 8-letter code, for someone who opened the link on the very phone to be
 * linked and so cannot scan it. Refused while the number is linked.
 */
router.post("/whatsapp/qr-public/:token/code", async (req, res) => {
  const { token } = req.params;
  const phone = String(req.body?.phone ?? "").replace(/\D/g, "").replace(/^00/, "").replace(/^0(?=5\d{8}$)/, "971").replace(/^(?=5\d{8}$)/, "971");
  if (!token || token.length < 10) return res.status(400).json({ error: "رمز غير صالح" });
  if (phone.length < 10 || phone.length > 15) return res.status(400).json({ error: "اكتب رقم الواتساب كاملاً" });
  const [user] = await db.select({ id: usersTable.id, qrDisabled: usersTable.qrDisabled }).from(usersTable).where(eq(usersTable.connectToken, token));
  if (!user) return res.status(404).json({ error: "الرابط غير صالح أو منتهي الصلاحية" });
  if (user.qrDisabled) return res.status(403).json({ error: "ربط الواتساب معطّل لهذا الحساب. تواصل مع الدعم للتفعيل." });
  const st = getStatus(user.id);
  if (st.connected) return res.status(409).json({ error: "الواتساب مربوط بالفعل" });
  if (await isLinked(user.id)) return res.status(409).json({ error: "الرقم مربوط ويعيد الاتصال — انتظر قليلاً" });
  const asks = (codeAsks.get(user.id) ?? []).filter((t) => t > Date.now() - 10 * 60_000);
  if (asks.length >= 4) return res.status(429).json({ error: "طلبات كثيرة — انتظر عشر دقائق" });
  asks.push(Date.now()); codeAsks.set(user.id, asks);
  try { res.json({ code: await requestPairingCode(user.id, phone) }); }
  catch (err: any) { res.status(500).json({ error: err?.message ?? "فشل توليد رمز الربط" }); }
});

export default router;
