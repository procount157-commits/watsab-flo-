// The car-wash entrance of Flow Hub: what it does in three steps, and a sign-up
// with a phone number (no invitation code for this entrance).
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Loader2, Tablet, MessageCircle, Repeat, Gift, Percent, ShieldCheck } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

const NAVY = "#0b1f3a", AQUA = "#19b3e6";

export default function CarwashLanding() {
  const [, navigate] = useLocation();
  const { user, login, register, logout } = useAuth();
  // Only a car-wash account counts as signed in here; any other account signs
  // up or in with the wash's own number, and is never turned into a wash.
  const washUser = user?.vertical === "carwash" ? user : null;
  const [mode, setMode] = useState<"register" | "login">("register");
  const [shop, setShop] = useState(""), [phone, setPhone] = useState(""), [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.documentElement.lang = "ar"; document.documentElement.dir = "rtl";
    document.title = "Flow Car Wash — زبائن مغسلتك يرجعون وحدهم";
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim() || !password) { toast.error("اكتب رقم الهاتف وكلمة المرور"); return; }
    if (mode === "register" && password.length < 6) { toast.error("كلمة المرور 6 أحرف على الأقل"); return; }
    setBusy(true);
    try {
      if (user && !washUser) await logout();
      if (mode === "register") await register(phone.trim(), password, shop.trim() || undefined, undefined, "carwash");
      else await login(phone.trim(), password);
      navigate("/carwash/app");
    } catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
  };

  const steps = [
    { i: Tablet, t: "رابط استقبال على الآيباد", d: "بدون تسجيل دخول. الموظف يكتب الاسم والرقم واللوحة ويضغط تسجيل." },
    { i: MessageCircle, t: "ترحيب فوري على واتساب", d: "من رقم مغسلتك نفسه، باسم الزبون وباسم مغسلتك." },
    { i: Repeat, t: "تذكير بعد 5 أيام", d: "مع رابط دعوة: كل صديق يجيبه الزبون يحصل الاثنان على هدية." },
    { i: Percent, t: "خصم 20% بعد أسبوعين", d: "إذا ما رجع، يصله عرض. وبعد 3 أسابيع خصم 50% على الغسيل الخارجي." },
    { i: Gift, t: "الاستقبال يعرف العرض", d: "عند رجوع الزبون تظهر للموظف الخصم أو الهدية التي يستحقها." },
    { i: ShieldCheck, t: "رسائل محترمة وآمنة", d: "ساعات إرسال، وتيرة هادئة، وزر «إيقاف» يحترمه النظام للأبد." },
  ];

  const field = "w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-slate-900 focus:border-[#19b3e6] focus:outline-none";

  return (
    <div className="min-h-[100dvh] text-white" style={{ background: `linear-gradient(160deg, ${NAVY} 0%, #12335f 60%, #0e4a73 100%)` }} dir="rtl">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <div className="flex items-center gap-3">
          <img src="/carwash-icon-192.png" alt="" className="w-10 h-10 rounded-xl" />
          <span className="text-lg font-extrabold">Flow Car Wash</span>
        </div>
        {washUser ? (
          <button onClick={() => navigate("/carwash/app")} className="rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold">لوحة المغسلة</button>
        ) : (
          <button onClick={() => setMode(mode === "login" ? "register" : "login")} className="rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold">{mode === "login" ? "حساب جديد" : "دخول"}</button>
        )}
      </header>

      <main className="mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-4 lg:grid-cols-[1.2fr_1fr] lg:items-start">
        <section>
          <p className="inline-block rounded-full bg-white/10 px-3 py-1 text-sm text-sky-200">من FLOW HUB — للمغاسل ومراكز العناية بالسيارات</p>
          <h1 className="mt-4 text-4xl font-black leading-tight sm:text-5xl">زبائن مغسلتك<br /><span style={{ color: AQUA }}>يرجعون وحدهم</span></h1>
          <p className="mt-4 max-w-xl text-lg text-white/75">سجّل الزبون في ثوانٍ عند الاستقبال، والنظام يرحّب به ويتابعه على واتساب حتى يرجع، بعروض تصعد خطوة خطوة، وبدون ما تتذكر أنت أحداً.</p>
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            {steps.map(({ i: I, t, d }) => (
              <div key={t} className="rounded-2xl bg-white/[0.06] p-4 ring-1 ring-white/10">
                <I className="w-6 h-6" style={{ color: AQUA }} />
                <p className="mt-2 font-bold">{t}</p>
                <p className="mt-1 text-sm text-white/65">{d}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-3xl bg-white p-6 text-slate-900 shadow-2xl sm:p-8">
          {washUser ? (
            <div className="space-y-4 text-center">
              <p className="text-xl font-bold">أنت مسجّل الدخول</p>
              <button onClick={() => navigate("/carwash/app")} className="w-full rounded-xl py-4 text-lg font-bold text-white" style={{ background: NAVY }}>افتح لوحة المغسلة</button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <h2 className="text-2xl font-extrabold">{mode === "register" ? "سجّل مغسلتك" : "دخول المغسلة"}</h2>
              {mode === "register" && (
                <input className={field} placeholder="اسم المغسلة (مثال: التجوال لغسيل السيارات)" value={shop} onChange={(e) => setShop(e.target.value)} />
              )}
              <input className={field + " text-left"} dir="ltr" inputMode="tel" placeholder="رقم هاتفك 9715xxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <input className={field} type="password" placeholder={mode === "register" ? "كلمة مرور (6 أحرف على الأقل)" : "كلمة المرور"} value={password} onChange={(e) => setPassword(e.target.value)} />
              <button disabled={busy} className="w-full rounded-xl py-4 text-lg font-extrabold text-white disabled:opacity-60" style={{ background: AQUA }}>
                {busy ? <Loader2 className="inline w-6 h-6 animate-spin" /> : mode === "register" ? "ابدأ الآن" : "دخول"}
              </button>
              <p className="text-center text-sm text-slate-500">
                {mode === "register" ? "عندك حساب؟ " : "مغسلة جديدة؟ "}
                <button type="button" onClick={() => setMode(mode === "register" ? "login" : "register")} className="font-bold" style={{ color: NAVY }}>{mode === "register" ? "سجّل الدخول" : "أنشئ حساباً"}</button>
              </p>
              <p className="text-xs text-slate-400">سجّل برقم خاص بالمغسلة. بعد التسجيل تربط واتساب المغسلة مرة واحدة، ثم تفتح رابط البائع على الآيباد.</p>
              {user && !washUser && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">أنت داخل الآن بحساب Flow Hub آخر. المتابعة هنا تخرجك منه وتفتح حساب المغسلة برقمها، ولا يظهر شيء من المغسلة في حسابك الآخر.</p>}
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
