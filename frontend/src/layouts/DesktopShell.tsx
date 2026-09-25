// Desktop shell — the persistent left sidebar shown on lg+ screens, plus the
// main content area that renders whatever page is passed in as children. It is
// always rendered: on lg+ the sidebar is visible, on smaller screens it's
// hidden and the mobile bottom nav (also rendered here) takes over.

import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { HomeIcon, LearnIcon, QuizIcon, UploadsIcon, LogOutIcon, GraduationCapIcon } from "../components/icons/NavIcons";
import BottomNav from "../components/BottomNav";
import { useUser } from "../lib/userContext";
import { AnimatePresence, motion } from "framer-motion";

type Screen = "home" | "learn" | "quiz" | "study-profile";

interface Props {
  onLogout: () => void;
}

const NAV_ITEMS: { id: Screen; path: string; label: string }[] = [
  { id: "home", path: "/", label: "Home" },
  { id: "learn", path: "/learn", label: "Learn" },
  { id: "quiz", path: "/quiz", label: "Quiz" },
  { id: "study-profile", path: "/study-profile", label: "Study Profile" },
];

export default function DesktopShell({ onLogout }: Props) {
  const { profile } = useUser();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(location.pathname.startsWith("/learn"));
  }, [location.pathname]);

  const fullName = profile?.full_name?.trim() || "Student";
  const grade = profile?.grade ?? "";
  const initials =
    fullName
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "S";

  return (
    <div className="flex h-screen bg-[#f4f5f7] overflow-hidden">
      {/* Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col flex-shrink-0 bg-white border-r border-gray-200 h-full transition-all duration-200 ${
          collapsed ? "w-[72px]" : "w-[220px]"
        }`}
      >
        <div className={`flex px-3 pt-3 ${collapsed ? "justify-center" : "justify-end"}`}>
          <button
            onClick={() => setCollapsed((isCollapsed) => !isCollapsed)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
          >
            <SidebarCollapseIcon collapsed={collapsed} />
          </button>
        </div>

        {/* Brand */}
        <div className={`${collapsed ? "px-0" : "px-5"} pt-3 pb-5`}>
          <div className={`flex items-center gap-2.5 ${collapsed ? "justify-center" : ""}`}>
            <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0">
              <GraduationCapIcon />
            </div>
            {!collapsed && (
              <div>
                <p className="font-bold text-gray-900 text-[13px] leading-tight">Mwalimu</p>
                <p className="text-[11px] text-gray-400 leading-tight">Mkononi</p>
              </div>
            )}
          </div>
        </div>

        <div className="mx-4 h-px bg-gray-100" />

        {/* Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const active = item.path === "/"
              ? location.pathname === "/"
              : location.pathname.startsWith(item.path);
            return (
              <button
                key={item.id}
                onClick={() => navigate(item.path)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  collapsed ? "justify-center px-0" : ""
                } ${
                  active ? "bg-gray-100 text-gray-900" : "text-gray-500 hover:bg-gray-50 hover:text-gray-800"
                }`}
              >
                <span className={active ? "text-gray-900" : "text-gray-400"}>
                  {item.id === "home" && <HomeIcon active={active} />}
                  {item.id === "learn" && <LearnIcon active={active} />}
                  {item.id === "quiz" && <QuizIcon active={active} />}
                  {item.id === "study-profile" && <UploadsIcon active={active} />}
                </span>
                {!collapsed && item.label}
              </button>
            );
          })}
        </nav>

        {/* User profile + logout */}
        <div className="px-3 py-4 border-t border-gray-100 space-y-1">
          <div className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-gray-50 transition-colors cursor-pointer group ${collapsed ? "justify-center px-0" : ""}`}>
            <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
              {initials}
            </div>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-gray-900 truncate">{fullName}</p>
                <p className="text-xs text-gray-400 truncate">{grade || "Student"}</p>
              </div>
            )}
          </div>
          <button
            onClick={onLogout}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-gray-500 hover:bg-red-50 hover:text-red-600 transition-colors ${collapsed ? "justify-center px-0" : ""}`}
          >
            <LogOutIcon />
            {!collapsed && "Log out"}
          </button>
        </div>
      </aside>

      {/* Main content area: pages on top, mobile bottom nav underneath */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        <main className="flex-1 overflow-hidden flex flex-col min-h-0">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="flex-1 flex flex-col min-h-0"
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
        <BottomNav />
      </div>
    </div>
  );
}

function SidebarCollapseIcon({ collapsed }: { collapsed: boolean }) {
  return collapsed ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="10" y1="4" x2="10" y2="20" />
      <path d="M14 9l3 3-3 3" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="10" y1="4" x2="10" y2="20" />
      <path d="M17 9l-3 3 3 3" />
    </svg>
  );
}