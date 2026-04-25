import React from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider } from "./lib/auth";
import ProtectedRoute from "./components/ProtectedRoute";
import Login from "./pages/Login";
import AuthCallback from "./pages/AuthCallback";
import VerifyPhone from "./pages/VerifyPhone";
import ForgotPassword from "./pages/ForgotPassword";
import Dashboard from "./pages/Dashboard";
import Wizard from "./pages/Wizard";
import Result from "./pages/Result";
import AdminLogin from "./pages/AdminLogin";
import AdminDashboard from "./pages/AdminDashboard";
import AdminSessionDetail from "./pages/AdminSessionDetail";
import Landing from "./pages/Landing";

// If we come back from Emergent OAuth with #session_id=... on any route,
// reroute to /auth/callback which handles the exchange.
function SessionHashRouter({ children }) {
  const loc = useLocation();
  if (loc.hash && loc.hash.includes("session_id=")) {
    return <Navigate to={`/auth/callback${loc.hash}`} replace />;
  }
  return children;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Toaster position="top-right" richColors />
        <SessionHashRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/verify-phone" element={<ProtectedRoute><VerifyPhone /></ProtectedRoute>} />
            <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/wizard/:sessionId" element={<Wizard />} />
            <Route path="/result/:sessionId" element={<Result />} />
            <Route path="/admin" element={<AdminLogin />} />
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
            <Route path="/admin/sessions/:sessionId" element={<AdminSessionDetail />} />
          </Routes>
        </SessionHashRouter>
      </AuthProvider>
    </BrowserRouter>
  );
}
