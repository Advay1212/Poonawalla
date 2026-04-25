import React, { useEffect, useState } from "react";
import { useNavigate, Navigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import TopBar from "../components/TopBar";
import { Phone, Send, CheckCircle2, ArrowRight } from "lucide-react";

export default function VerifyPhone() {
  const { user, refresh, loading } = useAuth();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [debugCode, setDebugCode] = useState(null);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  useEffect(() => {
    if (user?.phone) setPhone(user.phone);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  if (loading) return <div className="min-h-screen grid place-items-center">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.phone_verified) return <Navigate to="/dashboard" replace />;

  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post("/auth/otp/send", { phone });
      setSent(true);
      if (data.debug_code) {
        setDebugCode(data.debug_code);
        toast.success(`Dev OTP: ${data.debug_code}`);
      } else {
        toast.success(`Code sent via ${data.provider}`);
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Failed to send OTP");
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("/auth/otp/verify", { phone, code });
      toast.success("Phone verified!");
      await refresh();
      nav("/dashboard");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Verification failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-white">
      <TopBar />
      <div className="max-w-xl mx-auto px-6 py-12">
        <div className="font-mono text-[11px] uppercase tracking-[0.3em] text-ink-500 mb-3">Step 02 · Phone Verification</div>
        <h1 className="font-heading text-5xl font-extrabold tracking-tighter mb-2">Verify your phone</h1>
        <p className="text-ink-500 mb-10">We'll send a 6-digit code to confirm it's really you. This takes less than 30 seconds.</p>

        {!sent ? (
          <form onSubmit={send} className="hairline p-6" data-testid="otp-send-form">
            <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">Phone number</label>
            <div className="flex items-center gap-2 border-b border-ink-100 focus-within:border-ink-900 mb-6">
              <Phone className="w-4 h-4 text-ink-500" />
              <input value={phone} onChange={(e) => setPhone(e.target.value)} required pattern="^\+?[0-9]{10,15}$"
                data-testid="otp-phone-input" className="input" placeholder="+919876543210" />
            </div>
            <button type="submit" disabled={busy} className="btn btn-primary w-full" data-testid="otp-send-button">
              <Send className="w-4 h-4 mr-2" />{busy ? "Sending…" : "Send OTP"}
            </button>
          </form>
        ) : (
          <form onSubmit={verify} className="hairline p-6" data-testid="otp-verify-form">
            <div className="mb-6">
              <div className="text-xs text-ink-500 mb-1">Code sent to</div>
              <div className="font-mono text-lg">{phone}</div>
              {debugCode && (
                <div className="mt-3 hairline p-3 bg-[#FFF7ED] text-xs font-mono">
                  <div className="uppercase text-[10px] tracking-[0.25em] text-amber-700 mb-1">Dev Mode OTP</div>
                  <div className="text-lg font-bold tracking-[0.3em]">{debugCode}</div>
                  <div className="text-[10px] text-ink-500 mt-1">Twilio not configured — code shown here for testing only</div>
                </div>
              )}
            </div>

            <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">6-digit code</label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              pattern="[0-9]{6}"
              required
              data-testid="otp-code-input"
              className="w-full text-3xl font-mono tracking-[0.5em] text-center py-3 border-b border-ink-100 focus:outline-none focus:border-ink-900"
              placeholder="••••••"
            />

            <div className="flex gap-2 mt-6">
              <button type="button" onClick={() => { setSent(false); setCode(""); setDebugCode(null); }} className="btn btn-ghost flex-1" data-testid="otp-resend-button">
                Resend
              </button>
              <button type="submit" disabled={busy || code.length !== 6} className="btn btn-primary flex-1" data-testid="otp-verify-button">
                <CheckCircle2 className="w-4 h-4 mr-2" />{busy ? "Verifying…" : "Verify"}
              </button>
            </div>
          </form>
        )}

        <div className="mt-6 text-xs text-ink-500">
          <button onClick={() => nav("/dashboard")} className="underline" data-testid="skip-otp-link">Skip for now →</button>
        </div>
      </div>
    </div>
  );
}
