import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { LogOut, LayoutDashboard } from "lucide-react";

export default function TopBar({ variant = "light" }) {
  const dark = variant === "dark";
  const { user, logout } = useAuth();
  const nav = useNavigate();

  return (
    <header className={`hairline-b ${dark ? "bg-ink-900 text-white" : "bg-white"}`}>
      <div className="max-w-[1440px] mx-auto flex items-center justify-between px-6 md:px-10 py-4">
        <Link to="/" className="flex items-center gap-3" data-testid="brand-home-link">
          <div className={`w-9 h-9 grid place-items-center ${dark ? "bg-white text-ink-900" : "bg-ink-900 text-white"}`}>
            <span className="font-heading font-extrabold text-lg">P</span>
          </div>
          <div className="leading-tight">
            <div className="font-heading font-extrabold tracking-tight text-lg">Poonawalla Fincorp</div>
            <div className="text-[10px] uppercase tracking-[0.25em] opacity-70">Loan Wizard · v1.1</div>
          </div>
        </Link>
        <nav className="flex items-center gap-3 text-sm">
          <span className="hidden lg:inline font-mono text-xs opacity-60">SECURE · VIDEO · AGENTIC</span>
          {user ? (
            <>
              <Link to="/dashboard" className="btn btn-ghost !py-2 !px-3 text-xs" data-testid="nav-dashboard-link">
                <LayoutDashboard className="w-3.5 h-3.5 mr-1" /> Dashboard
              </Link>
              <div className="hidden md:flex items-center gap-2 text-xs">
                {user.picture ? (
                  <img src={user.picture} alt="" className="w-6 h-6 rounded-full" />
                ) : (
                  <div className={`w-6 h-6 grid place-items-center font-mono text-[10px] ${dark ? "bg-white text-ink-900" : "bg-ink-900 text-white"}`}>
                    {(user.full_name || user.email)[0]?.toUpperCase()}
                  </div>
                )}
                <span className="font-medium max-w-[120px] truncate">{user.full_name || user.email}</span>
              </div>
              <button onClick={async () => { await logout(); nav("/"); }} className="btn btn-ghost !py-2 !px-3 text-xs" data-testid="topbar-logout-button">
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="btn btn-ghost !py-2 !px-3 text-xs" data-testid="nav-login-link">Sign In</Link>
              <Link to="/admin" className="btn btn-ghost !py-2 !px-3 text-xs opacity-60" data-testid="nav-admin-link">Admin</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
