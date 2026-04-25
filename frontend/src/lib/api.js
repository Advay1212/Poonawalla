import axios from "axios";

const BASE = process.env.REACT_APP_BACKEND_URL;
export const API = `${BASE}/api`;

export const api = axios.create({ baseURL: API });

// SECURITY NOTE:
// -----------------------------------------------------------------------------
// This app's authentication uses TWO mechanisms:
//   1. Google OAuth via Emergent Auth — tokens are stored in httpOnly cookies
//      (set server-side via Set-Cookie in /api/auth/session). These are the
//      most secure and are NEVER touched by JS / localStorage / sessionStorage.
//   2. Email+password login — returns a short-lived JWT which we keep in
//      sessionStorage so it is cleared when the tab closes. This is an
//      acceptable XSS trade-off for MVP / demo. Production hardening plan
//      (tracked in PRD backlog):
//        (a) move email+password JWT to httpOnly cookies too,
//        (b) pair with CSRF tokens,
//        (c) or swap for provider-issued refresh tokens.
// -----------------------------------------------------------------------------
const TOKEN_KEY = "admin_token";

function devWarn(where, err) {
  if (process.env.NODE_ENV === "development") {
    // eslint-disable-next-line no-console
    console.warn(`[auth-storage] ${where}:`, err?.message || err);
  }
}

export function setAuthToken(token) {
  if (token) {
    api.defaults.headers.common["Authorization"] = `Bearer ${token}`;
    try { sessionStorage.setItem(TOKEN_KEY, token); } catch (err) { devWarn("setItem", err); }
  } else {
    delete api.defaults.headers.common["Authorization"];
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (err) { devWarn("removeItem session", err); }
    try { localStorage.removeItem(TOKEN_KEY); } catch (err) { devWarn("removeItem local", err); }
  }
}

// Hydrate token from sessionStorage (migrate from legacy localStorage if present)
let existing = null;
try { existing = sessionStorage.getItem(TOKEN_KEY); } catch (err) { devWarn("sessionStorage.getItem", err); }
if (!existing) {
  try {
    existing = localStorage.getItem(TOKEN_KEY);
    if (existing) {
      sessionStorage.setItem(TOKEN_KEY, existing);
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch (err) { devWarn("localStorage migration", err); }
}
if (existing) {
  api.defaults.headers.common["Authorization"] = `Bearer ${existing}`;
}
