import React from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import TopBar from "../components/TopBar";
import { useAuth } from "../lib/auth";
import { ArrowRight, ShieldCheck, Video, Brain, FileSignature, Smartphone } from "lucide-react";

export default function Landing() {
  const { user } = useAuth();
  const ctaHref = user ? "/dashboard" : "/login";
  const ctaLabel = user ? "Go to dashboard" : "Sign in to begin";

  return (
    <div className="min-h-screen bg-white text-ink-900">
      <TopBar />

      <section className="max-w-[1440px] mx-auto px-6 md:px-10 py-12 md:py-20 grid lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 fade-up">
          <div className="text-[11px] font-mono uppercase tracking-[0.3em] text-ink-500 mb-6">
            01 / AI Video Call Onboarding
          </div>
          <h1 className="font-heading font-extrabold tracking-tighter leading-[0.95] text-5xl md:text-7xl lg:text-8xl">
            No forms.<br/>
            Just a <span className="text-signal">conversation</span>.
          </h1>
          <p className="mt-8 max-w-xl text-ink-500 text-lg leading-relaxed">
            Apply for a personal loan through a short, secure video call with our Agentic AI.
            Speak naturally. We handle the rest — identity, risk, offer — in under a minute.
          </p>

          <div className="mt-10 flex flex-wrap gap-3">
            <Link to={ctaHref} className="btn btn-primary group" data-testid="landing-cta-button">
              {ctaLabel}
              <ArrowRight className="ml-2 w-4 h-4 transition-transform group-hover:translate-x-1" />
            </Link>
            {!user && (
              <Link to="/login" className="btn btn-ghost" data-testid="landing-signup-button">
                Create an account
              </Link>
            )}
          </div>
          <div className="mt-4 flex items-center gap-2 text-xs text-ink-500">
            <ShieldCheck className="w-3.5 h-3.5" />
            End-to-end encrypted. Your consent is captured on video.
          </div>
        </div>

        <aside className="lg:col-span-5 grid content-start gap-px bg-ink-100">
          {[
            { icon: Video, title: "01. Record", desc: "Answer 5 short questions on webcam. No typing." },
            { icon: Brain, title: "02. Extract", desc: "Whisper STT + GPT-4o extract structured facts in real time." },
            { icon: ShieldCheck, title: "03. Assess", desc: "Risk engine combines policy, age estimate & income signals." },
            { icon: FileSignature, title: "04. Offer", desc: "Receive a personalised loan offer — instantly." },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="bg-white p-6 hover:bg-[#FCFCFD] transition-colors">
              <div className="flex items-center gap-3 mb-2">
                <Icon className="w-4 h-4 text-signal" />
                <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500">{title}</div>
              </div>
              <div className="font-heading font-semibold text-xl">{desc}</div>
            </div>
          ))}
        </aside>
      </section>

      <section className="hairline-t bg-[#F8FAFC]">
        <div className="max-w-[1440px] mx-auto px-6 md:px-10 py-10 grid grid-cols-2 md:grid-cols-4 gap-6">
          {[
            ["< 90s", "Average application time"],
            ["98.7%", "Speech recognition accuracy"],
            ["100%", "Consent captured on video"],
            ["0", "Physical documents needed"],
          ].map(([k, v]) => (
            <div key={v} className="py-4">
              <div className="font-heading font-extrabold text-3xl md:text-5xl tracking-tighter">{k}</div>
              <div className="text-xs text-ink-500 mt-2 uppercase tracking-[0.2em]">{v}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="hairline-t">
        <div className="max-w-[1440px] mx-auto px-6 md:px-10 py-12 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7">
            <div className="font-mono text-[11px] uppercase tracking-[0.3em] text-ink-500 mb-4">02 / Continue on your phone</div>
            <h2 className="font-heading font-extrabold tracking-tighter text-3xl md:text-5xl leading-tight">
              Prefer your mobile?<br/>
              <span className="text-signal">Scan and switch</span> in a tap.
            </h2>
            <p className="mt-5 max-w-lg text-ink-500 leading-relaxed">
              Our branch agents use this same screen — point your phone's camera at the QR code to continue the video onboarding on your own device with the same secure session.
            </p>
            <div className="mt-6 inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.25em] text-ink-500">
              <Smartphone className="w-3.5 h-3.5" /> Works with any camera app
            </div>
          </div>
          <div className="lg:col-span-5 grid place-items-center">
            <div className="hairline p-6 bg-white">
              <QRCodeSVG value={typeof window !== "undefined" ? window.location.origin : "/"} size={220} level="M" includeMargin={false} data-testid="landing-qr" />
              <div className="mt-3 text-center font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500">Scan to open on phone</div>
            </div>
          </div>
        </div>
      </section>

      <footer className="hairline-t">
        <div className="max-w-[1440px] mx-auto px-6 md:px-10 py-6 flex flex-wrap justify-between text-xs text-ink-500 font-mono">
          <span>© 2026 Poonawalla Fincorp · All rights reserved</span>
          <span>v1.1.0 · agentic-ai-onboarding</span>
        </div>
      </footer>
    </div>
  );
}
