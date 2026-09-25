import { useCallback, useEffect, useRef, useState } from "react";
import { useUser } from "../lib/userContext";
import { supabase } from "../lib/supabase";
import { DEFAULT_SUBJECT_ICON, SUBJECT_ICONS } from "../lib/subjectIcons";

interface Props {
  onAskMwalimu: () => void;
  onChat: (chatId: string) => void;
  onLogout: () => void;
}

interface RecentChat {
  id: string;
  subject: string;
  strand: string | null;
  sub_strand: string | null;
}

export default function HomeScreen({ onAskMwalimu, onChat, onLogout }: Props) {
  const { profile, loading } = useUser();
  const [recentChats, setRecentChats] = useState<RecentChat[]>([]);
  const [loadingRecentChats, setLoadingRecentChats] = useState(true);
  const recentChatsRequestRef = useRef(0);
  const firstName = profile?.full_name?.trim().split(/\s+/)[0] ?? "";
  const displayName = loading ? "" : firstName || "Student";

  const loadRecentChats = useCallback(async () => {
    const requestId = ++recentChatsRequestRef.current;
    const { data, error } = await supabase
      .from("chats")
      .select("id, subject, strand, sub_strand")
      .not("source_label", "is", null)
      .order("updated_at", { ascending: false })
      .limit(2);

    // A slower older request must not restore a chat removed by a newer one.
    if (requestId !== recentChatsRequestRef.current) return;
    setRecentChats(error ? [] : (data as RecentChat[] ?? []));
    setLoadingRecentChats(false);
  }, []);

  useEffect(() => {
    void loadRecentChats();

    const refreshOnFocus = () => void loadRecentChats();
    window.addEventListener("focus", refreshOnFocus);

    const channel = supabase
      .channel("home-recent-chats")
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "chats" },
        (payload) => {
          const deletedId = (payload.old as { id?: string }).id;
          if (deletedId) {
            setRecentChats((current) =>
              current.filter((chat) => chat.id !== deletedId),
            );
          }
          void loadRecentChats();
        },
      )
      .subscribe();

    return () => {
      window.removeEventListener("focus", refreshOnFocus);
      void supabase.removeChannel(channel);
    };
  }, [loadRecentChats]);

  const openRecentChat = async (chatId: string) => {
    const { data, error } = await supabase
      .from("chats")
      .select("id")
      .eq("id", chatId)
      .maybeSingle();

    if (error || !data) {
      setRecentChats((current) => current.filter((chat) => chat.id !== chatId));
      return;
    }
    onChat(chatId);
  };

  return (
    <div className="bg-gray-50 h-full overflow-y-auto custom-scroll px-5 lg:px-10 pt-10 lg:pt-8 pb-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <p className="text-sm text-gray-500">Habari,</p>
          <h1 className="text-xl font-bold text-gray-900">
            {displayName}
            {profile?.grade ? ` · ${profile.grade}` : ""}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
              <path d="M6 12v5c3 3 9 3 12 0v-5" />
            </svg>
          </div>
          <button
            onClick={onLogout}
            aria-label="Log out"
            className="lg:hidden w-10 h-10 bg-white border border-gray-200 rounded-xl flex items-center justify-center text-gray-500 hover:bg-red-50 hover:text-red-600 active:scale-95 transition-colors"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Ask Mwalimu CTA */}
      <button
        onClick={onAskMwalimu}
        className="w-full bg-gray-900 rounded-2xl p-4 flex items-center gap-3 mb-6 active:scale-[0.98] transition-transform"
      >
        <div className="w-10 h-10 bg-gray-700 rounded-xl flex items-center justify-center flex-shrink-0">
          {/* Smiley chat bubble matching the Learn nav icon */}
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            <circle cx="9" cy="10" r="0.6" fill="white" stroke="none" />
            <circle cx="15" cy="10" r="0.6" fill="white" stroke="none" />
            <path d="M9.5 13q2.5 1.8 5 0" strokeWidth="1.5" />
          </svg>
        </div>
        <div className="flex-1 text-left">
          <p className="text-white font-semibold text-base">Ask Mwalimu anything</p>
          <p className="text-gray-400 text-sm">Get help with any topic, any subject</p>
        </div>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="5" y1="12" x2="19" y2="12" />
          <polyline points="12 5 19 12 12 19" />
        </svg>
      </button>

      {/* Continue learning + new from teachers (stack on mobile, two-col on desktop) */}
      <div className="lg:grid lg:grid-cols-[1fr_340px] lg:gap-6 lg:items-start">
        {/* Continue learning */}
        <section className="mb-6 lg:mb-6">
          <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">
            Continue learning
          </h2>
          {loadingRecentChats ? (
            <div className="bg-white rounded-2xl overflow-hidden divide-y divide-gray-50">
              <SubjectRowSkeleton />
              <SubjectRowSkeleton />
            </div>
          ) : recentChats.length > 0 ? (
            <div className="bg-white rounded-2xl divide-y divide-gray-50 overflow-hidden shadow-sm">
              {recentChats.map((chat) => {
                const icon = SUBJECT_ICONS[chat.subject] ?? DEFAULT_SUBJECT_ICON;
                const subtitle = [chat.strand, chat.sub_strand]
                  .filter((value): value is string => Boolean(value?.trim()))
                  .join(" · ");

                return (
                  <SubjectRow
                    key={chat.id}
                    icon={icon.emoji}
                    iconBg={icon.bg}
                    title={chat.subject}
                    subtitle={subtitle}
                    onClick={() => void openRecentChat(chat.id)}
                  />
                );
              })}
            </div>
          ) : (
            <ContinueLearningEmptyState />
          )}
        </section>

        {/* Study Plan promo */}
        <div>
          <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Study Plan
          </h2>
          <div className="relative overflow-hidden bg-gray-900 rounded-2xl px-5 py-6 text-center">
            <div className="absolute -top-5 -right-5 w-20 h-20 bg-white/5 rounded-full" />

            <div className="relative">
              <div className="w-11 h-11 bg-white/10 rounded-xl flex items-center justify-center mx-auto mb-3.5">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
              </div>

              <span className="inline-block bg-white/10 text-white text-[10.5px] font-bold px-3 py-1 rounded-full tracking-wide mb-2.5">
                COMING SOON
              </span>

              <p className="text-white font-bold text-sm mb-1.5">
                Your plan is on the way
              </p>
              <p className="text-gray-400 text-xs leading-relaxed">
                Personalized weekly goals and progress tracking, coming soon.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SubjectRowSkeleton() {
  return (
    <div className="flex items-center gap-3 p-4">
      <div className="w-11 h-11 rounded-xl flex-shrink-0 skeleton-shimmer" />
      <div className="flex-1">
        <div className="h-2.5 rounded-md w-[55%] mb-2 skeleton-shimmer" />
        <div className="h-2 rounded-md w-[35%] skeleton-shimmer" />
      </div>
    </div>
  );
}

function ContinueLearningEmptyState() {
  return (
    <div className="bg-white rounded-2xl border border-dashed border-gray-200 px-6 py-10 text-center">
      <div className="w-12 h-12 bg-gray-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          <circle cx="9" cy="10" r="0.6" fill="#9ca3af" stroke="none" />
          <circle cx="15" cy="10" r="0.6" fill="#9ca3af" stroke="none" />
          <path d="M9.5 13q2.5 1.8 5 0" strokeWidth="1.5" />
        </svg>
      </div>
      <p className="font-bold text-gray-900 text-sm mb-1">No lessons yet</p>
      <p className="text-gray-400 text-xs max-w-[280px] mx-auto leading-relaxed">
        Ask Mwalimu a question and your recent topics will show up here.
      </p>
    </div>
  );
}

function SubjectRow({
  icon,
  iconBg,
  title,
  subtitle,
  onClick,
}: {
  icon: string;
  iconBg: string;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 p-4 hover:bg-gray-50 transition-colors active:bg-gray-100"
    >
      <div className={`w-10 h-10 ${iconBg} rounded-xl flex items-center justify-center flex-shrink-0`}>
        <span className="text-lg">{icon}</span>
      </div>
      <div className="text-left">
        <p className="font-semibold text-gray-900 text-sm">{title}</p>
        <p className="text-gray-500 text-xs mt-0.5">{subtitle}</p>
      </div>
      <svg className="ml-auto text-gray-300" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}