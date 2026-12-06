// The customer's loyalty card: /w/c/:token, no sign-in, the token is the key.
// Stars toward the free wash, the member tier and its perk, live coupons, and
// the invite link. Installable to the home screen through its own manifest.
import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { Loader2, Car, Gift, Share2, Crown, Ticket, Sparkles, Copy } from "lucide-react";

type CardInfo = {
  shop: string; name: string; plate: string; visits: number; since: string;
  stamps: number; needed: number; left: number; reward: string; on: boolean; rewardsEarned: number; doubleDay: string | null;
  tier: { key: string; label: string; perk: string | null; next: { label: string; left: number } | null };
  tiers: Array<{ key: string; label: string; at: number; perk: string }>;
  coupons: Array<{ title: string; code: string; expires: string; kind: string }>;
  invite: string;
  referral?: { goal: number; arrived: number; count: number; left: number; earned: number; reward: string };
};

const NAVY = "#0b1f3a", AQUA = "#19b3e6";
const TIER_BG: Record<string, string> = {
  member: `linear-gradient(135deg, ${NAVY} 0%, #12335f 60%, #1b4d8a 100%)`,
  silver: "linear-gradient(135deg, #3b4656 0%, #6b7a8f 55%, #9aa8ba 100%)",
  gold: "linear-gradient(135deg, #5a3f0a 0%, #a8791c 50%, #d9ad4b 100%)",
  vip: "linear-gradient(135deg, #0a0a0f 0%, #1f1a2e 55%, #3a2d5c 100%)",
};

export default function Card() {
  const { token = "" } = useParams<{ token: string }>();
  const [d, setD] = useState<CardInfo | null>(null);
  const [bad, setBad] = useState(false);

  useEffect(() => {
    document.documentElement.lang = "ar"; document.documentElement.dir = "rtl";
    const head = document.head;
    document.querySelectorAll('link[rel="manifest"]').forEach((l) => l.remove());
    const add = (tag: string, attrs: Record<string, string>) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); el.setAttribute("data-card", "1"); head.appendChild(el); };
    add("link", { rel: "manifest", href: `/api/w/card/${token}/manifest.webmanifest` });
    add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
    add("meta", { name: "apple-mobile-web-app-title", content: "بطاقتي" });
    add("link", { rel: "apple-touch-icon", href: "/carwash-icon-192.png" });
    add("meta", { name: "theme-color", content: NAVY });
    fetch(`/api/w/card/${token}`).then(async (r) => { if (!r.ok) throw new Error(); const x = await r.json(); setD(x); document.title = `بطاقة ${x.shop}`; }).catch(() => setBad(true));
    return () => { document.querySelectorAll("[data-card]").forEach((e) => e.remove()); };
  }, [token]);

  const share = async () => {
    if (!d) return;
    const text = `جرّب ${d.shop} وخذ هدية على أول زيارة من طرفي 🎁\n${d.invite}`;
    if (navigator.share) { try { await navigator.share({ text }); return; } catch { /* closed */ } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
  };

  if (bad) return <Shell><p className="text-center text-lg text-white">البطاقة غير موجودة.</p></Shell>;
  if (!d) return <Shell><Loader2 className="w-8 h-8 mx-auto animate-spin text-white/60" /></Shell>;

  const slots = Array.from({ length: d.needed + 1 }, (_, i) => i);
  const freeLive = d.coupons.find((c) => c.kind === "loyalty");

  return (
    <Shell>
      <div className="w-full max-w-md space-y-4">
        {/* the card */}
        <div className="relative overflow-hidden rounded-[28px] p-6 text-white shadow-2xl" style={{ background: TIER_BG[d.tier.key] ?? TIER_BG.member }}>
          <div className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-20 -right-10 h-56 w-56 rounded-full" style={{ background: `${AQUA}33`, filter: "blur(40px)" }} />
          <div className="relative flex items-start justify-between">
            <div>
              <p className="text-sm text-white/70">بطاقة الولاء</p>
              <p className="text-2xl font-extrabold leading-tight">{d.shop}</p>
            </div>
            <span className="flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-sm font-bold backdrop-blur">
              <Crown className="w-4 h-4" />{d.tier.label}
            </span>
          </div>
          <div className="relative mt-6 flex items-end justify-between">
            <div>
              <p className="text-xl font-bold">{d.name || "عميلنا العزيز"}</p>
              {d.plate && <p className="mt-0.5 text-sm tracking-wider text-white/80" dir="ltr">{d.plate}</p>}
            </div>
            <div className="text-left">
              <p className="text-3xl font-black">{d.visits}</p>
              <p className="text-xs text-white/70">زيارة منذ {d.since}</p>
            </div>
          </div>
          {d.tier.perk && <p className="relative mt-4 rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold">ميزتك الدائمة: {d.tier.perk}</p>}
        </div>

        {/* stamps */}
        {d.on && (
          <div className="rounded-3xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <p className="font-extrabold text-slate-900">نجومك</p>
              <p className="text-sm text-slate-500">{d.stamps} من {d.needed}</p>
            </div>
            <div className="mt-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(slots.length, 6)}, minmax(0, 1fr))` }}>
              {slots.map((i) => {
                const last = i === d.needed, filled = i < d.stamps;
                return (
                  <div key={i} className="aspect-square rounded-2xl flex items-center justify-center border-2"
                    style={last ? { borderColor: "#f59e0b", background: "#fffbeb" } : filled ? { borderColor: AQUA, background: AQUA } : { borderColor: "#e2e8f0", background: "#f8fafc" }}>
                    {last ? <Gift className="w-6 h-6 text-amber-500" /> : <Car className={filled ? "w-6 h-6 text-white" : "w-6 h-6 text-slate-300"} />}
                  </div>
                );
              })}
            </div>
            <p className="mt-4 text-center font-bold" style={{ color: NAVY }}>
              {freeLive ? `🎉 ${freeLive.title} بانتظارك!` : `باقي ${d.left} ${d.left === 1 ? "غسلة" : "غسلات"} و${d.reward} لك`}
            </p>
            {d.doubleDay && <p className="mt-2 flex items-center justify-center gap-1 text-sm text-amber-700"><Sparkles className="w-4 h-4" />كل يوم {d.doubleDay}: نجمتان على كل غسلة</p>}
            {d.rewardsEarned > 0 && <p className="mt-1 text-center text-xs text-slate-400">ربحت {d.rewardsEarned} {d.rewardsEarned === 1 ? "مكافأة" : "مكافآت"} حتى الآن</p>}
          </div>
        )}

        {/* coupons */}
        {d.coupons.length > 0 && (
          <div className="rounded-3xl bg-white p-5 shadow-xl space-y-3">
            <p className="flex items-center gap-2 font-extrabold text-slate-900"><Ticket className="w-5 h-5" />كوبوناتك</p>
            {d.coupons.map((c) => (
              <div key={c.code} className="flex items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-bold text-amber-900">{c.title}</p>
                  {c.expires && <p className="text-xs text-amber-700">حتى {c.expires}</p>}
                </div>
                <button onClick={() => void navigator.clipboard?.writeText(c.code)} className="flex items-center gap-1 font-mono text-lg font-black tracking-widest text-amber-900" dir="ltr">
                  {c.code}<Copy className="w-4 h-4 opacity-60" />
                </button>
              </div>
            ))}
            <p className="text-center text-xs text-slate-500">أعطِ الاستقبال رقم هاتفك، ويُطبَّق الكوبون تلقائياً.</p>
          </div>
        )}

        {/* tiers */}
        {d.tiers.length > 0 && (
          <div className="rounded-3xl bg-white p-5 shadow-xl">
            <p className="flex items-center gap-2 font-extrabold text-slate-900"><Crown className="w-5 h-5" />مستويات العضوية</p>
            {d.tier.next && <p className="mt-1 text-sm text-slate-500">باقي {d.tier.next.left} {d.tier.next.left === 1 ? "زيارة" : "زيارات"} للمستوى {d.tier.next.label}</p>}
            <div className="mt-3 space-y-2">
              {d.tiers.map((t) => {
                const reached = d.visits >= t.at;
                return (
                  <div key={t.key} className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ background: reached ? "#ecfdf5" : "#f8fafc" }}>
                    <span className="w-14 shrink-0 rounded-lg py-1 text-center text-xs font-bold text-white" style={{ background: TIER_BG[t.key] }}>{t.label}</span>
                    <span className="flex-1 text-sm text-slate-700">{t.perk}</span>
                    <span className="text-xs text-slate-400">{reached ? "✓" : `${t.at} زيارة`}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {d.referral && d.referral.goal > 0 && (
          <div className="rounded-3xl bg-white p-5 shadow-xl">
            <p className="flex items-center gap-2 font-extrabold text-slate-900"><Share2 className="w-5 h-5" />ادعُ أصدقاءك</p>
            <p className="mt-1 text-sm text-slate-500">كل {d.referral.goal} أصدقاء يغسلون عندنا من رابطك = {d.referral.reward} لك تلقائياً</p>
            <div className="mt-4 flex justify-center gap-2">
              {Array.from({ length: d.referral.goal }, (_, i) => (
                <span key={i} className="flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold"
                  style={{ background: i < d.referral!.count ? AQUA : "#e2e8f0", color: i < d.referral!.count ? "white" : "#94a3b8" }}>
                  {i < d.referral!.count ? "✓" : i + 1}
                </span>
              ))}
            </div>
            <p className="mt-3 text-center font-bold" style={{ color: NAVY }}>وصل {d.referral.count} من {d.referral.goal} — باقي {d.referral.left}</p>
            {d.referral.earned > 0 && <p className="mt-1 text-center text-xs text-slate-400">ربحت من الدعوات {d.referral.earned} {d.referral.earned === 1 ? "مرة" : "مرات"}</p>}
            <p className="mt-2 text-center text-xs text-slate-400">يُحسب الصديق حين يصل ويغسل سيارته، لا عند التسجيل فقط.</p>
          </div>
        )}

        <button onClick={share} className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-lg font-bold text-white shadow-xl" style={{ background: AQUA }}>
          <Share2 className="w-5 h-5" />ادعُ صديقاً واحصل على هدية
        </button>
        <p className="pb-4 text-center text-xs text-white/50">احفظ البطاقة: «مشاركة ← إضافة إلى الشاشة الرئيسية»</p>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-[100dvh] flex items-start justify-center p-4 pt-8" style={{ background: `linear-gradient(160deg, ${NAVY}, #12335f)` }} dir="rtl">
      {children}
    </div>
  );
}
