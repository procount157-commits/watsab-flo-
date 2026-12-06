// The counter check (owner, 2026-12-06): the attendant types the phone and sees,
// before the wash, whether the customer has a free wash or a coupon, who invited
// them, and their card — then records the wash in one tap. Same key as the kiosk.
import { useEffect, useRef, useState } from "react";
import { useParams } from "wouter";
import { CheckCircle2, Loader2, Phone, Search, RotateCcw, Gift, Users, Ticket, UserPlus } from "lucide-react";

type Info = {
  found: boolean; phone: string; name?: string | null; plate?: string | null; visits?: number;
  referredBy?: { name: string; phone: string } | null; referralCountsToday?: boolean;
  coupons?: Array<{ title: string; code: string; expires: string; free: boolean; kind: string }>;
  applies?: string | null;
  loyalty?: { on: boolean; stamps: number; needed: number; left: number; reward: string };
  friends?: { goal: number; arrived: number; count: number; left: number; earned: number; reward: string };
};
type Done = { name: string; visits: number; offer: string | null };

const NAVY = "#0b1f3a", AQUA = "#19b3e6";

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any)?.error || "تعذّر الاتصال");
  return data as T;
}

export default function Desk() {
  const { token = "" } = useParams<{ token: string }>();
  const [shop, setShop] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [plate, setPlate] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.lang = "ar"; document.documentElement.dir = "rtl";
    call<{ name: string }>(`/api/w/kiosk/${token}`).then((s) => { setShop(s.name); document.title = `${s.name} — فحص الكاونتر`; }).catch((e) => setBad(e.message));
  }, [token]);

  const reset = () => { setPhone(""); setName(""); setPlate(""); setInfo(null); setDone(null); setErr(null); setTimeout(() => phoneRef.current?.focus(), 50); };

  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErr(null);
    if (phone.replace(/\D/g, "").length < 9) { setErr("اكتب رقم الهاتف كاملاً"); return; }
    setBusy(true);
    try { setInfo(await call<Info>(`/api/w/kiosk/${token}/desk`, { phone })); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const record = async () => {
    if (busy || !info) return;
    setBusy(true); setErr(null);
    try { setDone(await call<Done>(`/api/w/kiosk/${token}/checkin`, { phone: info.phone, name: name || undefined, plate: plate || undefined })); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const field = "w-full rounded-2xl border-2 border-slate-200 bg-white px-5 py-4 text-2xl text-slate-900 placeholder:text-slate-400 focus:border-[#19b3e6] focus:outline-none";

  if (bad) return (
    <div className="min-h-[100dvh] flex items-center justify-center p-8 text-center" style={{ background: NAVY }} dir="rtl">
      <div className="text-white space-y-3"><p className="text-2xl font-bold">رابط الكاونتر غير صحيح</p><p className="text-white/70">{bad}. اطلب الرابط الجديد من صاحب المغسلة.</p></div>
    </div>
  );

  const freeOne = info?.coupons?.find((k) => k.free);

  return (
    <div className="min-h-[100dvh] flex flex-col" style={{ background: `linear-gradient(160deg, ${NAVY} 0%, #12335f 100%)` }} dir="rtl">
      <header className="flex items-center gap-3 px-6 pt-6 pb-4 text-white">
        <img src="/carwash-icon-192.png" alt="" className="w-11 h-11 rounded-xl" />
        <div><p className="text-xl font-extrabold leading-tight">{shop || "…"}</p><p className="text-sm text-white/60">فحص الكاونتر: هدية؟ صديق؟</p></div>
      </header>

      <main className="flex-1 flex items-start justify-center px-4 pb-8">
        <div className="w-full max-w-xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl space-y-5">
          {done ? (
            <div className="text-center space-y-5 py-4">
              <CheckCircle2 className="w-20 h-20 mx-auto text-green-600" />
              <p className="text-3xl font-extrabold text-slate-900">سُجّلت الغسلة ✓</p>
              <p className="text-xl text-slate-600">{done.name || "الزبون"} — الزيارة رقم {done.visits}</p>
              {done.offer && <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 px-5 py-4"><p className="text-lg font-bold text-amber-800">طُبّق على هذه الغسلة</p><p className="mt-1 text-2xl font-extrabold text-amber-900">{done.offer}</p></div>}
              <button onClick={reset} className="w-full rounded-2xl py-5 text-2xl font-bold text-white" style={{ background: NAVY }}><RotateCcw className="inline w-6 h-6 ml-2" />زبون جديد</button>
            </div>
          ) : !info ? (
            <form onSubmit={check} className="space-y-5">
              <label className="block">
                <span className="mb-2 flex items-center gap-2 text-lg font-bold text-slate-700"><Phone className="w-5 h-5" />رقم هاتف الزبون</span>
                <input ref={phoneRef} autoFocus inputMode="tel" autoComplete="off" dir="ltr" className={field + " text-left tracking-wider"} placeholder="05x xxx xxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              {err && <p className="rounded-xl bg-red-50 px-4 py-3 text-lg text-red-700">{err}</p>}
              <button type="submit" disabled={busy} className="w-full rounded-2xl py-5 text-2xl font-extrabold text-white shadow-lg disabled:opacity-60" style={{ background: AQUA }}>
                {busy ? <Loader2 className="inline w-7 h-7 animate-spin" /> : <><Search className="inline w-6 h-6 ml-2" />فحص</>}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-2xl font-extrabold text-slate-900">{info.found ? (info.name || "زبون بدون اسم") : "زبون جديد"}</p>
                  <p className="text-slate-500" dir="ltr">{info.phone}{info.plate ? ` · ${info.plate}` : ""}</p>
                </div>
                {info.found && <span className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">{info.visits} زيارة</span>}
              </div>

              {!info.found && (
                <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 px-5 py-4 space-y-3">
                  <p className="flex items-center gap-2 font-bold text-slate-700"><UserPlus className="w-5 h-5" />غير مسجّل — لا هدية ولا صديق</p>
                  <input className={field + " text-xl py-3"} placeholder="الاسم (اختياري)" value={name} onChange={(e) => setName(e.target.value)} />
                  <input className={field + " text-xl py-3 uppercase"} placeholder="رقم اللوحة (اختياري)" value={plate} onChange={(e) => setPlate(e.target.value)} />
                </div>
              )}

              {freeOne ? (
                <div className="rounded-2xl border-2 border-green-400 bg-green-50 px-5 py-4 text-center">
                  <Gift className="mx-auto w-10 h-10 text-green-600" />
                  <p className="mt-1 text-2xl font-extrabold text-green-800">عنده {freeOne.title} 🎉</p>
                  <p className="text-sm text-green-700">كود {freeOne.code} · حتى {freeOne.expires}</p>
                </div>
              ) : info.found && (
                <div className="rounded-2xl border-2 border-slate-200 px-5 py-3 text-center text-lg font-bold text-slate-600">لا توجد غسلة مجانية</div>
              )}

              {info.coupons && info.coupons.filter((k) => k !== freeOne).length > 0 && (
                <div className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50 px-5 py-3 space-y-1">
                  <p className="flex items-center gap-2 font-bold text-amber-900"><Ticket className="w-5 h-5" />كوبونات أخرى</p>
                  {info.coupons.filter((k) => k !== freeOne).map((k) => <p key={k.code} className="text-amber-900">{k.title} <span className="text-xs text-amber-700">({k.code} · حتى {k.expires})</span></p>)}
                </div>
              )}

              {info.referredBy && (
                <div className="rounded-2xl border-2 border-sky-300 bg-sky-50 px-5 py-3">
                  <p className="flex items-center gap-2 text-lg font-bold text-sky-900"><Users className="w-5 h-5" />جاي من طرف {info.referredBy.name} <span className="text-sm font-normal" dir="ltr">{info.referredBy.phone}</span></p>
                  <p className="text-sm text-sky-800">{info.referralCountsToday ? "أول غسلة له: تُحسب لصاحب الدعوة عند التسجيل الآن ✓" : "حُسب لصاحب الدعوة من قبل"}</p>
                </div>
              )}

              {info.loyalty?.on && (
                <p className="text-center text-lg text-slate-700">
                  <span className="text-2xl tracking-widest" style={{ color: AQUA }}>{"★".repeat(info.loyalty.stamps)}<span className="text-slate-300">{"☆".repeat(info.loyalty.left)}</span></span>
                  {" "}باقي {info.loyalty.left} و{info.loyalty.reward}
                </p>
              )}
              {info.friends && info.friends.goal > 0 && info.friends.arrived > 0 && (
                <p className="text-center text-sm text-slate-500">أصدقاؤه الذين وصلوا: {info.friends.count} من {info.friends.goal}{info.friends.earned ? ` · ربح ${info.friends.earned} مرة` : ""}</p>
              )}

              {info.applies && <p className="rounded-xl bg-slate-100 px-4 py-2 text-center text-slate-700">عند التسجيل يُطبَّق تلقائياً: <b>{info.applies}</b></p>}
              {err && <p className="rounded-xl bg-red-50 px-4 py-3 text-lg text-red-700">{err}</p>}

              <div className="grid grid-cols-3 gap-3">
                <button onClick={record} disabled={busy} className="col-span-2 rounded-2xl py-5 text-2xl font-extrabold text-white disabled:opacity-60" style={{ background: AQUA }}>
                  {busy ? <Loader2 className="inline w-7 h-7 animate-spin" /> : "تسجيل الغسلة ✓"}
                </button>
                <button onClick={reset} className="rounded-2xl border-2 border-slate-200 py-5 text-lg font-bold text-slate-700">رجوع</button>
              </div>
            </div>
          )}
        </div>
      </main>
      <footer className="pb-5 text-center text-xs text-white/40">Flow Car Wash · FLOW HUB</footer>
    </div>
  );
}
