import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import LoginScreen from "./components/LoginScreen";
import SignUpScreen from "./components/SignUpScreen";
import HomeScreen from "./components/HomeScreen";
import LearnScreen from "./components/LearnScreen";
import QuizScreen from "./components/QuizScreen";
import UploadsScreen from "./components/UploadsScreen";
import ServiceUnavailable from "./components/ServiceUnavailable";
import OfflineScreen from "./components/OfflineScreen";
import DesktopShell from "./layouts/DesktopShell";
import { UserProvider } from "./lib/userContext";
import { supabase } from "./lib/supabase";
import { setOnSchoolSuspended, resetSuspensionHandled } from "./lib/api";
import { login, signUp, logout, fetchMe, type SignUpInput } from "./lib/auth";
import { ApiError, toApiError } from "./lib/apiErrors";

type AppStatus = "loading" | "guest" | "app" | "suspended";

export default function App() {
  const [status, setStatus] = useState<AppStatus>("loading");
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const navigate = useNavigate();

  // ---- Track connectivity: show the offline screen whenever the browser reports it ----
  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // ---- Boot: restore session, check subscription, wire global handler ----
  useEffect(() => {
    let cancelled = false;

    setOnSchoolSuspended(() => {
      resetSuspensionHandled();
      if (!cancelled) setStatus("suspended");
    });

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event) => {
        if (event === "SIGNED_OUT" && !cancelled) {
          setStatus("guest");
          navigate("/login");
        }
      },
    );

    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;

      if (session) {
        try {
          await fetchMe();
          if (!cancelled) setStatus("app");
        } catch (err) {
          const e = err instanceof ApiError ? err : toApiError(err);
          if (cancelled) return;
          if (e.code === "school_suspended") {
            setStatus("suspended");
          } else if (e.code === "unauthorized") {
            await supabase.auth.signOut();
            setStatus("guest");
            navigate("/login");
          } else {
            setStatus("app");
          }
        }
      } else {
        setStatus("guest");
        navigate("/login");
      }
    })();

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const handleLogin = async (email: string, password: string) => {
    await login(email, password);
    await fetchMe();
    setStatus("app");
    navigate("/");
  };

  const handleSignUp = async (input: SignUpInput) => {
    await signUp(input);
    // The signup Edge Function creates the account + profile but returns no
    // session token, so sign the user in with the same credentials (the
    // backend auto-confirms new accounts), then load their profile.
    await login(input.email, input.password);
    await fetchMe();
    setStatus("app");
    navigate("/");
  };

  const handleLogout = async () => {
    await logout();
    setStatus("guest");
    navigate("/login");
  };

  if (!isOnline) {
    return <OfflineScreen onRetry={() => window.location.reload()} />;
  }

  if (status === "loading") {
    return <AppLoadingScreen />;
  }

  if (status === "suspended") {
    return (
      <Routes>
        <Route path="*" element={<ServiceUnavailable />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={
          <LoginScreen
            onLogin={handleLogin}
            onSignUp={() => navigate("/signup")}
          />
        }
      />
      <Route
        path="/signup"
        element={
          <SignUpScreen
            onSignUp={handleSignUp}
            onLogin={() => navigate("/login")}
          />
        }
      />

      {status === "app" ? (
        <Route
          path="/"
          element={
            <UserProvider>
              <DesktopShell onLogout={handleLogout} />
            </UserProvider>
          }
        >
          <Route
            index
            element={
              <HomeScreen
                onAskMwalimu={() => navigate("/learn")}
                onChat={(chatId) => navigate(`/learn/${chatId}`)}
                onLogout={handleLogout}
              />
            }
          />
          <Route path="learn" element={<LearnScreen />} />
          <Route path="learn/:chatId" element={<LearnScreen />} />
          <Route path="quiz" element={<QuizScreen />} />
          <Route path="study-profile" element={<UploadsScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      ) : (
        <Route path="*" element={<Navigate to="/login" replace />} />
      )}
    </Routes>
  );
}

function AppLoadingScreen() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-white">
      <div className="relative w-[52px] h-[52px] bg-gray-900 rounded-2xl flex items-center justify-center">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
          <path d="M6 12v5c3 3 9 3 12 0v-5" />
        </svg>
        <div className="absolute -inset-1.5 rounded-[20px] border-[3px] border-transparent border-t-gray-900 opacity-25 animate-spin" />
      </div>
      <p className="text-sm text-gray-400">Setting things up…</p>
    </div>
  );
}