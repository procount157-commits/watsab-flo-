/**
 * Shown while the admin is inside a subscriber's account (opened through its
 * direct login link): says whose account this is and brings the admin back.
 */
import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";

export default function ImpersonationBar() {
  const { user, refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!user?.impersonatorId) return null;

  const back = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/auth/return-to-admin", { method: "POST", credentials: "include" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "تعذّر الرجوع");
      await refresh();
      window.location.href = "/admin";
    } catch (e: any) {
      toast.error(e.message);
      setBusy(false);
    }
  };

  return (
    <div dir="rtl" className="fixed bottom-3 left-3 z-[100] flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-200 shadow-lg backdrop-blur">
      <span>أنت داخل حساب <b dir="ltr">{user.displayName || user.phone}</b></span>
      <button onClick={back} disabled={busy}
        className="rounded-lg bg-amber-500 px-2.5 py-1 font-semibold text-black hover:bg-amber-400 disabled:opacity-50">
        {busy ? "…" : "رجوع لحساب الأدمن"}
      </button>
    </div>
  );
}
