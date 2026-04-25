import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api, setAuthToken } from "../lib/api";
import TopBar from "../components/TopBar";
import NewLeadModal from "../components/NewLeadModal";
import { LogOut, Search, RefreshCw, UserPlus } from "lucide-react";

const statusColor = {
  started: "bg-ink-100 text-ink-700",
  recording: "bg-blue-100 text-blue-800",
  processing: "bg-amber-100 text-amber-800",
  completed: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-800",
};

const decisionColor = {
  APPROVED: "bg-emerald-600 text-white",
  CONDITIONAL: "bg-amber-500 text-white",
  REJECTED: "bg-signal text-white",
};

export default function AdminDashboard() {
  const [items, setItems] = useState([]);
  const [kpis, setKpis] = useState({});
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [leadModalOpen, setLeadModalOpen] = useState(false);
  const nav = useNavigate();

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/admin/sessions", { params: { status: statusFilter || undefined } });
      setItems(data.items || []);
      setKpis(data.kpis || {});
    } catch (e) {
      if (e?.response?.status === 401) { nav("/admin"); return; }
      toast.error("Could not load sessions");
    } finally { setLoading(false); }
  };
  // AdminDashboard: reload sessions whenever the status filter changes. `load` captures
  // the filter state via closure; listing it in deps would cause render loops.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [statusFilter]);

  const filtered = items.filter((s) => {
    const hay = `${s.applicant_name} ${s.session_id} ${s.extracted?.loan_purpose || ""}`.toLowerCase();
    return hay.includes(q.toLowerCase());
  });

  const logout = () => { setAuthToken(null); nav("/admin"); };

  return (
    <div className="min-h-screen bg-white">
      <TopBar />
      <div className="max-w-[1440px] mx-auto px-6 md:px-10 py-10">
        <div className="flex items-center justify-between mb-8 gap-4 flex-wrap">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.3em] text-ink-500 mb-2">Control Room</div>
            <h1 className="font-heading text-5xl font-extrabold tracking-tighter">Applications</h1>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setLeadModalOpen(true)} className="btn btn-primary" data-testid="new-lead-button">
              <UserPlus className="w-4 h-4 mr-2" /> New Lead
            </button>
            <button onClick={load} className="btn btn-ghost" data-testid="refresh-button"><RefreshCw className="w-4 h-4" /></button>
            <button onClick={logout} className="btn btn-ghost" data-testid="logout-button"><LogOut className="w-4 h-4 mr-2" />Logout</button>
          </div>
        </div>

        <NewLeadModal open={leadModalOpen} onClose={() => setLeadModalOpen(false)} onCreated={() => load()} />

        {/* KPIs */}
        <div className="hairline grid grid-cols-2 md:grid-cols-4 gap-px bg-ink-100 mb-8">
          {[
            ["Total", kpis.total || 0],
            ["Completed", kpis.completed || 0],
            ["In progress", kpis.in_progress || 0],
            ["Approved", kpis.approved || 0],
          ].map(([k, v]) => (
            <div key={k} className="bg-white p-6">
              <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500 mb-2">{k}</div>
              <div className="font-heading text-4xl font-extrabold tracking-tighter" data-testid={`kpi-${k.toLowerCase().replace(' ','-')}`}>{v}</div>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="flex items-center gap-3 mb-5">
          <div className="hairline flex items-center px-3 py-2 flex-1 max-w-md">
            <Search className="w-4 h-4 text-ink-500" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, session id, purpose…"
              className="flex-1 ml-2 py-1 focus:outline-none text-sm" data-testid="search-input" />
          </div>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
            className="hairline px-3 py-2 text-sm font-mono" data-testid="status-filter">
            <option value="">All statuses</option>
            <option value="started">started</option>
            <option value="recording">recording</option>
            <option value="processing">processing</option>
            <option value="completed">completed</option>
          </select>
        </div>

        {/* Table */}
        <div className="hairline overflow-hidden">
          <table className="w-full text-sm" data-testid="sessions-table">
            <thead className="bg-[#F8FAFC] hairline-b">
              <tr className="text-left font-mono text-[10px] uppercase tracking-[0.2em] text-ink-500">
                <th className="px-4 py-3">Applicant</th>
                <th className="px-4 py-3">Session</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Risk</th>
                <th className="px-4 py-3">Decision</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan="7" className="text-center py-12 text-ink-500">Loading…</td></tr>}
              {!loading && filtered.length === 0 && <tr><td colSpan="7" className="text-center py-12 text-ink-500">No sessions yet</td></tr>}
              {filtered.map((s) => (
                <tr key={s.session_id} onClick={() => nav(`/admin/sessions/${s.session_id}`)}
                  className="hairline-b hover:bg-[#FAFBFD] cursor-pointer" data-testid={`row-${s.session_id}`}>
                  <td className="px-4 py-3 font-medium">
                    {s.applicant_name}
                    {s.meta?.created_by_admin && (
                      <span className={`ml-2 text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 ${
                        s.meta?.claim_status === "claimed"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-amber-100 text-amber-700"
                      }`}>
                        {s.meta?.claim_status === "claimed" ? "linked" : "pending claim"}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-ink-500">{s.session_id.slice(0, 8)}</td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 text-[10px] uppercase font-mono tracking-wider ${statusColor[s.status] || "bg-ink-100"}`}>{s.status}</span></td>
                  <td className="px-4 py-3 font-mono text-xs">{s.risk?.risk_tier || "—"} · {s.risk?.risk_score ?? "—"}</td>
                  <td className="px-4 py-3">{s.offer?.decision ? <span className={`px-2 py-0.5 text-[10px] font-mono tracking-wider ${decisionColor[s.offer.decision] || "bg-ink-100"}`}>{s.offer.decision}</span> : "—"}</td>
                  <td className="px-4 py-3 font-mono">{
                    (() => {
                      const amt = s.offer?.primary?.approved_amount_inr ?? s.offer?.approved_amount_inr;
                      return amt ? `₹${Number(amt).toLocaleString("en-IN")}` : "—";
                    })()
                  }</td>
                  <td className="px-4 py-3 font-mono text-xs text-ink-500">{new Date(s.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
