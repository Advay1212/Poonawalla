import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api, setAuthToken } from "../lib/api";
import TopBar from "../components/TopBar";
import { Lock } from "lucide-react";

export default function AdminLogin() {
  const [u, setU] = useState("admin");
  const [p, setP] = useState("");
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data } = await api.post("/admin/login", { username: u, password: p });
      setAuthToken(data.token);
      nav("/admin/dashboard");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white">
      <TopBar />
      <div className="max-w-md mx-auto px-6 py-20">
        <div className="font-mono text-[11px] uppercase tracking-[0.3em] text-ink-500 mb-4">Restricted · Operator Access</div>
        <h1 className="font-heading text-5xl font-extrabold tracking-tighter mb-8">Admin Console</h1>
        <form onSubmit={submit} className="hairline p-6 bg-white" data-testid="admin-login-form">
          <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">Username</label>
          <input value={u} onChange={(e) => setU(e.target.value)} data-testid="admin-username-input"
            className="w-full text-lg py-3 border-0 border-b border-ink-100 focus:outline-none focus:border-ink-900" />
          <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mt-6 mb-2">Password</label>
          <input type="password" value={p} onChange={(e) => setP(e.target.value)} data-testid="admin-password-input"
            className="w-full text-lg py-3 border-0 border-b border-ink-100 focus:outline-none focus:border-ink-900" />
          <button type="submit" disabled={loading} className="btn btn-primary w-full mt-8" data-testid="admin-login-submit">
            <Lock className="w-4 h-4 mr-2" />{loading ? "Signing in…" : "Sign In"}
          </button>
          <div className="mt-4 text-xs text-ink-500 font-mono">default · admin / admin123</div>
        </form>
      </div>
    </div>
  );
}
