import React, { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { X, Copy, MessageSquare, Send, Check, QrCode } from "lucide-react";

export default function NewLeadModal({ open, onClose, onCreated }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [channel, setChannel] = useState("manual");
  const [loading, setLoading] = useState(false);
  const [lead, setLead] = useState(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const reset = () => { setName(""); setPhone(""); setChannel("manual"); setLead(null); setCopied(false); };
  const close = () => { reset(); onClose(); };

  const submit = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) { toast.error("Name required"); return; }
    setLoading(true);
    try {
      const { data } = await api.post("/admin/leads", {
        applicant_name: name.trim(),
        phone: phone.trim() || null,
        channel,
      });
      setLead(data);
      onCreated && onCreated(data);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Failed to create lead");
    } finally {
      setLoading(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(lead.link);
      setCopied(true);
      toast.success("Link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      toast.error("Copy failed");
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm grid place-items-center p-4" data-testid="new-lead-modal">
      <div className="bg-white w-full max-w-lg hairline">
        <div className="flex items-center justify-between px-6 py-4 hairline-b">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.3em] text-ink-500">Create Lead</div>
            <div className="font-heading text-xl font-bold">{lead ? "Share secure link" : "New applicant"}</div>
          </div>
          <button onClick={close} data-testid="close-lead-modal" className="p-1 hover:bg-ink-100"><X className="w-4 h-4" /></button>
        </div>

        {!lead ? (
          <form onSubmit={submit} className="p-6 space-y-5">
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">Applicant full name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} data-testid="lead-name-input"
                className="w-full text-lg py-2 border-0 border-b border-ink-100 focus:outline-none focus:border-ink-900"
                placeholder="e.g. Vikram Shetty" />
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">Phone (with country code)</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} data-testid="lead-phone-input"
                className="w-full text-lg py-2 border-0 border-b border-ink-100 focus:outline-none focus:border-ink-900"
                placeholder="+919876543210" />
              <div className="mt-2 text-[10px] font-mono text-ink-500">
                If this phone is already registered + verified, the session will auto-link to that customer's account.
                Otherwise it will link as soon as they sign up and verify this phone.
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-[0.25em] text-ink-500 mb-2">Source channel</label>
              <select value={channel} onChange={(e) => setChannel(e.target.value)} data-testid="lead-channel-select"
                className="w-full text-sm py-2 border-0 border-b border-ink-100 focus:outline-none focus:border-ink-900 font-mono">
                <option value="manual">Manual (branch agent)</option>
                <option value="sms">SMS campaign</option>
                <option value="whatsapp">WhatsApp campaign</option>
                <option value="qr">QR code / poster</option>
                <option value="campaign">Marketing campaign</option>
              </select>
            </div>
            <button type="submit" disabled={loading} className="btn btn-primary w-full" data-testid="create-lead-submit">
              {loading ? "Creating…" : "Generate secure link"}
            </button>
          </form>
        ) : (
          <div className="p-6 space-y-5">
            {lead.claim_status === "claimed" ? (
              <div className="hairline p-3 bg-[#F0FDF4] border border-emerald-200">
                <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-emerald-700">Auto-linked to existing account</div>
                <div className="text-xs text-emerald-900 mt-1">This phone was already registered — the session will show up in that customer's dashboard immediately.</div>
              </div>
            ) : (
              <div className="hairline p-3 bg-[#FFF7ED] border border-amber-200">
                <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-amber-700">Pending claim</div>
                <div className="text-xs text-amber-900 mt-1">No registered account yet for this phone. The session will auto-attach as soon as the customer signs up and verifies this phone number.</div>
              </div>
            )}

            <div className="grid place-items-center py-4 bg-[#F8FAFC] hairline">
              <QRCodeSVG value={lead.link} size={200} level="M" includeMargin={false} data-testid="lead-qr-code" />
              <div className="mt-3 font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500 flex items-center gap-1">
                <QrCode className="w-3 h-3" /> Scan on customer's phone to continue
              </div>
            </div>

            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500 mb-1">Shareable link</div>
              <div className="flex items-center gap-2">
                <div className="flex-1 font-mono text-xs bg-ink-100 p-2 truncate" data-testid="lead-link">{lead.link}</div>
                <button onClick={copyLink} className="btn btn-ghost !py-2 !px-3" data-testid="copy-lead-link">
                  {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {lead.share?.sms && (
                <a href={lead.share.sms} className="btn btn-ghost" data-testid="send-sms-button">
                  <MessageSquare className="w-4 h-4 mr-2" /> Send SMS
                </a>
              )}
              {lead.share?.whatsapp && (
                <a href={lead.share.whatsapp} target="_blank" rel="noreferrer" className="btn btn-secondary" data-testid="send-whatsapp-button">
                  <Send className="w-4 h-4 mr-2" /> WhatsApp
                </a>
              )}
            </div>

            <div className="hairline-t pt-4 flex gap-2">
              <button onClick={reset} className="btn btn-ghost flex-1" data-testid="create-another-lead">Create another</button>
              <button onClick={close} className="btn btn-primary flex-1" data-testid="done-lead-button">Done</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
