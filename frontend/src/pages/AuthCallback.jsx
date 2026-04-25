import React, { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";

// REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
export default function AuthCallback() {
  const nav = useNavigate();
  const { refresh } = useAuth();
  const processed = useRef(false);

  useEffect(() => {
    if (processed.current) return;
    processed.current = true;

    const hash = window.location.hash || "";
    const m = hash.match(/session_id=([^&]+)/);
    const sessionId = m ? decodeURIComponent(m[1]) : null;
    if (!sessionId) {
      toast.error("No session id in callback URL");
      nav("/login", { replace: true });
      return;
    }
    (async () => {
      try {
        await api.post("/auth/session", { session_id: sessionId }, { withCredentials: true });
        // Clean the fragment from the URL
        window.history.replaceState({}, document.title, window.location.pathname);
        await refresh();
        toast.success("Signed in with Google");
        nav("/dashboard", { replace: true });
      } catch (e) {
        toast.error(e?.response?.data?.detail || "Google sign-in failed");
        nav("/login", { replace: true });
      }
    })();
  // One-shot callback processor on mount; `nav` and `refresh` identities are stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav, refresh]);

  return (
    <div className="min-h-screen grid place-items-center bg-white">
      <div className="text-center">
        <div className="font-mono text-[11px] uppercase tracking-[0.3em] text-ink-500 mb-3">Completing sign-in</div>
        <div className="font-heading text-3xl font-extrabold tracking-tighter">One moment…</div>
      </div>
    </div>
  );
}
