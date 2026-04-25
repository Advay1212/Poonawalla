import React, { useEffect, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../lib/api";
import TopBar from "../components/TopBar";
import { CheckCircle2, XCircle, AlertTriangle, ArrowRight, Download, Home, Sparkles, Lightbulb } from "lucide-react";

const fmtINR = (n) => {
  if (n === null || n === undefined || isNaN(n)) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(n));
};

export default function Result() {
  const { sessionId } = useParams();
  const [data, setData] = useState(null);
  const [selectedOffer, setSelectedOffer] = useState(0); // 0 = primary, 1..n = alternatives
  const nav = useNavigate();

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get(`/sessions/${sessionId}`);
        setData(data);
      } catch (e) {
        toast.error("Not found");
        nav("/");
      }
    })();
    // Only re-run when session id changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  if (!data) return <div className="min-h-screen grid place-items-center">Loading…</div>;
  const offer = data.offer || {};
  const risk = data.risk || {};
  const extracted = data.extracted || {};
  const age = data.age_estimate || {};
  const decision = offer.decision || "PENDING";

  // Support both legacy flat offer and new { primary, alternatives } shape
  const primary = offer.primary || {
    product_name: "Personal Loan",
    approved_amount_inr: offer.approved_amount_inr,
    tenure_months: offer.tenure_months,
    interest_rate_pa: offer.interest_rate_pa,
    monthly_emi_inr: offer.monthly_emi_inr,
    processing_fee_inr: offer.processing_fee_inr,
  };
  const alternatives = Array.isArray(offer.alternatives) ? offer.alternatives : [];
  const tips = Array.isArray(offer.personalised_tips) ? offer.personalised_tips : [];
  const allOffers = [{ ...primary, label: "Recommended", _primary: true }, ...alternatives];
  const current = allOffers[selectedOffer] || primary;

  const DECISION_BADGE = {
    APPROVED: { icon: CheckCircle2, text: "Approved", color: "bg-emerald-600" },
    CONDITIONAL: { icon: AlertTriangle, text: "Conditional", color: "bg-amber-500" },
    REJECTED: { icon: XCircle, text: "Declined", color: "bg-signal" },
  };
  const badge = DECISION_BADGE[decision] || { icon: AlertTriangle, text: decision, color: "bg-ink-500" };

  const BIcon = badge.icon;
  const firstName = (extracted.full_name || data.applicant_name || "").trim().split(" ")[0] || "there";

  return (
    <div className="min-h-screen bg-white">
      <TopBar />
      <div className="max-w-[1200px] mx-auto px-6 md:px-10 py-12">
        <div className="font-mono text-[11px] uppercase tracking-[0.3em] text-ink-500 mb-4">Application · {sessionId.slice(0, 8)}</div>
        <div className="flex flex-wrap items-center gap-4 mb-6">
          <h1 className="font-heading text-5xl md:text-6xl font-extrabold tracking-tighter">
            {decision === "REJECTED" ? "Your application status" : `Hi ${firstName}, here's your offer`}
          </h1>
          <span className={`inline-flex items-center gap-2 text-white px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.2em] ${badge.color}`} data-testid="decision-badge">
            <BIcon className="w-4 h-4" /> {badge.text}
          </span>
        </div>

        {offer.rationale && (
          <div className="hairline p-6 mb-10 bg-[#F8FAFC]">
            <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-2 flex items-center gap-2">
              <Sparkles className="w-3 h-3 text-signal" /> Personalised Rationale
            </div>
            <p className="font-heading text-xl leading-snug text-ink-900" data-testid="offer-rationale">{offer.rationale}</p>
          </div>
        )}

        {/* Offer selector */}
        {decision !== "REJECTED" && allOffers.length > 0 && (
          <>
            <div className="flex flex-wrap gap-2 mb-4" data-testid="offer-selector">
              {allOffers.map((o, i) => (
                <button
                  key={o.product_code ? `${o.product_code}-${o.tenure_months || i}` : `${o.label || "primary"}-${i}`}
                  onClick={() => setSelectedOffer(i)}
                  data-testid={`offer-tab-${i}`}
                  className={`px-4 py-2 text-xs font-mono uppercase tracking-[0.2em] border transition-colors
                    ${selectedOffer === i
                      ? "bg-ink-900 text-white border-ink-900"
                      : "bg-white text-ink-700 border-ink-100 hover:border-ink-300"}`}
                >
                  {o.label || (o._primary ? "Recommended" : `Option ${i + 1}`)}
                </button>
              ))}
            </div>

            <div className="hairline grid md:grid-cols-3 gap-px bg-ink-100" data-testid="offer-card">
              <Metric label={current.product_name || "Personal Loan"} sublabel={current.benefit || current.tagline || "Primary offer"} value={fmtINR(current.approved_amount_inr)} accent />
              <Metric label="Tenure" value={current.tenure_months ? `${current.tenure_months} months` : "—"} />
              <Metric label="Interest Rate" value={current.interest_rate_pa ? `${Number(current.interest_rate_pa).toFixed(2)}% p.a.` : "—"} />
              <Metric label="Monthly EMI" value={fmtINR(current.monthly_emi_inr)} accent />
              <Metric label="Processing Fee" value={fmtINR(current.processing_fee_inr)} />
              <Metric label="Total Payable" value={fmtINR((current.monthly_emi_inr || 0) * (current.tenure_months || 0))} />
            </div>
          </>
        )}

        {/* Personalised tips */}
        {tips.length > 0 && (
          <div className="hairline mt-10 p-6">
            <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-3 flex items-center gap-2">
              <Lightbulb className="w-3 h-3 text-signal" /> Personalised Tips for You
            </div>
            <ul className="space-y-2">
              {tips.map((t, i) => (
                <li key={`tip-${i}-${String(t).slice(0, 24)}`} className="flex gap-3 text-ink-700">
                  <span className="font-mono text-signal text-xs mt-1">{String(i + 1).padStart(2, "0")}</span>
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-12 grid md:grid-cols-2 gap-px bg-ink-100">
          <Panel title="Extracted Applicant Data">
            <DL rows={[
              ["Name", extracted.full_name],
              ["Employment", extracted.employment_status],
              ["Occupation", extracted.occupation],
              ["Employer", extracted.employer],
              ["Monthly income", fmtINR(extracted.monthly_income_inr)],
              ["Other income", fmtINR(extracted.other_income_inr)],
              ["Loan purpose", extracted.loan_purpose],
              ["Requested amount", fmtINR(extracted.requested_amount_inr)],
              ["Existing EMIs", fmtINR(extracted.existing_emis_inr)],
            ]} />
          </Panel>
          <Panel title="Risk Signals">
            <DL rows={[
              ["Risk tier", risk.risk_tier],
              ["Risk score", risk.risk_score],
              ["Policy passes", risk.policy_passes === true ? "YES" : risk.policy_passes === false ? "NO" : "—"],
              ["Age range (video)", age.face_detected ? `${age.age_min}–${age.age_max}` : "not detected"],
              ["Age confidence", age.confidence],
              ["AI confidence", offer.confidence ? `${Math.round(offer.confidence * 100)}%` : "—"],
            ]} />
            {Array.isArray(risk.reasons) && risk.reasons.length > 0 && (
              <div className="mt-4">
                <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500 mb-1">Reasons</div>
                <ul className="list-disc ml-5 text-sm text-ink-700 space-y-1">
                  {risk.reasons.map((r, i) => <li key={`reason-${i}-${String(r).slice(0, 24)}`}>{r}</li>)}
                </ul>
              </div>
            )}
          </Panel>
        </div>

        <div className="mt-12 flex flex-wrap gap-3">
          <Link to="/" className="btn btn-ghost" data-testid="back-home-button"><Home className="w-4 h-4 mr-2" />Start over</Link>
          {decision === "APPROVED" && (
            <button className="btn btn-primary" data-testid="accept-offer-button">
              Accept {current.label || "Recommended"} Offer <ArrowRight className="w-4 h-4 ml-2" />
            </button>
          )}
          <button
            className="btn btn-secondary"
            data-testid="download-summary-button"
            onClick={() => {
              const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = `loan-${sessionId.slice(0, 8)}.json`;
              a.click();
            }}
          >
            <Download className="w-4 h-4 mr-2" />Download summary
          </button>
        </div>
      </div>
    </div>
  );
}

function Metric({ label, sublabel, value, accent }) {
  return (
    <div className="bg-white p-8">
      <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-1">{label}</div>
      {sublabel && <div className="text-xs text-ink-500 mb-3">{sublabel}</div>}
      <div className={`font-heading ${accent ? "text-5xl md:text-6xl text-signal" : "text-4xl"} font-extrabold tracking-tighter`}>{value}</div>
    </div>
  );
}

function Panel({ title, children }) {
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
          <dd className="col-span-3 font-mono text-ink-900">{v === null || v === undefined || v === "" ? "—" : String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
