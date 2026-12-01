// The link to send to whoever holds the phone: they link WhatsApp without a sign-in.
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Link2, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";

async function call(url: string, method = "GET"): Promise<{ path: string }> {
  const r = await fetch(url, { method, credentials: "include" });
  if (!r.ok) throw new Error("تعذّر جلب الرابط");
  return r.json();
}

export default function ConnectLinkCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["wa-connect-link"], queryFn: () => call("/api/whatsapp/connect-link") });
  const rotate = useMutation({
    mutationFn: () => call("/api/whatsapp/connect-link/rotate", "POST"),
    onSuccess: (d) => { qc.setQueryData(["wa-connect-link"], d); toast.success("صار للربط رابط جديد، والقديم توقف"); },
    onError: (e: any) => toast.error(e.message),
  });
  if (!q.data) return null;
  const url = window.location.origin + q.data.path;
  const share = async () => {
    const text = `افتح هذا الرابط لربط واتساب بالنظام: ${url}`;
    if (navigator.share) { try { await navigator.share({ text }); } catch { /* closed */ } }
    else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };
  return (
    <div className="rounded-2xl border border-border bg-card p-5" dir="rtl">
      <h3 className="flex items-center gap-2 font-bold text-foreground"><Link2 className="w-5 h-5 text-primary" />رابط ربط الواتساب للمشاركة</h3>
      <p className="mt-1 text-sm text-muted-foreground">أرسله لصاحب الرقم. يفتحه بدون تسجيل دخول، ثم يمسح الرمز أو يكتب رمزاً من 8 أحرف. لا ترسله لغيره: من يفتحه قبل الربط يستطيع ربط رقمه هو.</p>
      <code className="mt-3 block truncate rounded-xl bg-muted px-3 py-2 text-sm" dir="ltr">{url}</code>
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => { void navigator.clipboard.writeText(url).then(() => toast.success("نُسخ الرابط")); }} className="flex items-center gap-1 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"><Copy className="w-4 h-4" />نسخ</button>
        <button onClick={() => void share()} className="flex items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm font-semibold text-foreground"><Send className="w-4 h-4" />مشاركة</button>
        <button disabled={rotate.isPending} onClick={() => { if (confirm("الرابط الحالي سيتوقف. متابعة؟")) rotate.mutate(); }} className="flex items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground"><RefreshCw className="w-4 h-4" />رابط جديد</button>
      </div>
    </div>
  );
}
