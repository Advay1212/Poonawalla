import React, { useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../lib/api";
import TopBar from "../components/TopBar";
import { ArrowLeft } from "lucide-react";

export default function AdminSessionDetail() {
  const { sessionId } = useParams();
  const [s, setS] = useState(null);
  const nav = useNavigate();

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get(`/admin/sessions/${sessionId}`);
        setS(data);
      } catch (e) {
        if (e?.response?.status === 401) nav("/admin");
        else toast.error("Failed to load session");
      }
    })();
    // Only re-run when session id changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  if (!s) return <div className="min-h-screen grid place-items-center">Loading…</div>;

  return (
    <div className="min-h-screen bg-white">
      <TopBar />
      <div className="max-w-[1440px] mx-auto px-6 md:px-10 py-10">
        <Link to="/admin/dashboard" className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 inline-flex items-center gap-2 mb-4" data-testid="back-to-dashboard">
          <ArrowLeft className="w-3 h-3" /> Back to dashboard
        </Link>
        <h1 className="font-heading text-5xl font-extrabold tracking-tighter mb-1" data-testid="detail-applicant-name">{s.applicant_name}</h1>
        <div className="font-mono text-xs text-ink-500 mb-10">{s.session_id}</div>

        <div className="grid lg:grid-cols-2 gap-px bg-ink-100 hairline">
          <Pane title="Conversation · Transcript">
            <div className="space-y-5">
              {(s.answers || []).map((a) => (
                <div key={a.index} className="hairline-b pb-4">
                  <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500 mb-1">Q{a.index + 1} · {a.key}</div>
                  <div className="text-sm font-heading font-semibold mb-2">{a.question}</div>
                  <div className="text-sm text-ink-700 leading-relaxed">{a.transcript || "(no speech)"}</div>
                </div>
              ))}
              {(s.answers || []).length === 0 && <div className="text-ink-500">No answers recorded.</div>}
            </div>
          </Pane>

          <Pane title="AI Extracted JSON">
            <pre className="font-mono text-xs bg-[#F8FAFC] hairline p-4 overflow-auto">{JSON.stringify(s.extracted || {}, null, 2)}</pre>
            <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500 mt-4 mb-1">Age Estimate</div>
            <pre className="font-mono text-xs bg-[#F8FAFC] hairline p-4 overflow-auto">{JSON.stringify(s.age_estimate || {}, null, 2)}</pre>
          </Pane>

          <Pane title="Risk Evaluation">
            <pre className="font-mono text-xs bg-[#F8FAFC] hairline p-4 overflow-auto">{JSON.stringify(s.risk || {}, null, 2)}</pre>
          </Pane>

          <Pane title="Loan Offer">
            <pre className="font-mono text-xs bg-[#F8FAFC] hairline p-4 overflow-auto">{JSON.stringify(s.offer || {}, null, 2)}</pre>
          </Pane>

          <Pane title="Audit Metadata">
            <DL rows={[
              ["Status", s.status],
              ["IP", s.meta?.ip],
              ["User Agent", s.meta?.user_agent],
              ["Consent", s.consent?.given ? "YES" : "NO"],
              ["Consent at", s.consent?.at],
              ["Created at", s.created_at],
              ["Completed at", s.completed_at],
            ]} />
          </Pane>

          <Pane title="Agent Trace">
            <div className="space-y-3">
              {(s.ai_trace || []).map((t, i) => (
                <div key={`${t.step || "step"}-${t.at || i}`} className="hairline p-3">
                  <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500">{i + 1}. {t.step} · {t.at}</div>
                </div>
              ))}
              {(s.ai_trace || []).length === 0 && <div className="text-ink-500 text-sm">No trace yet.</div>}
            </div>
          </Pane>
        </div>
      </div>
    </div>
  );
}

function Pane({ title, children }) {
  return (
    <div className="bg-white p-6">
      <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-4">{title}</div>
      {children}
    </div>
  );
}
function DL({ rows }) {
  return (
    <dl className="divide-y divide-ink-100">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-5 py-2 text-sm">
          <dt className="col-span-2 text-ink-500">{k}</dt>
          <dd className="col-span-3 font-mono break-all">{v === null || v === undefined || v === "" ? "—" : String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
