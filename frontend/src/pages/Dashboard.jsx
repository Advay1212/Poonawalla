import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import TopBar from "../components/TopBar";
import { ArrowRight, PlusCircle, CheckCircle2, Clock, XCircle, AlertTriangle } from "lucide-react";

export default function Dashboard() {
  const { user, logout } = useAuth();
  const [applicantName, setApplicantName] = useState("");
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const nav = useNavigate();

  useEffect(() => {
    if (user?.full_name) setApplicantName(user.full_name);
  // Only re-run when user identity changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const load = async () => {
    try {
      const { data } = await api.get("/my/sessions");
      setSessions(data.items || []);
    } catch (err) {
      if (process.env.NODE_ENV === "development") {
        // eslint-disable-next-line no-console
        console.warn("[dashboard] /my/sessions failed:", err?.message || err);
      }
    } finally { setLoading(false); }
  };
  // Load once on mount. `load` is stable for the component lifetime.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const startNew = async (e) => {
    e.preventDefault();
    if (applicantName.trim().length < 2) { toast.error("Enter your full name"); return; }
    setStarting(true);
    try {
      const { data } = await api.post("/sessions", { applicant_name: applicantName.trim(), phone: user.phone, email: user.email });
      nav(`/wizard/${data.session_id}`);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not start session");
    } finally { setStarting(false); }
  };

  const decisionIcon = (s) => {
    if (s.offer?.decision === "APPROVED") return <CheckCircle2 className="w-4 h-4 text-emerald-600" />;
    if (s.offer?.decision === "CONDITIONAL") return <AlertTriangle className="w-4 h-4 text-amber-500" />;
    if (s.offer?.decision === "REJECTED") return <XCircle className="w-4 h-4 text-signal" />;
    if (s.status === "completed") return <CheckCircle2 className="w-4 h-4 text-ink-500" />;
    return <Clock className="w-4 h-4 text-ink-500" />;
  };

  // Count applications that were started by an admin and are now linked to this user
  const claimedCount = sessions.filter((s) => s.meta?.created_by_admin && s.meta?.claim_status === "claimed").length;

  return (
    <div className="min-h-screen bg-white">
      <TopBar />
      <div className="max-w-[1200px] mx-auto px-6 md:px-10 py-10">
        <div className="flex items-center justify-between flex-wrap gap-4 mb-10">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.3em] text-ink-500 mb-2">Dashboard</div>
            <h1 className="font-heading text-5xl font-extrabold tracking-tighter" data-testid="dashboard-welcome">Hi {user?.full_name?.split(" ")[0] || "there"}</h1>
          </div>
          <div className="flex items-center gap-3">
            {user && (
              <div className="hidden md:flex items-center gap-2 hairline px-3 py-2">
                {user.picture ? (
                  <img src={user.picture} alt="" className="w-6 h-6 rounded-full" />
                ) : (
                  <div className="w-6 h-6 bg-ink-900 text-white grid place-items-center font-mono text-[10px]">{(user.full_name || user.email)[0]?.toUpperCase()}</div>
                )}
                <div className="leading-tight">
                  <div className="text-xs font-medium">{user.full_name}</div>
                  <div className="text-[10px] font-mono text-ink-500 flex items-center gap-1">
                    {user.email}
                    {user.phone_verified ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : (
                      <Link to="/verify-phone" className="underline">verify phone</Link>
                    )}
                  </div>
                </div>
              </div>
            )}
            <button onClick={async () => { await logout(); nav("/login"); }} className="btn btn-ghost" data-testid="user-logout-button">Logout</button>
          </div>
        </div>

        {claimedCount > 0 && (
          <div className="hairline p-5 mb-8 bg-[#F0FDF4] border border-emerald-200" data-testid="claimed-banner">
            <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-emerald-700 mb-1">Branch agent handoff · {claimedCount} application{claimedCount > 1 ? "s" : ""} linked</div>
            <div className="text-sm text-emerald-900">
              A Poonawalla Fincorp branch agent started {claimedCount > 1 ? "these applications" : "an application"} on your behalf. {claimedCount > 1 ? "They are" : "It is"} now linked to your account — review or continue below.
            </div>
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-px bg-ink-100 hairline mb-10">
          <form onSubmit={startNew} className="lg:col-span-7 bg-white p-8" data-testid="start-new-form">            <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-2">Start a new application</div>
            <h2 className="font-heading text-3xl font-bold mb-5">Apply for a loan in 90 seconds.</h2>
            <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">Applicant full name (for this application)</label>
            <input value={applicantName} onChange={(e) => setApplicantName(e.target.value)}
              data-testid="applicant-name-input"
              className="input w-full py-3 border-0 border-b border-ink-100 focus:outline-none focus:border-ink-900 text-lg mb-6" />
            <button type="submit" disabled={starting} className="btn btn-primary" data-testid="start-application-button">
              <PlusCircle className="w-4 h-4 mr-2" /> {starting ? "Preparing…" : "Begin video call"}
              <ArrowRight className="w-4 h-4 ml-2" />
            </button>
          </form>
          <div className="lg:col-span-5 bg-white p-8">
            <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-3">Your profile</div>
            <DL rows={[
              ["Name", user?.full_name],
              ["Email", user?.email],
              ["Phone", user?.phone || "—"],
              ["Email verified", user?.email_verified ? "YES" : "no"],
              ["Phone verified", user?.phone_verified ? "YES" : "no"],
              ["Sign-in method", user?.auth_provider],
            ]} />
            {!user?.phone_verified && (
              <Link to="/verify-phone" className="btn btn-secondary mt-4 w-full" data-testid="go-verify-phone-btn">Verify phone number</Link>
            )}
          </div>
        </div>

        <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-4">Your applications</div>
        <div className="hairline overflow-hidden mb-10">
          <table className="w-full text-sm" data-testid="my-sessions-table">
            <thead className="bg-[#F8FAFC] hairline-b">
              <tr className="text-left font-mono text-[10px] uppercase tracking-[0.2em] text-ink-500">
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3">Applicant</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Offer</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan="6" className="text-center py-10 text-ink-500">Loading…</td></tr>}
              {!loading && sessions.length === 0 && <tr><td colSpan="6" className="text-center py-10 text-ink-500">No applications yet — start one above</td></tr>}
              {sessions.map((s) => {
                const amt = s.offer?.primary?.approved_amount_inr ?? s.offer?.approved_amount_inr;
                const target = s.status === "completed" ? `/result/${s.session_id}` : `/wizard/${s.session_id}`;
                const isAgent = s.meta?.created_by_admin;
                return (
                  <tr key={s.session_id} onClick={() => nav(target)} className="hairline-b hover:bg-[#FAFBFD] cursor-pointer" data-testid={`my-row-${s.session_id}`}>
                    <td className="px-4 py-3 font-mono text-xs text-ink-500">{new Date(s.created_at).toLocaleString()}</td>
                    <td className="px-4 py-3">
                      {s.applicant_name}
                      {isAgent && <span className="ml-2 text-[9px] font-mono uppercase tracking-wider bg-emerald-100 text-emerald-700 px-1.5 py-0.5">via agent</span>}
                    </td>
                    <td className="px-4 py-3 flex items-center gap-2">{decisionIcon(s)}<span className="font-mono text-xs">{s.status}</span></td>
                    <td className="px-4 py-3 font-mono text-xs">{s.offer?.decision || "—"}</td>
                    <td className="px-4 py-3 font-mono">{amt ? `₹${Number(amt).toLocaleString("en-IN")}` : "—"}</td>
                    <td className="px-4 py-3 text-right"><ArrowRight className="w-4 h-4 inline" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function DL({ rows }) {
  return (
    <dl className="divide-y divide-ink-100">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-5 py-2 text-sm">
          <dt className="col-span-2 text-ink-500">{k}</dt>
          <dd className="col-span-3 font-mono text-ink-900">{v === null || v === undefined || v === "" ? "—" : String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
