// The customers' own sign-up: the QR on the wall (or a campaign link ?c=CODE).
// Name, phone, plate → saved, and a discount code arrives on WhatsApp.
import { useEffect, useState } from "react";
import { useParams, useSearch } from "wouter";
import { CheckCircle2, Gift, Loader2 } from "lucide-react";

const NAVY = "#0b1f3a", AQUA = "#19b3e6";

export default function Join() {
  const { token = "" } = useParams<{ token: string }>();
  const search = useSearch();
  const campaign = new URLSearchParams(search).get("c") ?? "";
  const [info, setInfo] = useState<{ shop: string; offer: string; open: boolean } | null>(null);
  const [bad, setBad] = useState(false);
  const [name, setName] = useState(""), [phone, setPhone] = useState(""), [plate, setPlate] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ already: boolean; shop: string; offer: string | null; code: string | null; expires: string } | null>(null);

  useEffect(() => {
    document.documentElement.lang = "ar"; document.documentElement.dir = "rtl";
    fetch(`/api/w/join/${token}${campaign ? `?c=${encodeURIComponent(campaign)}` : ""}`)
      .then(async (r) => { if (!r.ok) throw new Error(); const d = await r.json(); setInfo(d); document.title = `${d.shop} — سجّل واحصل على ${d.offer}`; })
      .catch(() => setBad(true));
  }, [token, campaign]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (phone.replace(/\D/g, "").length < 9) { setErr("اكتب رقم هاتفك كاملاً"); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/w/join/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, phone, plate, c: campaign }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "تعذّر التسجيل");
      setDone(d);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const field = "w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-lg focus:border-[#19b3e6] focus:outline-none";

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-4" style={{ background: `linear-gradient(160deg, ${NAVY}, #12335f)` }} dir="rtl">
      <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl">
        <img src="/carwash-icon-192.png" alt="" className="w-14 h-14 rounded-2xl mx-auto" />
        {bad ? (
          <p className="mt-5 text-center text-lg text-slate-700">الرابط غير صحيح.</p>
        ) : !info ? (
          <Loader2 className="mt-6 w-8 h-8 mx-auto animate-spin text-slate-400" />
        ) : !info.open ? (
          <p className="mt-5 text-center text-lg text-slate-700">التسجيل في {info.shop} متوقف حالياً.</p>
        ) : done ? (
          <div className="mt-5 text-center space-y-3">
            <CheckCircle2 className="w-14 h-14 mx-auto text-green-600" />
            {done.already ? (
              <p className="text-2xl font-extrabold text-slate-900">أنت مسجّل عندنا من قبل 💙</p>
            ) : (
              <>
                <p className="text-2xl font-extrabold text-slate-900">تم تسجيلك!</p>
                <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
                  <p className="font-bold text-amber-800">{done.offer}</p>
                  <p className="mt-1 text-3xl font-black tracking-widest text-amber-900" dir="ltr">{done.code}</p>
                  {done.expires && <p className="mt-1 text-sm text-amber-700">صالح حتى {done.expires}</p>}
                </div>
                <p className="text-slate-600">أرسلنا الكود لك على واتساب. عند وصولك إلى <b>{done.shop}</b> أعطِ الاستقبال رقم هاتفك.</p>
              </>
            )}
          </div>
        ) : (
          <>
            <h1 className="mt-4 text-center text-2xl font-extrabold text-slate-900">سجّل في {info.shop}</h1>
            <p className="mt-2 flex items-center justify-center gap-2 text-center text-amber-700 font-bold"><Gift className="w-5 h-5" />هديتك: {info.offer}</p>
            <form onSubmit={submit} className="mt-6 space-y-3">
              <input className={field} placeholder="اسمك" value={name} onChange={(e) => setName(e.target.value)} />
              <input className={field + " text-left"} dir="ltr" inputMode="tel" placeholder="05x xxx xxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <input className={field + " uppercase"} placeholder="رقم لوحة السيارة" value={plate} onChange={(e) => setPlate(e.target.value)} />
              {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{err}</p>}
              <button disabled={busy} className="w-full rounded-xl py-4 text-xl font-bold text-white disabled:opacity-60" style={{ background: AQUA }}>
                {busy ? <Loader2 className="inline w-6 h-6 animate-spin" /> : "سجّل واحصل على الخصم"}
              </button>
              <p className="text-center text-xs text-slate-400">بتسجيلك توافق على أن تصلك رسائل من المغسلة على واتساب، ويمكنك إيقافها في أي وقت بإرسال «إيقاف».</p>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
