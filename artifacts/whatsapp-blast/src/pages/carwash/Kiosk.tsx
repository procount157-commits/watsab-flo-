// The data-collection link: an iPad or a phone at the counter, no sign-in.
// Three fields — name, phone, plate — and «تسجيل». Everything else (the
// welcome, the follow-ups, the offers) happens on the server.
// Installable from the browser (Add to Home Screen) through its own manifest.
import { useEffect, useRef, useState } from "react";
import { useParams } from "wouter";
import { CheckCircle2, Loader2, Phone, User, Car, RotateCcw, WifiOff, Users } from "lucide-react";

type Loyalty = {
  on: boolean; stamps: number; needed: number; left: number; reward: string; double: boolean;
  earned: { code: string; title: string; expires: string } | null;
  tier: { key: string; label: string; perk: string | null; next: { label: string; left: number } | null; upgraded: boolean };
};
type Done = { isNew: boolean; name: string; visits: number; offer: string | null; loyalty?: Loyalty; referredBy?: { name: string; counted: boolean } | null };

const NAVY = "#0b1f3a", AQUA = "#19b3e6";

function useInstallable(token: string, title: string) {
  useEffect(() => {
    const head = document.head;
    const add = (tag: string, attrs: Record<string, string>) => {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      el.setAttribute("data-kiosk", "1");
      head.appendChild(el);
    };
    document.querySelectorAll('link[rel="manifest"]').forEach((l) => l.setAttribute("data-was-manifest", l.getAttribute("href") ?? ""));
    document.querySelectorAll('link[rel="manifest"]').forEach((l) => l.remove());
    add("link", { rel: "manifest", href: `/api/w/kiosk/${token}/manifest.webmanifest` });
    add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
    add("meta", { name: "mobile-web-app-capable", content: "yes" });
    add("meta", { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" });
    add("meta", { name: "apple-mobile-web-app-title", content: title || "الاستقبال" });
    add("link", { rel: "apple-touch-icon", href: "/carwash-icon-192.png" });
    add("meta", { name: "theme-color", content: NAVY });
    document.title = `${title || "المغسلة"} — الاستقبال`;
    return () => { document.querySelectorAll("[data-kiosk]").forEach((e) => e.remove()); };
  }, [token, title]);
}

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any)?.error || "تعذّر الاتصال");
  return data as T;
}

export default function Kiosk() {
  const { token = "" } = useParams<{ token: string }>();
  const [shop, setShop] = useState<{ name: string } | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [plate, setPlate] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const phoneRef = useRef<HTMLInputElement>(null);
  const resetTimer = useRef<number | undefined>(undefined);

  useInstallable(token, shop?.name ?? "");

  useEffect(() => {
    document.documentElement.lang = "ar"; document.documentElement.dir = "rtl";
    call<{ name: string }>(`/api/w/kiosk/${token}`).then(setShop).catch((e) => setBad(e.message));
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [token]);

  const reset = () => {
    window.clearTimeout(resetTimer.current);
    setPhone(""); setName(""); setPlate(""); setErr(null); setDone(null);
    setTimeout(() => phoneRef.current?.focus(), 50);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErr(null);
    if (phone.replace(/\D/g, "").length < 9) { setErr("اكتب رقم الهاتف كاملاً"); return; }
    setBusy(true);
    try {
      const r = await call<Done & { ok: boolean }>(`/api/w/kiosk/${token}/checkin`, { phone, name, plate });
      setDone(r);
      resetTimer.current = window.setTimeout(reset, r.offer || r.loyalty?.earned || r.loyalty?.tier.perk || r.referredBy ? 12000 : 6000);
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(false); }
  };

  const field = "w-full rounded-2xl border-2 border-slate-200 bg-white px-5 py-4 text-2xl text-slate-900 placeholder:text-slate-400 focus:border-[#19b3e6] focus:outline-none";

  if (bad) return (
    <div className="min-h-[100dvh] flex items-center justify-center p-8 text-center" style={{ background: NAVY }} dir="rtl">
      <div className="text-white space-y-3"><p className="text-2xl font-bold">رابط الاستقبال غير صحيح</p><p className="text-white/70">{bad}. اطلب الرابط الجديد من صاحب المغسلة.</p></div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ background: `linear-gradient(160deg, ${NAVY} 0%, #12335f 100%)` }} dir="rtl">
      <header className="flex items-center justify-between px-6 pt-6 pb-4 text-white">
        <div className="flex items-center gap-3">
          <img src="/carwash-icon-192.png" alt="" className="w-11 h-11 rounded-xl" />
          <div>
            <p className="text-xl font-extrabold leading-tight">{shop?.name || "…"}</p>
            <p className="text-sm text-white/60">تسجيل الزبائن</p>
          </div>
        </div>
        {!online && <span className="flex items-center gap-2 rounded-full bg-red-500/20 px-3 py-1 text-sm text-red-200"><WifiOff className="w-4 h-4" />لا يوجد إنترنت</span>}
      </header>

      <main className="flex-1 flex items-start justify-center px-4 pb-8">
        <div className="w-full max-w-xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl">
          {done ? (
            <div className="text-center space-y-5 py-4">
              <CheckCircle2 className="w-20 h-20 mx-auto" style={{ color: "#16a34a" }} />
              <div>
                <p className="text-3xl font-extrabold text-slate-900">تم التسجيل ✓</p>
                <p className="mt-2 text-xl text-slate-600">{done.name || "الزبون"}</p>
              </div>
              {done.referredBy && (
                <div className="rounded-2xl border-2 border-sky-300 bg-sky-50 px-5 py-3">
                  <p className="flex items-center justify-center gap-2 text-xl font-extrabold text-sky-900"><Users className="w-6 h-6" />صديق محال من {done.referredBy.name}</p>
                  <p className="mt-1 text-sm text-sky-800">{done.referredBy.counted ? "أول غسلة له — حُسبت لصاحب الدعوة ✓ ووصله إشعار" : "حُسب لصاحب الدعوة في زيارة سابقة"}</p>
                </div>
              )}
              {done.loyalty?.on && (
                <div className="rounded-2xl border-2 border-sky-200 bg-sky-50 px-5 py-4">
                  <p className="text-3xl tracking-widest" style={{ color: AQUA }}>{"★".repeat(done.loyalty.stamps)}<span className="text-slate-300">{"☆".repeat(done.loyalty.left)}</span></p>
                  <p className="mt-1 text-lg font-bold text-slate-800">
                    {done.loyalty.earned ? `🎉 اكتملت البطاقة — ${done.loyalty.earned.title} في الزيارة القادمة` : `باقي ${done.loyalty.left} و${done.loyalty.reward}`}
                  </p>
                  {done.loyalty.double && <p className="text-sm font-bold text-amber-600">يوم النجمتين 🌟🌟</p>}
                </div>
              )}
              {done.loyalty?.tier.perk && (
                <div className="rounded-2xl border-2 border-violet-200 bg-violet-50 px-5 py-3">
                  <p className="text-lg font-bold text-violet-900">{done.loyalty.tier.upgraded ? "🏅 ترقّى إلى " : "عضو "}{done.loyalty.tier.label}: {done.loyalty.tier.perk}</p>
                </div>
              )}
              {done.offer && (
                <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 px-5 py-4">
                  <p className="text-lg font-bold text-amber-800">طبّق على هذه الغسلة</p>
                  <p className="mt-1 text-2xl font-extrabold text-amber-900">{done.offer}</p>
                </div>
              )}
              <button onClick={reset} className="w-full rounded-2xl py-5 text-2xl font-bold text-white" style={{ background: NAVY }}>
                <RotateCcw className="inline w-6 h-6 ml-2" />زبون جديد
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <label className="block">
                <span className="mb-2 flex items-center gap-2 text-lg font-bold text-slate-700"><User className="w-5 h-5" />الاسم</span>
                <input ref={phoneRef} autoFocus autoComplete="off" className={field} placeholder="اسم الزبون" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-2 flex items-center gap-2 text-lg font-bold text-slate-700"><Phone className="w-5 h-5" />رقم الهاتف</span>
                <input inputMode="tel" autoComplete="off" dir="ltr" className={field + " text-left tracking-wider"}
                  placeholder="05x xxx xxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>


              <label className="block">
                <span className="mb-2 flex items-center gap-2 text-lg font-bold text-slate-700"><Car className="w-5 h-5" />رقم اللوحة</span>
                <input autoComplete="off" className={field + " uppercase"} placeholder="مثال: F 12345" value={plate} onChange={(e) => setPlate(e.target.value)} />
              </label>

              {err && <p className="rounded-xl bg-red-50 px-4 py-3 text-lg text-red-700">{err}</p>}

              <button type="submit" disabled={busy || !online}
                className="w-full rounded-2xl py-5 text-2xl font-extrabold text-white shadow-lg disabled:opacity-60"
                style={{ background: AQUA }}>
                {busy ? <Loader2 className="inline w-7 h-7 animate-spin" /> : "تسجيل ✓"}
              </button>
            </form>
          )}
        </div>
      </main>
      <footer className="pb-5 text-center text-xs text-white/40">Flow Car Wash · FLOW HUB</footer>
    </div>
  );
}
