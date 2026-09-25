import { useLocation, useNavigate } from "react-router-dom";
import { HomeIcon, LearnIcon, QuizIcon, UploadsIcon } from "./icons/NavIcons";

type Screen = "home" | "learn" | "quiz" | "study-profile";

const ITEMS: { id: Screen; path: string; label: string }[] = [
  { id: "home", path: "/", label: "Home" },
  { id: "learn", path: "/learn", label: "Learn" },
  { id: "quiz", path: "/quiz", label: "Quiz" },
  { id: "study-profile", path: "/study-profile", label: "Study Profile" },
];

export default function BottomNav() {
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <nav className="bg-white border-t border-gray-200 flex items-center flex-shrink-0 lg:hidden">
      {ITEMS.map((item) => {
        const active = item.path === "/"
          ? location.pathname === "/"
          : location.pathname.startsWith(item.path);
        return (
          <button
            key={item.id}
            onClick={() => navigate(item.path)}
            className="flex-1 flex flex-col items-center gap-1 py-3 transition-colors"
          >
            <span className={active ? "text-gray-900" : "text-gray-400"}>
              {item.id === "home" && <HomeIcon active={active} />}
              {item.id === "learn" && <LearnIcon active={active} />}
              {item.id === "quiz" && <QuizIcon active={active} />}
              {item.id === "study-profile" && <UploadsIcon active={active} />}
            </span>
            <span className={`text-[11px] font-medium ${active ? "text-gray-900" : "text-gray-400"}`}>
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}