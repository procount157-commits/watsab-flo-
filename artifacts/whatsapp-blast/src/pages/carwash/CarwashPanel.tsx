import ConnectLinkCard from "@/components/ConnectLinkCard";
// The wash owner's panel inside Flow Hub: the front-desk link, the numbers,
// the customers, the messages of the follow-up ladder, and what went out.
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Car, Copy, ExternalLink, RefreshCw, Users, CalendarCheck, Repeat, Gift, Send, QrCode, AlertTriangle, Loader2, Search, CheckCircle2, Ticket, Plus, Download, Star, Crown, CreditCard,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Shop = {
  name: string; kiosk_token: string; kiosk_url: string; automation_on: boolean;
  welcome_tpl: string; reminder_tpl: string; offer1_tpl: string; offer2_tpl: string; referral_thanks_tpl: string;
  reminder_days: number; offer1_days: number; offer2_days: number; offer1_label: string; offer2_label: string; loyalty_every: number;
  join_url: string; signup_on: boolean; signup_offer_label: string; coupon_valid_days: number;
  loyalty_reward_label: string; loyalty_reward_days: number; double_stamp_dow: number;
  followup_dow?: number; referral_goal?: number;
  tiers_on: boolean; tier_silver: number; tier_gold: number; tier_vip: number;
  tier_silver_perk: string; tier_gold_perk: string; tier_vip_perk: string; map_url: string;
};
type ShopResp = { shop: Shop; defaults: Record<string, string>; whatsapp: { connected: boolean; phone: string | null } };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: "include", headers: { "Content-Type": "application/json" }, ...init });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as any)?.error || "تعذّر الطلب");
  return d as T;
}

const STAGE_AR: Record<number, string> = { 0: "زار مؤخراً", 1: "أُرسل التذكير", 2: "أُرسل العرض الأول", 3: "أُرسل العرض الثاني", 9: "أوقف الرسائل" };
const KIND_AR: Record<string, string> = { welcome: "ترحيب", reminder: "تذكير", offer1: "العرض الأول", offer2: "العرض الثاني", referral_thanks: "شكر على دعوة", referral_welcome: "ترحيب بمدعو", signup_welcome: "ترحيب بتسجيل ذاتي", card: "بطاقة الولاء", reward_reminder: "تذكير بالمكافأة" };
const COUPON_AR: Record<string, string> = { signup: "تسجيل ذاتي", referral: "دعوة", offer1: "العرض الأول", offer2: "العرض الثاني", campaign: "حملة", loyalty: "مكافأة الولاء" };
const SOURCE_AR: Record<string, string> = { kiosk: "الاستقبال", qr: "QR", referral: "دعوة", campaign: "حملة" };
type Bc = { id: number; text: string; active: boolean; created_at: string; done_at: string | null; audience: number; sent: number; skipped: number };
const STATUS_AR: Record<string, string> = { sent: "أُرسلت", failed: "فشلت", skipped: "مؤجلة/متجاوزة" };

function fillPreview(tpl: string, v: Record<string, string>) {
  return tpl.replace(/\{([^{}\s]+)\}/g, (_, k) => v[k] ?? "");
}

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString("ar-AE", { day: "numeric", month: "short" }) : "—");

export default function CarwashPanel() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"loyalty" | "customers" | "coupons" | "referrals" | "messages" | "log">("loyalty");
  const shopQ = useQuery({ queryKey: ["carwash-shop"], queryFn: () => api<ShopResp>("/api/carwash/shop") });
  const statsQ = useQuery({ queryKey: ["carwash-stats"], queryFn: () => api<Record<string, number>>("/api/carwash/stats"), refetchInterval: 30_000 });
  const [qrBust, setQrBust] = useState(0);

  const rotateJoin = useMutation({
    mutationFn: () => api<{ shop: Shop }>("/api/carwash/shop/rotate-join", { method: "POST" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["carwash-shop"] }); setQrBust(Date.now()); toast.success("رمز QR جديد — اطبعه من جديد، القديم توقف"); },
  });
  const rotate = useMutation({
    mutationFn: () => api<{ shop: Shop }>("/api/carwash/shop/rotate-kiosk", { method: "POST" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["carwash-shop"] }); setQrBust(Date.now()); toast.success("رابط جديد — الرابط القديم توقف عن العمل"); },
  });

  if (shopQ.isLoading) return <div className="flex items-center justify-center py-24 text-muted-foreground"><Loader2 className="w-6 h-6 animate-spin" /></div>;
  if (shopQ.error || !shopQ.data) return <p className="p-6 text-destructive">{String((shopQ.error as Error)?.message ?? "تعذّر التحميل")}</p>;
  const { shop, whatsapp } = shopQ.data;
  const s = statsQ.data ?? {};

  const copy = (t: string) => { void navigator.clipboard.writeText(t).then(() => toast.success("نُسخ الرابط")); };

  return (
    <div className="space-y-6 p-4 sm:p-6" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img src="/carwash-icon-192.png" alt="" className="w-12 h-12 rounded-xl" />
          <div>
            <h1 className="text-2xl font-extrabold text-foreground">{shop.name || "مغسلتي"}</h1>
            <p className="text-sm text-muted-foreground">Flow Car Wash — زبائنك يرجعون وحدهم</p>
          </div>
        </div>
        <span className={cn("rounded-full px-3 py-1 text-sm font-semibold", shop.automation_on ? "bg-green-500/15 text-green-600" : "bg-muted text-muted-foreground")}>
          {shop.automation_on ? "المتابعة التلقائية تعمل" : "المتابعة التلقائية متوقفة"}
        </span>
      </div>

      {!whatsapp.connected && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4">
          <p className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-semibold"><AlertTriangle className="w-5 h-5" />واتساب المغسلة غير مربوط — لن تخرج أي رسالة حتى تربطه.</p>
          <Link href="/connect" className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-white">ربط الواتساب الآن</Link>
        </div>
      )}

      {!whatsapp.connected && <ConnectLinkCard />}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground"><QrCode className="w-5 h-5" />رابط الاستقبال (للآيباد أو الجوال عند الكاونتر)</h2>
          <p className="mt-1 text-sm text-muted-foreground">يعمل بدون تسجيل دخول. افتحه على جهاز الاستقبال، ثم «مشاركة ← إضافة إلى الشاشة الرئيسية» ليصير تطبيقاً.</p>
          <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
            <img src={`/api/carwash/shop/qr.png?b=${qrBust}`} alt="رمز رابط الاستقبال" className="w-40 h-40 rounded-xl border border-border bg-white p-1" />
            <div className="flex-1 space-y-3 min-w-0">
              <code className="block truncate rounded-xl bg-muted px-3 py-2 text-sm" dir="ltr">{shop.kiosk_url}</code>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => copy(shop.kiosk_url)} className="flex items-center gap-1 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"><Copy className="w-4 h-4" />نسخ</button>
                <a href={shop.kiosk_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm font-semibold"><ExternalLink className="w-4 h-4" />فتح</a>
                <button onClick={() => { if (confirm("الرابط الحالي سيتوقف، وتحتاج فتح الجديد على جهاز الاستقبال. متابعة؟")) rotate.mutate(); }}
                  className="flex items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground"><RefreshCw className="w-4 h-4" />رابط جديد</button>
              </div>
            </div>
          </div>
          <div className="mt-4 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2">
            <p className="text-sm font-bold text-foreground">🔎 رابط فحص الكاونتر — اكتب رقم الزبون: هل عنده غسلة مجانية؟ هل جاء من طرف صديق؟</p>
            <code className="block truncate rounded-xl bg-muted px-3 py-2 text-sm" dir="ltr">{shop.kiosk_url.replace("/w/", "/w/d/")}</code>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => copy(shop.kiosk_url.replace("/w/", "/w/d/"))} className="flex items-center gap-1 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"><Copy className="w-4 h-4" />نسخ</button>
              <a href={shop.kiosk_url.replace("/w/", "/w/d/")} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm font-semibold"><ExternalLink className="w-4 h-4" />فتح</a>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[
            { k: "customers", l: "الزبائن", i: Users },
            { k: "visits_today", l: "زيارات اليوم", i: CalendarCheck },
            { k: "returning", l: "رجعوا مرة ثانية", i: Repeat },
            { k: "referrals", l: "جاؤوا بدعوة", i: Gift },
            { k: "sent_30d", l: "رسائل (30 يوماً)", i: Send },
            { k: "offers_used_30d", l: "عروض استُعملت", i: CheckCircle2 },
            { k: "self_signups", l: "سجّلوا بالـ QR", i: QrCode },
            { k: "coupons_live", l: "كوبونات سارية", i: Ticket },
            { k: "rewards_30d", l: "غسلات مجانية ربحوها", i: Star },
            { k: "rewards_used_30d", l: "مجانية استُعملت", i: Gift },
          ].map(({ k, l, i: I }) => (
            <div key={k} className="rounded-2xl border border-border bg-card p-3">
              <I className="w-4 h-4 text-muted-foreground" />
              <p className="mt-1 text-2xl font-extrabold text-foreground">{statsQ.isLoading ? "…" : Number(s[k] ?? 0)}</p>
              <p className="text-xs text-muted-foreground">{l}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5">
        <h2 className="flex items-center gap-2 text-lg font-bold text-foreground"><CreditCard className="w-5 h-5" />رابط بطاقات الولاء (QR للزبائن)</h2>
        <p className="mt-1 text-sm text-muted-foreground">اطبعه وعلّقه عند الاستقبال أو انشره. يمسحه الزبون بجواله، يكتب اسمه ورقمه ولوحته، فتُفتح له بطاقة ولاء رقمية فيها نجومه ومستواه، ويصله كود «{shop.signup_offer_label}» على واتساب. ومن عنده بطاقة يضغط «عندي بطاقة» فتصله على واتساب.</p>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
          <img src={`/api/carwash/shop/join-qr.png?b=${qrBust}`} alt="رمز تسجيل الزبائن" className="w-40 h-40 rounded-xl border border-border bg-white p-1" />
          <div className="flex-1 space-y-3 min-w-0">
            <code className="block truncate rounded-xl bg-muted px-3 py-2 text-sm" dir="ltr">{shop.join_url}</code>
            <div className="flex flex-wrap gap-2">
              <a href="/api/carwash/shop/join-qr.png?download=1" className="flex items-center gap-1 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"><QrCode className="w-4 h-4" />تنزيل الرمز للطباعة</a>
              <button onClick={() => copy(shop.join_url)} className="flex items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm font-semibold"><Copy className="w-4 h-4" />نسخ الرابط</button>
              <button onClick={() => { if (confirm("الرمز المطبوع الحالي سيتوقف. متابعة؟")) rotateJoin.mutate(); }}
                className="flex items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground"><RefreshCw className="w-4 h-4" />رمز جديد</button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1 w-fit">
        {([["loyalty", "الولاء"], ["customers", "الزبائن"], ["coupons", "الكوبونات"], ["referrals", "الدعوات"], ["messages", "الرسائل والعروض"], ["log", "سجل الإرسال"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cn("rounded-lg px-4 py-2 text-sm font-semibold", tab === k ? "bg-card shadow text-foreground" : "text-muted-foreground")}>{l}</button>
        ))}
      </div>

      {tab === "loyalty" && <Loyalty shop={shop} />}
      {tab === "customers" && <Customers />}
      {tab === "coupons" && <Coupons />}
      {tab === "referrals" && <Referrals />}
      {tab === "messages" && <Messages shop={shop} defaults={shopQ.data.defaults} />}
      {tab === "log" && <Log />}
    </div>
  );
}

function Customers() {
  const [q, setQ] = useState("");
  const [deb, setDeb] = useState("");
  useEffect(() => { const t = setTimeout(() => setDeb(q), 300); return () => clearTimeout(t); }, [q]);
  const cq = useQuery({ queryKey: ["carwash-customers", deb], queryFn: () => api<any[]>(`/api/carwash/customers?q=${encodeURIComponent(deb)}`), refetchInterval: 30_000 });
  return (
    <div className="rounded-2xl border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border p-3">
        <Search className="w-4 h-4 text-muted-foreground" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم أو الرقم أو اللوحة" className="flex-1 bg-transparent text-sm outline-none" />
        <span className="text-xs text-muted-foreground">{cq.data?.length ?? 0}</span>
        <a href="/api/carwash/customers.vcf" download title="ملف واحد بكل الزبائن: افتحه على جوال المغسلة فتُحفظ الأرقام كلها"
          className="flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted whitespace-nowrap">📇 حفظ الأرقام في الجوال</a>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-muted-foreground"><tr className="text-right">
            {["الاسم", "الهاتف", "اللوحة", "الزيارات", "النجوم", "المستوى", "آخر زيارة", "الحالة", "دعا", "المصدر", "البطاقة"].map((h) => <th key={h} className="px-3 py-2 font-semibold whitespace-nowrap">{h}</th>)}
          </tr></thead>
          <tbody>
            {(cq.data ?? []).map((c) => (
              <tr key={c.id} className="border-t border-border">
                <td className="px-3 py-2 font-semibold">{c.name || "—"}{c.referred_by_name && <span className="block text-xs text-muted-foreground">بدعوة من {c.referred_by_name}</span>}</td>
                <td className="px-3 py-2" dir="ltr">+{c.phone}</td>
                <td className="px-3 py-2">{c.plate || "—"}</td>
                <td className="px-3 py-2">{c.visits}</td>
                <td className="px-3 py-2 whitespace-nowrap text-amber-500">{"★".repeat(c.stamps || 0)}{c.rewards_earned ? <span className="text-xs text-muted-foreground"> ({c.rewards_earned} مكافأة)</span> : null}</td>
                <td className="px-3 py-2 whitespace-nowrap">{c.tier}</td>
                <td className="px-3 py-2 whitespace-nowrap">{fmt(c.last_visit_at)}</td>
                <td className="px-3 py-2 whitespace-nowrap">{STAGE_AR[c.stage] ?? c.stage}</td>
                <td className="px-3 py-2">{c.invited || 0}</td>
                <td className="px-3 py-2">{SOURCE_AR[c.source] ?? c.source}</td>
                <td className="px-3 py-2"><CardActions id={c.id} url={c.card_url} /></td>
              </tr>
            ))}
            {cq.data?.length === 0 && <tr><td colSpan={11} className="px-3 py-10 text-center text-muted-foreground"><Car className="w-6 h-6 mx-auto mb-2" />لا يوجد زبائن بعد — سجّل أول زبون من رابط الاستقبال.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Messages({ shop, defaults }: { shop: Shop; defaults: Record<string, string> }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Shop>(shop);
  useEffect(() => setF(shop), [shop]);
  const save = useMutation({
    mutationFn: (body: Partial<Shop>) => api<{ shop: Shop }>("/api/carwash/shop", { method: "PUT", body: JSON.stringify(body) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["carwash-shop"] }); toast.success("حُفظت الإعدادات"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const sample = useMemo(() => ({ name: "سالم", plate: "F 12345", shop: f.name || "مغسلتنا", link: "https://flow.getmihwar.com/w/r/ABCD2345", visits: "3", friend: "خالد", code: "K7M2QX", expires: "12 ديسمبر", card: "https://flow.getmihwar.com/w/c/3f9a0c" }), [f.name]);
  const input = "w-full rounded-xl border border-border bg-input px-3 py-2 text-sm";
  const steps: Array<{ key: keyof Shop; title: string; when: string; offer?: string; def: string }> = [
    { key: "welcome_tpl", title: "رسالة الترحيب", when: "فور التسجيل عند الاستقبال", def: defaults.welcome ?? "" },
    { key: "reminder_tpl", title: "التذكير ورابط الدعوة", when: (f.followup_dow ?? -1) >= 0 ? `أول ${DOWS[f.followup_dow!]} بعد ${f.reminder_days} أيام بلا زيارة` : `بعد ${f.reminder_days} أيام بلا زيارة`, def: defaults.reminder ?? "" },
    { key: "offer1_tpl", title: "المتابعة الثانية", when: (f.followup_dow ?? -1) >= 0 ? `${DOWS[f.followup_dow!]} التالي إن لم يرجع — بلا كوبون إن لم يكن فيها {code}` : `بعد ${f.offer1_days} يوماً بلا زيارة`, offer: f.offer1_label, def: defaults.offer1 ?? "" },
    { key: "offer2_tpl", title: "المتابعة الثالثة", when: (f.followup_dow ?? -1) >= 0 ? `${DOWS[f.followup_dow!]} الذي بعده إن لم يرجع` : `بعد ${f.offer2_days} يوماً بلا زيارة`, offer: f.offer2_label, def: defaults.offer2 ?? "" },
    { key: "referral_thanks_tpl", title: "شكر من دعا صديقاً", when: "عند أول زيارة للصديق", offer: f.offer1_label, def: defaults.referralThanks ?? "" },
  ];
  return (
    <div className="space-y-4">
      <Broadcasts />
      <div className="rounded-2xl border border-border bg-card p-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 sm:col-span-2"><span className="text-sm font-semibold">اسم المغسلة (يظهر في الرسائل)</span>
          <input className={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="space-y-1 sm:col-span-2"><span className="text-sm font-semibold">رابط موقع المغسلة (Google Maps) — يُضاف إلى كل رسالة</span>
          <input dir="ltr" className={input} placeholder="https://maps.google.com/..." value={f.map_url ?? ""} onChange={(e) => setF({ ...f, map_url: e.target.value })} /></label>
        <label className="flex items-center gap-3 sm:col-span-2 rounded-xl border border-border px-3">
          <input type="checkbox" className="w-5 h-5" checked={f.automation_on} onChange={(e) => setF({ ...f, automation_on: e.target.checked })} />
          <span className="text-sm font-semibold">تشغيل المتابعة التلقائية (التذكير والعروض)</span></label>
        {([["reminder_days", "التذكير بعد (أيام)"], ["offer1_days", "العرض الأول بعد (أيام)"], ["offer2_days", "العرض الثاني بعد (أيام)"], ["loyalty_every", "غسلة مجانية كل (0 = بدون)"]] as const).map(([k, l]) => (
          <label key={k} className="space-y-1"><span className="text-sm font-semibold">{l}</span>
            <input type="number" min={0} max={365} className={input} value={(f as any)[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) } as Shop)} /></label>
        ))}
        <label className="space-y-1 sm:col-span-2"><span className="text-sm font-semibold">يوم المتابعة الأسبوعية</span>
          <select className={input} value={f.followup_dow ?? -1} onChange={(e) => setF({ ...f, followup_dow: Number(e.target.value) })}>
            <option value={-1}>بدون — حسب الأيام</option>
            {DOWS.map((d, i) => <option key={i} value={i}>كل {d}</option>)}
          </select>
          <span className="text-xs text-muted-foreground">متابعة واحدة في الأسبوع لمن لم يرجع: تذكير، ثم «اشتقنا لك»، ثم العرض</span></label>
        <label className="space-y-1 sm:col-span-2"><span className="text-sm font-semibold">غسلة مجانية لكل كم صديق يصل ويغسل (0 = هدية لكل صديق)</span>
          <input type="number" min={0} max={50} className={input} value={f.referral_goal ?? 0} onChange={(e) => setF({ ...f, referral_goal: Number(e.target.value) })} />
          <span className="text-xs text-muted-foreground">يصل صاحب الرابط إشعار مع كل صديق: «وصل 2 من 5»</span></label>
        <label className="space-y-1 sm:col-span-2"><span className="text-sm font-semibold">العرض الأول (وهدية الدعوة)</span>
          <input className={input} value={f.offer1_label} onChange={(e) => setF({ ...f, offer1_label: e.target.value })} /></label>
        <label className="space-y-1 sm:col-span-2"><span className="text-sm font-semibold">العرض الثاني</span>
          <input className={input} value={f.offer2_label} onChange={(e) => setF({ ...f, offer2_label: e.target.value })} /></label>
        <label className="space-y-1 sm:col-span-2"><span className="text-sm font-semibold">خصم التسجيل الذاتي (QR)</span>
          <input className={input} value={f.signup_offer_label} onChange={(e) => setF({ ...f, signup_offer_label: e.target.value })} /></label>
        <label className="space-y-1"><span className="text-sm font-semibold">صلاحية الكوبون (أيام)</span>
          <input type="number" min={1} max={365} className={input} value={f.coupon_valid_days} onChange={(e) => setF({ ...f, coupon_valid_days: Number(e.target.value) })} /></label>
        <label className="flex items-center gap-3 rounded-xl border border-border px-3">
          <input type="checkbox" className="w-5 h-5" checked={f.signup_on} onChange={(e) => setF({ ...f, signup_on: e.target.checked })} />
          <span className="text-sm font-semibold">التسجيل الذاتي مفتوح</span></label>
      </div>

      <p className="text-xs text-muted-foreground">الكلمات بين القوسين تُستبدل تلقائياً: {"{name}"} الاسم، {"{plate}"} اللوحة، {"{shop}"} المغسلة، {"{link}"} رابط الدعوة، {"{visits}"} عدد الزيارات، {"{offer}"} العرض، {"{friend}"} الصديق، {"{code}"} كود الخصم، {"{expires}"} تاريخ انتهائه، {"{card}"} رابط بطاقة الولاء (إن لم تكتبه يُضاف تلقائياً مع نجوم الزبون). رسائل المتابعة تنتهي تلقائياً بسطر «لإيقاف الرسائل أرسل: إيقاف».</p>

      <div className="grid gap-4 lg:grid-cols-2">
        {steps.map((st) => (
          <div key={st.key} className="rounded-2xl border border-border bg-card p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div><p className="font-bold text-foreground">{st.title}</p><p className="text-xs text-muted-foreground">{st.when}</p></div>
              <button onClick={() => setF({ ...f, [st.key]: st.def } as Shop)} className="text-xs text-muted-foreground underline">النص الافتراضي</button>
            </div>
            <textarea rows={6} className={input + " leading-relaxed"} value={String(f[st.key])} onChange={(e) => setF({ ...f, [st.key]: e.target.value } as Shop)} />
            <div className="rounded-xl bg-green-500/10 p-3 text-sm whitespace-pre-wrap text-foreground/90">{fillPreview(String(f[st.key]), { ...sample, offer: st.offer ?? "" })}</div>
          </div>
        ))}
      </div>

      <div className="sticky bottom-3 flex justify-end">
        <button disabled={save.isPending} onClick={() => save.mutate(f)} className="rounded-xl bg-primary px-6 py-3 font-bold text-primary-foreground shadow-lg disabled:opacity-60">
          {save.isPending ? <Loader2 className="inline w-5 h-5 animate-spin" /> : "حفظ الإعدادات"}
        </button>
      </div>
    </div>
  );
}

/** One message to every customer: it leaves a few at a time, one every two minutes, under the firewall. */
function Broadcasts() {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const q = useQuery({ queryKey: ["carwash-bc"], queryFn: () => api<{ broadcasts: Bc[] }>("/api/carwash/broadcasts"), refetchInterval: 30_000 });
  const create = useMutation({
    mutationFn: () => api("/api/carwash/broadcasts", { method: "POST", body: JSON.stringify({ text }) }),
    onSuccess: () => { setText(""); qc.invalidateQueries({ queryKey: ["carwash-bc"] }); toast.success("بدأ الإرسال لكل الزبائن — رسالة كل دقيقتين"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const stop = useMutation({
    mutationFn: (id: number) => api(`/api/carwash/broadcasts/${id}/stop`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["carwash-bc"] }),
  });
  return (
    <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
      <div className="font-bold">رسالة لكل الزبائن</div>
      <p className="text-xs text-muted-foreground">تُضاف تلقائياً بطاقة الولاء الخاصة بكل زبون ورابط الموقع، وسطر الإيقاف. استعمل {"{name}"} لاسم الزبون و{"{shop}"} لاسم المغسلة.</p>
      <textarea className="w-full min-h-[120px] rounded-xl border border-border bg-input px-3 py-2 text-sm" value={text} onChange={(e) => setText(e.target.value)} placeholder="مساء الخير {name} 🌟 ..." />
      <button disabled={!text.trim() || create.isPending} onClick={() => create.mutate()} className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-bold text-primary-foreground disabled:opacity-60"><Send className="w-4 h-4" />أرسل لكل الزبائن</button>
      {(q.data?.broadcasts ?? []).map((b) => (
        <div key={b.id} className="rounded-xl border border-border p-3 text-sm space-y-1">
          <div className="whitespace-pre-wrap">{b.text}</div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>{b.active ? "يُرسل الآن" : "انتهى"}</span><span>أُرسلت {b.sent} من {b.audience}</span>{b.skipped ? <span>تخطّى {b.skipped}</span> : null}
            {b.active && <button onClick={() => stop.mutate(b.id)} className="rounded-lg border border-border px-2 py-1">أوقف</button>}
          </div>
        </div>
      ))}
    </div>
  );
}

function Log() {
  const lq = useQuery({ queryKey: ["carwash-log"], queryFn: () => api<any[]>("/api/carwash/messages"), refetchInterval: 30_000 });
  return (
    <div className="rounded-2xl border border-border bg-card divide-y divide-border">
      {(lq.data ?? []).map((m) => (
        <div key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", m.status === "sent" ? "bg-green-500/15 text-green-600" : m.status === "failed" ? "bg-red-500/15 text-red-600" : "bg-muted text-muted-foreground")}>{STATUS_AR[m.status] ?? m.status}</span>
          <span className="font-semibold">{KIND_AR[m.kind] ?? (m.kind.startsWith("bc:") ? "رسالة جماعية" : m.kind)}</span>
          <span>{m.name || "—"} <span className="text-muted-foreground" dir="ltr">+{m.phone}</span></span>
          <span className="text-muted-foreground mr-auto">{new Date(m.at).toLocaleString("ar-AE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
          {m.status !== "sent" && m.detail && <p className="w-full text-xs text-muted-foreground">{m.detail}</p>}
        </div>
      ))}
      {lq.data?.length === 0 && <p className="px-4 py-10 text-center text-muted-foreground">لم تخرج أي رسالة بعد.</p>}
    </div>
  );
}

function Coupons() {
  const qc = useQueryClient();
  const cq = useQuery({ queryKey: ["carwash-coupons"], queryFn: () => api<any[]>("/api/carwash/coupons"), refetchInterval: 30_000 });
  const [n, setN] = useState({ code: "", title: "", maxUses: 100, days: 30 });
  const [filter, setFilter] = useState<"live" | "all">("live");
  const create = useMutation({
    mutationFn: () => api("/api/carwash/coupons", { method: "POST", body: JSON.stringify(n) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["carwash-coupons"] }); setN({ code: "", title: "", maxUses: 100, days: 30 }); toast.success("أُنشئت الحملة"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const toggle = useMutation({
    mutationFn: (x: { id: number; active: boolean }) => api(`/api/carwash/coupons/${x.id}`, { method: "PATCH", body: JSON.stringify({ active: x.active }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["carwash-coupons"] }),
  });
  const rows = cq.data ?? [];
  const isCampaign = (r: any) => r.kind === "campaign" && !r.customer_id;
  const campaigns = rows.filter(isCampaign);
  const now = Date.now();
  const alive = (r: any) => r.active && r.used_count < r.max_uses && (!r.expires_at || new Date(r.expires_at).getTime() > now);
  const personal = rows.filter((r) => !isCampaign(r)).filter((r) => filter === "all" || alive(r));
  const input = "rounded-xl border border-border bg-input px-3 py-2 text-sm";
  const state = (r: any) => r.used_count >= r.max_uses ? "استُعمل" : !r.active ? "موقوف" : r.expires_at && new Date(r.expires_at).getTime() <= now ? "انتهى" : "ساري";
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <h3 className="font-bold text-foreground">حملة كوبون جديدة</h3>
        <p className="text-sm text-muted-foreground">كود واحد تنشره (منشور، ملصق، رسالة). كل من يسجّل برابط الحملة يحصل على كود شخصي منه، حتى يكتمل العدد أو تنتهي المدة.</p>
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto_auto_auto]">
          <input className={input + " uppercase"} dir="ltr" placeholder="EID30" value={n.code} onChange={(e) => setN({ ...n, code: e.target.value.toUpperCase() })} />
          <input className={input} placeholder="ما يحصل عليه الزبون: خصم 30% على الغسيل الكامل" value={n.title} onChange={(e) => setN({ ...n, title: e.target.value })} />
          <label className="flex items-center gap-1 text-xs text-muted-foreground">العدد<input type="number" className={input + " w-24"} value={n.maxUses} onChange={(e) => setN({ ...n, maxUses: Number(e.target.value) })} /></label>
          <label className="flex items-center gap-1 text-xs text-muted-foreground">أيام<input type="number" className={input + " w-20"} value={n.days} onChange={(e) => setN({ ...n, days: Number(e.target.value) })} /></label>
          <button onClick={() => create.mutate()} disabled={create.isPending} className="flex items-center justify-center gap-1 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"><Plus className="w-4 h-4" />إنشاء</button>
        </div>
        {campaigns.length > 0 && (
          <div className="divide-y divide-border rounded-xl border border-border">
            {campaigns.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="font-mono font-bold" dir="ltr">{c.code}</span>
                <span>{c.title}</span>
                <span className="text-muted-foreground">سُجّل {c.used_count} من {c.max_uses} — استُعمل {c.claimed_used}</span>
                <span className="text-muted-foreground">حتى {fmt(c.expires_at)}</span>
                <span className="mr-auto flex gap-2">
                  <button onClick={() => { void navigator.clipboard.writeText(c.link).then(() => toast.success("نُسخ رابط الحملة")); }} className="rounded-lg border border-border px-2 py-1 text-xs"><Copy className="inline w-3 h-3" /> الرابط</button>
                  <a href={`/api/carwash/shop/join-qr.png?c=${encodeURIComponent(c.code)}&download=1`} className="rounded-lg border border-border px-2 py-1 text-xs"><Download className="inline w-3 h-3" /> QR</a>
                  <button onClick={() => toggle.mutate({ id: c.id, active: !c.active })} className="rounded-lg border border-border px-2 py-1 text-xs">{c.active ? "إيقاف" : "تشغيل"}</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border p-3">
          <p className="font-bold text-foreground">كوبونات الزبائن الشخصية</p>
          <div className="flex gap-1 rounded-lg bg-muted p-0.5 text-xs">
            {([["live", "السارية"], ["all", "الكل"]] as const).map(([k, l]) => <button key={k} onClick={() => setFilter(k)} className={cn("rounded-md px-3 py-1", filter === k ? "bg-card shadow" : "text-muted-foreground")}>{l}</button>)}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground"><tr className="text-right">{["الكود", "العرض", "النوع", "الزبون", "ينتهي", "الحالة", ""].map((h) => <th key={h} className="px-3 py-2 font-semibold whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {personal.map((c) => (
                <tr key={c.id} className="border-t border-border">
                  <td className="px-3 py-2 font-mono font-bold" dir="ltr">{c.code}</td>
                  <td className="px-3 py-2">{c.title}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{COUPON_AR[c.kind] ?? c.kind}{c.campaign_code ? ` (${c.campaign_code})` : ""}</td>
                  <td className="px-3 py-2">{c.customer_name || "—"} <span className="text-muted-foreground" dir="ltr">{c.customer_phone ? `+${c.customer_phone}` : ""}</span></td>
                  <td className="px-3 py-2 whitespace-nowrap">{fmt(c.expires_at)}</td>
                  <td className="px-3 py-2">{state(c)}</td>
                  <td className="px-3 py-2">{alive(c) && <button onClick={() => toggle.mutate({ id: c.id, active: false })} className="text-xs text-muted-foreground underline">إلغاء</button>}</td>
                </tr>
              ))}
              {personal.length === 0 && <tr><td colSpan={7} className="px-3 py-10 text-center text-muted-foreground"><Ticket className="w-6 h-6 mx-auto mb-2" />لا توجد كوبونات {filter === "live" ? "سارية" : ""} بعد.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Referrals() {
  const rq = useQuery({ queryKey: ["carwash-referrals"], queryFn: () => api<any[]>("/api/carwash/referrals"), refetchInterval: 30_000 });
  const rows = rq.data ?? [];
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">كل زبون له رابط دعوة يصله في رسالة التذكير. من يسجّل من الرابط يُحفظ هنا برقمه وسيارته، ومن دعاه.</p>
      {rows.map((r) => (
        <div key={r.id} className="rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-3">
            <p className="font-bold text-foreground">{r.name || "—"}</p>
            <span className="text-sm text-muted-foreground" dir="ltr">+{r.phone}</span>
            {r.plate && <span className="text-sm text-muted-foreground">{r.plate}</span>}
            <span className="mr-auto rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">دعا {r.invited} — زار منهم {r.came}</span>
          </div>
          <div className="mt-3 divide-y divide-border rounded-xl border border-border">
            {(r.friends ?? []).map((f: any, i: number) => (
              <div key={i} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="font-semibold">{f.name || "—"}</span>
                <span className="text-muted-foreground" dir="ltr">+{f.phone}</span>
                <span>{f.plate || "—"}</span>
                <span className="text-muted-foreground">سجّل {fmt(f.joined)}</span>
                <span className="mr-auto">{f.visits > 0 ? `زار ${f.visits} مرة` : "لم يزر بعد"}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      {rows.length === 0 && <p className="rounded-2xl border border-border bg-card px-4 py-10 text-center text-muted-foreground"><Gift className="w-6 h-6 mx-auto mb-2" />لم يأتِ أحد من رابط دعوة بعد.</p>}
    </div>
  );
}

function CardActions({ id, url }: { id: number; url: string }) {
  const send = useMutation({
    mutationFn: () => api<{ message: string }>(`/api/carwash/customers/${id}/send-card`, { method: "POST" }),
    onSuccess: (d) => toast.success(d.message),
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <span className="flex gap-1 whitespace-nowrap">
      <a href={url} target="_blank" rel="noreferrer" className="rounded-lg border border-border px-2 py-1 text-xs"><ExternalLink className="inline w-3 h-3" /> فتح</a>
      <button onClick={() => { void navigator.clipboard.writeText(url).then(() => toast.success("نُسخ رابط البطاقة")); }} className="rounded-lg border border-border px-2 py-1 text-xs"><Copy className="inline w-3 h-3" /></button>
      <button disabled={send.isPending} onClick={() => send.mutate()} className="rounded-lg border border-border px-2 py-1 text-xs"><Send className="inline w-3 h-3" /> واتساب</button>
    </span>
  );
}

const DOWS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

function Loyalty({ shop }: { shop: Shop }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Shop>(shop);
  useEffect(() => setF(shop), [shop]);
  const bq = useQuery({ queryKey: ["carwash-loyalty"], queryFn: () => api<any>("/api/carwash/loyalty"), refetchInterval: 30_000 });
  const save = useMutation({
    mutationFn: (body: Partial<Shop>) => api<{ shop: Shop }>("/api/carwash/shop", { method: "PUT", body: JSON.stringify(body) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["carwash-shop"] }); qc.invalidateQueries({ queryKey: ["carwash-loyalty"] }); toast.success("حُفظ برنامج الولاء"); },
    onError: (e: Error) => toast.error(e.message),
  });
  const input = "w-full rounded-xl border border-border bg-input px-3 py-2 text-sm";
  const b = bq.data;
  const needed = f.loyalty_every > 1 ? f.loyalty_every - 1 : 0;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-5">
        {([["member", "عضو"], ["silver", "فضي"], ["gold", "ذهبي"], ["vip", "VIP"]] as const).map(([k, l]) => (
          <div key={k} className="rounded-2xl border border-border bg-card p-3">
            <Crown className="w-4 h-4 text-muted-foreground" />
            <p className="mt-1 text-2xl font-extrabold text-foreground">{b ? b.tiers[k] : "…"}</p>
            <p className="text-xs text-muted-foreground">{l}</p>
          </div>
        ))}
        <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3">
          <Star className="w-4 h-4 text-amber-500" />
          <p className="mt-1 text-2xl font-extrabold text-foreground">{b ? b.close : "…"}</p>
          <p className="text-xs text-muted-foreground">باقي لهم غسلة للمجانية</p>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <h3 className="flex items-center gap-2 font-bold text-foreground"><Star className="w-5 h-5" />بطاقة النجوم</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1"><span className="text-sm font-semibold">المكافأة كل (غسلة)</span>
            <input type="number" min={0} max={50} className={input} value={f.loyalty_every} onChange={(e) => setF({ ...f, loyalty_every: Number(e.target.value) })} />
            <span className="text-xs text-muted-foreground">{needed ? `${needed} غسلات مدفوعة، والـ ${f.loyalty_every} مكافأة` : "0 = البطاقة متوقفة"}</span></label>
          <label className="space-y-1"><span className="text-sm font-semibold">المكافأة</span>
            <input className={input} value={f.loyalty_reward_label} onChange={(e) => setF({ ...f, loyalty_reward_label: e.target.value })} /></label>
          <label className="space-y-1"><span className="text-sm font-semibold">صلاحية المكافأة (أيام)</span>
            <input type="number" min={1} max={365} className={input} value={f.loyalty_reward_days} onChange={(e) => setF({ ...f, loyalty_reward_days: Number(e.target.value) })} />
            <span className="text-xs text-muted-foreground">تذكير تلقائي قبل انتهائها بـ 5 أيام</span></label>
          <label className="space-y-1"><span className="text-sm font-semibold">يوم النجمتين</span>
            <select className={input} value={f.double_stamp_dow} onChange={(e) => setF({ ...f, double_stamp_dow: Number(e.target.value) })}>
              <option value={-1}>بدون</option>
              {DOWS.map((d, i) => <option key={i} value={i}>{d}</option>)}
            </select>
            <span className="text-xs text-muted-foreground">لتحريك يوم هادئ: كل غسلة فيه بنجمتين</span></label>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <label className="flex items-center gap-3">
          <input type="checkbox" className="w-5 h-5" checked={f.tiers_on} onChange={(e) => setF({ ...f, tiers_on: e.target.checked })} />
          <span className="flex items-center gap-2 font-bold text-foreground"><Crown className="w-5 h-5" />مستويات العضوية (حسب عدد الزيارات)</span>
        </label>
        <div className="grid gap-3 lg:grid-cols-3">
          {([["tier_silver", "tier_silver_perk", "فضي"], ["tier_gold", "tier_gold_perk", "ذهبي"], ["tier_vip", "tier_vip_perk", "VIP"]] as const).map(([at, perk, l]) => (
            <div key={at} className="rounded-xl border border-border p-3 space-y-2">
              <p className="font-bold">{l}</p>
              <label className="flex items-center gap-2 text-sm">من زيارة
                <input type="number" min={1} max={365} className={input + " w-24"} value={(f as any)[at]} onChange={(e) => setF({ ...f, [at]: Number(e.target.value) } as Shop)} /></label>
              <input className={input} value={(f as any)[perk]} onChange={(e) => setF({ ...f, [perk]: e.target.value } as Shop)} placeholder="الميزة الدائمة" />
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">الميزة تظهر للموظف عند الاستقبال في كل زيارة، وتظهر للزبون في بطاقته، ويصله تهنئة عند الترقية.</p>
        <div className="flex justify-end">
          <button disabled={save.isPending} onClick={() => save.mutate(f)} className="rounded-xl bg-primary px-6 py-3 font-bold text-primary-foreground disabled:opacity-60">
            {save.isPending ? <Loader2 className="inline w-5 h-5 animate-spin" /> : "حفظ برنامج الولاء"}
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card">
        <p className="border-b border-border p-3 font-bold text-foreground">أوفى الزبائن</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground"><tr className="text-right">{["الاسم", "الهاتف", "اللوحة", "الزيارات", "النجوم", "مكافآت", "المستوى", "البطاقة"].map((h) => <th key={h} className="px-3 py-2 font-semibold whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {(b?.top ?? []).map((c: any) => (
                <tr key={c.id} className="border-t border-border">
                  <td className="px-3 py-2 font-semibold">{c.name || "—"}</td>
                  <td className="px-3 py-2" dir="ltr">+{c.phone}</td>
                  <td className="px-3 py-2">{c.plate || "—"}</td>
                  <td className="px-3 py-2">{c.visits}</td>
                  <td className="px-3 py-2 text-amber-500 whitespace-nowrap">{"★".repeat(c.stamps)}<span className="text-muted-foreground">{"☆".repeat(Math.max(0, (b?.needed ?? 0) - c.stamps))}</span></td>
                  <td className="px-3 py-2">{c.rewards}</td>
                  <td className="px-3 py-2">{c.tier}</td>
                  <td className="px-3 py-2"><CardActions id={c.id} url={c.card} /></td>
                </tr>
              ))}
              {b?.top?.length === 0 && <tr><td colSpan={8} className="px-3 py-10 text-center text-muted-foreground"><CreditCard className="w-6 h-6 mx-auto mb-2" />لا توجد بطاقات بعد — أول زبون يسجّل تُفتح له بطاقته.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
