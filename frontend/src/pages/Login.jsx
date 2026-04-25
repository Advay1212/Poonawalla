import React, { useState } from "react";
import { Navigate, Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "../lib/auth";
import TopBar from "../components/TopBar";
import { Mail, Lock, User, Phone, ArrowRight, Chrome } from "lucide-react";

// REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH

export default function Login() {
  const { user, login, signup, loading } = useAuth();
  const [mode, setMode] = useState("login"); // login | signup
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  if (loading) return <div className="min-h-screen grid place-items-center">Loading…</div>;
  if (user) return <Navigate to="/dashboard" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signup") {
        if (password.length < 6) { toast.error("Password must be at least 6 characters"); return; }
        await signup({ email: email.trim().toLowerCase(), password, full_name: fullName.trim(), phone: phone.trim() || null });
        toast.success("Welcome! Verify your phone next.");
        nav("/verify-phone");
      } else {
        await login(email.trim().toLowerCase(), password);
        toast.success("Welcome back!");
        nav("/dashboard");
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const googleSignIn = () => {
    const redirectUrl = window.location.origin + "/auth/callback";
    window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
  };

  return (
    <div className="min-h-screen bg-white">
      <TopBar />
      <div className="max-w-[1100px] mx-auto px-6 py-10 grid lg:grid-cols-12 gap-10 items-start">
        <aside className="lg:col-span-5 hidden lg:block">
          <div className="font-mono text-[11px] uppercase tracking-[0.3em] text-ink-500 mb-4">Secure access</div>
          <h1 className="font-heading font-extrabold tracking-tighter text-5xl leading-[0.95] mb-6">
            Your loan,<br/>one <span className="text-signal">conversation</span> away.
          </h1>
          <p className="text-ink-500 leading-relaxed max-w-sm">
            Sign in to start a new video application, track past offers, and manage your documents — all in one place.
          </p>
          <ul className="mt-10 space-y-4 text-sm text-ink-700">
            <li className="flex gap-3 items-start"><span className="font-mono text-signal mt-0.5">01</span><span>Email + password, or one-tap Google sign-in</span></li>
            <li className="flex gap-3 items-start"><span className="font-mono text-signal mt-0.5">02</span><span>Phone verification via one-time code (SMS)</span></li>
            <li className="flex gap-3 items-start"><span className="font-mono text-signal mt-0.5">03</span><span>Your data is encrypted in transit and at rest</span></li>
          </ul>
        </aside>

        <section className="lg:col-span-7">
          <div className="hairline p-8 max-w-lg">
            <div className="flex items-center gap-2 mb-8">
              <button onClick={() => setMode("login")} data-testid="switch-login-tab"
                className={`px-4 py-2 text-xs font-mono uppercase tracking-[0.2em] border ${mode === "login" ? "bg-ink-900 text-white border-ink-900" : "bg-white text-ink-700 border-ink-100 hover:border-ink-300"}`}>
                Sign In
              </button>
              <button onClick={() => setMode("signup")} data-testid="switch-signup-tab"
                className={`px-4 py-2 text-xs font-mono uppercase tracking-[0.2em] border ${mode === "signup" ? "bg-ink-900 text-white border-ink-900" : "bg-white text-ink-700 border-ink-100 hover:border-ink-300"}`}>
                Create Account
              </button>
            </div>

            <button type="button" onClick={googleSignIn} className="btn btn-ghost w-full mb-6" data-testid="google-signin-button">
              <Chrome className="w-4 h-4 mr-2" /> Continue with Google
            </button>
            <div className="relative text-center mb-6">
              <div className="absolute inset-x-0 top-1/2 hairline-b" />
              <span className="relative bg-white px-3 font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500">or use email</span>
            </div>

            <form onSubmit={submit} className="space-y-5" data-testid={mode === "login" ? "login-form" : "signup-form"}>
              {mode === "signup" && (
                <Field icon={User} label="Full Name" testId="full-name-input">
                  <input value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2}
                    data-testid="full-name-input" className="input" placeholder="e.g. Priya Iyer" />
                </Field>
              )}
              <Field icon={Mail} label="Email" testId="email-input">
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required
                  data-testid="email-input" className="input" placeholder="you@example.com" />
              </Field>
              <Field icon={Lock} label="Password" testId="password-input">
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6}
                  data-testid="password-input" className="input" placeholder={mode === "signup" ? "At least 6 characters" : "••••••••"} />
              </Field>
              {mode === "signup" && (
                <Field icon={Phone} label="Phone (with country code)" testId="phone-input">
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} pattern="^\+?[0-9]{10,15}$"
                    data-testid="phone-input" className="input" placeholder="+919876543210" />
                </Field>
              )}

              <button type="submit" disabled={busy} className="btn btn-primary w-full mt-2" data-testid={mode === "login" ? "login-submit" : "signup-submit"}>
                {busy ? "Please wait…" : (
                  <>
                    {mode === "login" ? "Sign In" : "Create Account"}
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </>
                )}
              </button>

              {mode === "login" && (
                <div className="text-xs text-center">
                  <Link to="/forgot-password" className="underline text-ink-500 hover:text-ink-900" data-testid="forgot-password-link">
                    Forgot your password?
                  </Link>
                </div>
              )}

              <div className="text-xs text-ink-500 text-center">
                {mode === "login" ? (
                  <>New here? <button type="button" onClick={() => setMode("signup")} className="underline font-medium text-ink-900">Create an account</button></>
                ) : (
                  <>Already have an account? <button type="button" onClick={() => setMode("login")} className="underline font-medium text-ink-900">Sign in</button></>
                )}
              </div>
            </form>
          </div>
          <p className="mt-6 text-xs text-ink-500 max-w-lg">
            By continuing you agree to Poonawalla Fincorp's <Link to="#" className="underline">Terms</Link> & <Link to="#" className="underline">Privacy Policy</Link>.
          </p>
        </section>
      </div>
    </div>
  );
}

function Field({ icon: Icon, label, children }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">{label}</span>
      <div className="flex items-center gap-2 border-b border-ink-100 focus-within:border-ink-900">
        <Icon className="w-4 h-4 text-ink-500" />
        {children}
      </div>
    </label>
  );
}
