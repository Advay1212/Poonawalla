import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api, setAuthToken } from "../lib/api";
import { useAuth } from "../lib/auth";
import TopBar from "../components/TopBar";
import { Mail, Send, Lock, CheckCircle2, ArrowLeft, ArrowRight } from "lucide-react";

export default function ForgotPassword() {
  const nav = useNavigate();
  const { refresh } = useAuth();

  const [step, setStep] = useState("request"); // request -> reset
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [phoneHint, setPhoneHint] = useState(null);
  const [debugCode, setDebugCode] = useState(null);
  const [busy, setBusy] = useState(false);

  const sendReset = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post("/auth/password/forgot", { email: email.trim().toLowerCase() });
      setPhoneHint(data.phone_hint);
      setDebugCode(data.debug_code || null);
      if (data.sent) {
        toast.success("Reset code sent to your phone");
      } else {
        toast.message(data.message || "If that email is registered, a code has been sent.");
      }
      setStep("reset");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not send reset code");
    } finally {
      setBusy(false);
    }
  };

  const doReset = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) { toast.error("Password must be at least 6 characters"); return; }
    setBusy(true);
    try {
      const { data } = await api.post("/auth/password/reset", {
        email: email.trim().toLowerCase(),
        code,
        new_password: newPassword,
      });
      setAuthToken(data.token);
      await refresh();
      toast.success("Password reset. You're signed in.");
      nav("/dashboard", { replace: true });
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Reset failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-white">
      <TopBar />
      <div className="max-w-xl mx-auto px-6 py-12">
        <Link to="/login" className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 inline-flex items-center gap-2 mb-4" data-testid="back-to-login">
          <ArrowLeft className="w-3 h-3" /> Back to sign in
        </Link>
        <div className="font-mono text-[11px] uppercase tracking-[0.3em] text-ink-500 mb-3">Account recovery</div>
        <h1 className="font-heading text-5xl font-extrabold tracking-tighter mb-2">Reset your password</h1>
        <p className="text-ink-500 mb-10">
          Enter the email you used to sign up. We'll send a 6-digit code to the phone number on file.
          Then pick a new password.
        </p>

        {step === "request" ? (
          <form onSubmit={sendReset} className="hairline p-6" data-testid="forgot-request-form">
            <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">Email</label>
            <div className="flex items-center gap-2 border-b border-ink-100 focus-within:border-ink-900 mb-6">
              <Mail className="w-4 h-4 text-ink-500" />
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                data-testid="forgot-email-input" className="input" placeholder="you@example.com" />
            </div>
            <button type="submit" disabled={busy} className="btn btn-primary w-full" data-testid="forgot-send-button">
              <Send className="w-4 h-4 mr-2" />{busy ? "Sending…" : "Send reset code"}
            </button>
          </form>
        ) : (
          <form onSubmit={doReset} className="hairline p-6 space-y-5" data-testid="forgot-reset-form">
            {phoneHint ? (
              <div className="hairline p-3 bg-[#F0FDF4] border border-emerald-200 text-xs text-emerald-900">
                Code sent to <span className="font-mono">{phoneHint}</span>
              </div>
            ) : (
              <div className="hairline p-3 bg-[#FFF7ED] border border-amber-200 text-xs text-amber-900">
                If this email is registered with a phone number, a code is on its way. Didn't get one? Contact support.
              </div>
            )}

            {debugCode && (
              <div className="hairline p-3 bg-[#FFF7ED] text-xs font-mono">
                <div className="uppercase text-[10px] tracking-[0.25em] text-amber-700 mb-1">Dev Mode OTP</div>
                <div className="text-lg font-bold tracking-[0.3em]">{debugCode}</div>
                <div className="text-[10px] text-ink-500 mt-1">Twilio not configured — shown here for testing only</div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">6-digit code</label>
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric" pattern="[0-9]{6}" required
                data-testid="forgot-code-input"
                className="w-full text-3xl font-mono tracking-[0.5em] text-center py-3 border-b border-ink-100 focus:outline-none focus:border-ink-900"
                placeholder="••••••" />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">New password</label>
              <div className="flex items-center gap-2 border-b border-ink-100 focus-within:border-ink-900">
                <Lock className="w-4 h-4 text-ink-500" />
                <input type="password" required minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
                  data-testid="forgot-new-password-input" className="input" placeholder="At least 6 characters" />
              </div>
            </div>

            <div className="flex gap-2">
              <button type="button" onClick={() => { setStep("request"); setCode(""); setNewPassword(""); setDebugCode(null); }}
                className="btn btn-ghost flex-1" data-testid="forgot-back-button">Resend</button>
              <button type="submit" disabled={busy || code.length !== 6 || newPassword.length < 6}
                className="btn btn-primary flex-1" data-testid="forgot-reset-button">
                <CheckCircle2 className="w-4 h-4 mr-2" />{busy ? "Resetting…" : "Reset & sign in"}
                <ArrowRight className="w-4 h-4 ml-2" />
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
