import { useState } from "react";
import { resetPassword } from "../lib/auth";
import { ApiError, toApiError } from "../lib/apiErrors";

interface Props {
  onLogin: (email: string, password: string) => Promise<void> | void;
  onSignUp: () => void;
}

export default function LoginScreen({ onLogin, onSignUp }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const handleLogin = async () => {
    if (submitting) return;
    setFormError(null);

    // Minimal client-side validation before hitting the network.
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
    const passwordOk = password.length >= 8;
    if (!emailOk || !passwordOk) {
      setFormError("Enter a valid email and password (8+ characters).");
      return;
    }

    setSubmitting(true);
    try {
      await onLogin(email.trim(), password);
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : toApiError(err);

      if (apiErr.code === "network" || apiErr.status === 0 || !navigator.onLine) {
        setFormError("Can't reach the server right now. Check your connection and try again.");
      } else if (apiErr.code === "school_suspended") {
        // The global wrapper signed the user out + shows Service Unavailable.
        setFormError("Your school's access is currently suspended.");
      } else {
        setFormError("Invalid email or password.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setResetSent(false);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError("Enter your account email above first, then tap reset.");
      return;
    }
    setFormError(null);
    try {
      await resetPassword(email.trim());
      setResetSent(true);
    } catch {
      setFormError("Couldn't send a reset link. Try again in a moment.");
    }
  };

  return (
    <div className="flex min-h-screen bg-gray-50">
      {/* Left branding panel (desktop/tablet) */}
      <div className="hidden lg:flex lg:w-1/2 xl:w-[46%] bg-gray-900 flex-col items-center justify-center p-16 text-white">
        <div className="w-16 h-16 bg-blue-500 rounded-2xl flex items-center justify-center mb-6">
          <GraduationCapIcon white />
        </div>
        <h2 className="text-3xl font-bold mb-3 text-center">Mwalimu Mkononi</h2>
        <p className="text-gray-400 text-center max-w-xs text-sm leading-relaxed">
          Your personal CBC tutor — available any time, any subject, wherever you study.
        </p>
        <div className="mt-12 space-y-4 w-full max-w-xs">
          {[
            "AI explanations in simple Kenyan English",
            "Maths with step-by-step workings",
            "Quizzes based on CBC content",
          ].map((f) => (
            <div key={f} className="flex items-center gap-3">
              <div className="w-5 h-5 rounded-full bg-blue-500/20 flex items-center justify-center flex-shrink-0">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="3" strokeLinecap="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <span className="text-sm text-gray-300">{f}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Right: form */}
      <div className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-[420px] rounded-[28px] border border-gray-100 bg-white px-7 py-8 shadow-xl">
          <div className="flex flex-col items-center mb-6">
            <div className="w-14 h-14 bg-blue-100 rounded-2xl flex items-center justify-center mb-3">
              <GraduationCapIcon />
            </div>
            <h1 className="text-xl font-semibold leading-tight text-gray-900">Mwalimu Mkononi</h1>
            <p className="text-sm text-gray-500 mt-1">Log in to continue</p>
          </div>

        {formError && (
          <div className="mb-4 flex items-start gap-2 bg-red-50 border border-red-100 rounded-xl px-3 py-2.5">
            <ErrorIcon />
            <p className="text-sm text-red-700 leading-snug">{formError}</p>
          </div>
        )}

        {resetSent && (
          <div className="mb-4 flex items-start gap-2 bg-blue-50 border border-blue-100 rounded-xl px-3 py-2.5">
            <p className="text-sm text-blue-700 leading-snug">
              If that email exists, a password-reset link is on its way.
            </p>
          </div>
        )}

        <div className="space-y-4">
          <div>
            <label className="block text-sm text-gray-600 mb-1.5">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all bg-white"
            />
          </div>

          <div>
            <label className="block text-sm text-gray-600 mb-1.5">Password</label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full border border-gray-200 rounded-xl px-4 py-3 pr-11 text-sm text-gray-900 placeholder-gray-400 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 transition-all bg-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleForgotPassword}
              className="text-sm text-blue-600 font-medium hover:text-blue-800"
            >
              Forgot password?
            </button>
          </div>
        </div>

        <button
          onClick={handleLogin}
          disabled={submitting}
          className="mt-5 w-full bg-gray-900 text-white font-semibold text-base py-3.5 rounded-2xl hover:bg-black active:scale-[0.98] transition-transform disabled:opacity-60"
        >
          {submitting ? "Logging in..." : "Log in"}
        </button>

        <p className="text-center text-sm text-gray-500 mt-5">
          New here?{" "}
          <button onClick={onSignUp} className="text-blue-600 font-semibold hover:text-blue-800">
            Sign up
          </button>
        </p>
        </div>
      </div>
    </div>
  );
}

function GraduationCapIcon({ white }: { white?: boolean }) {
  return (
    <svg
      width="40"
      height="40"
      viewBox="0 0 24 24"
      fill="none"
      stroke={white ? "#ffffff" : "#2563eb"}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M22 10L12 5L2 10L12 15L22 10Z" />
      <path d="M6 12V16C6 17.5 8.7 19 12 19C15.3 19 18 17.5 18 16V12" />
      <path d="M22 10V16" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

function ErrorIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-red-500 flex-shrink-0 mt-0.5">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}
