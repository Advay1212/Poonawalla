import React, { useEffect, useRef, useState } from "react";

/**
 * Aria — the AI loan advisor avatar.
 * States: "idle" | "speaking" | "listening" | "thinking"
 * When `audioUrl` is provided AND state === "speaking", we run a Web Audio analyser
 * to drive the mouth/rings amplitude in near real time.
 */
export default function AiAvatar({ state = "idle", audioUrl, onEnded, label = "Aria", subtitle }) {
  const audioRef = useRef(null);
  const [level, setLevel] = useState(0);
  const rafRef = useRef(null);
  const ctxRef = useRef(null);
  const analyserRef = useRef(null);

  // Play audio whenever audioUrl changes and state is speaking
  useEffect(() => {
    if (!audioRef.current) return;
    if (state === "speaking" && audioUrl) {
      audioRef.current.src = audioUrl;
      audioRef.current.play().catch(() => {/* autoplay may be blocked; user must click */});
      hookAnalyser();
    } else {
      try { audioRef.current.pause(); } catch (e) { /* ignore pause errors */ }
      setLevel(0);
      cancelAnimationFrame(rafRef.current);
    }
    return () => cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioUrl, state]);

  const hookAnalyser = () => {
    try {
      if (!ctxRef.current) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const ctx = new Ctx();
        const src = ctx.createMediaElementSource(audioRef.current);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        analyser.connect(ctx.destination);
        ctxRef.current = ctx;
        analyserRef.current = analyser;
      }
      if (ctxRef.current.state === "suspended") ctxRef.current.resume();
      const data = new Uint8Array(analyserRef.current.frequencyBinCount);
      const tick = () => {
        analyserRef.current.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setLevel(Math.min(1, avg / 110));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (err) {
      if (process.env.NODE_ENV === "development") {
        // eslint-disable-next-line no-console
        console.warn("AiAvatar analyser unavailable, falling back to synthetic animation", err);
      }
      // Analyser not available — fall back to pulsing animation
      let t = 0;
      const tick = () => {
        t += 0.08;
        setLevel(0.3 + 0.35 * Math.abs(Math.sin(t)));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    }
  };

  // Drive listening/thinking pulses
  useEffect(() => {
    if (state === "listening") {
      let t = 0;
      const tick = () => {
        t += 0.06;
        setLevel(0.2 + 0.25 * Math.abs(Math.sin(t)));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
      return () => cancelAnimationFrame(rafRef.current);
    }
    if (state === "thinking") {
      let t = 0;
      const tick = () => {
        t += 0.04;
        setLevel(0.15 + 0.15 * Math.abs(Math.sin(t * 2)));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
      return () => cancelAnimationFrame(rafRef.current);
    }
    if (state === "idle") setLevel(0);
  // Only re-run when avatar state changes; ref updates inside are intentional.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const ringScale1 = 1 + level * 0.12;
  const ringScale2 = 1 + level * 0.22;

  const MOUTH_SCALE_BY_STATE = { listening: 0.15, thinking: 0.18, idle: 0.18 };
  const mouthScaleY = state === "speaking"
    ? 0.45 + level * 1.2
    : (MOUTH_SCALE_BY_STATE[state] ?? 0.18);
  const eyeOpen = state === "thinking" ? 0.3 : 1;

  // Color palette per state
  const ACCENT_BY_STATE = {
    speaking: "#E11D48",
    listening: "#2563EB",
    thinking: "#D97706",
    idle: "#0F172A",
  };
  const accent = ACCENT_BY_STATE[state] ?? ACCENT_BY_STATE.idle;

  return (
    <div className="flex items-center gap-4 glass-dark px-4 py-3" data-testid="ai-avatar-card">
      <audio ref={audioRef} onEnded={() => { setLevel(0); onEnded && onEnded(); }} className="hidden" />
      <div className="relative w-16 h-16 grid place-items-center">
        {/* pulse rings */}
        <div
          className="absolute inset-0 rounded-full border"
          style={{
            borderColor: accent,
            opacity: 0.35,
            transform: `scale(${ringScale2})`,
            transition: "transform 80ms linear",
          }}
        />
        <div
          className="absolute inset-2 rounded-full border"
          style={{
            borderColor: accent,
            opacity: 0.6,
            transform: `scale(${ringScale1})`,
            transition: "transform 80ms linear",
          }}
        />
        {/* avatar head */}
        <svg viewBox="0 0 100 100" className="relative w-12 h-12 drop-shadow">
          <defs>
            <linearGradient id="ariaHead" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#F1F5F9" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="44" fill="url(#ariaHead)" stroke={accent} strokeWidth="2" />
          {/* eyes */}
          <g fill={accent}>
            <ellipse cx="36" cy="44" rx="3.2" ry={3.2 * eyeOpen} />
            <ellipse cx="64" cy="44" rx="3.2" ry={3.2 * eyeOpen} />
          </g>
          {/* eyebrow blips when thinking */}
          {state === "thinking" && (
            <g stroke={accent} strokeWidth="1.5" strokeLinecap="round" fill="none">
              <path d="M30 36 L42 36" />
              <path d="M58 36 L70 36" />
            </g>
          )}
          {/* mouth */}
          <g transform={`translate(50 64) scale(1 ${mouthScaleY})`}>
            <rect x="-11" y="-6" width="22" height="12" rx="6" fill={accent} />
            <rect x="-7" y="-2" width="14" height="3" rx="1.5" fill="#FFFFFF" opacity="0.4" />
          </g>
        </svg>
      </div>

      <div className="leading-tight">
        <div className="font-heading font-bold text-base">{label}</div>
        <div className="font-mono text-[10px] uppercase tracking-[0.25em] opacity-70">
          {subtitle || stateToLabel(state)}
        </div>
      </div>
    </div>
  );
}

function stateToLabel(s) {
  return {
    idle: "Standing by",
    speaking: "Speaking…",
    listening: "Listening…",
    thinking: "Thinking…",
  }[s] || s;
}
