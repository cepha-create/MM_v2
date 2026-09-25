export default function StudyPlanScreen() {
  return (
    <div className="bg-gray-50 h-full overflow-y-auto custom-scroll px-5 lg:px-10 pt-10 lg:pt-8 pb-8">
      <div className="mb-7">
        <h1 className="text-xl font-bold text-gray-900">Study Plan</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Your personalized path through the CBC curriculum
        </p>
      </div>

      <div className="relative overflow-hidden bg-gray-900 rounded-3xl px-8 py-10 text-center">
        <div className="absolute -top-8 -right-8 w-32 h-32 bg-white/5 rounded-full" />
        <div className="absolute -bottom-10 -left-5 w-24 h-24 bg-white/[0.04] rounded-full" />

        <div className="relative">
          <div className="w-14 h-14 bg-white/10 rounded-2xl flex items-center justify-center mx-auto mb-5">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <line x1="16" y1="2" x2="16" y2="6" />
              <line x1="8" y1="2" x2="8" y2="6" />
              <line x1="3" y1="10" x2="21" y2="10" />
              <path d="M8 14h2M8 17h6M14 14h2" />
            </svg>
          </div>

          <span className="inline-block bg-white/10 text-white text-[11px] font-bold px-3.5 py-1 rounded-full tracking-wide mb-3">
            COMING SOON
          </span>

          <h2 className="text-white font-bold text-lg mb-2">
            Your study plan is on the way
          </h2>
          <p className="text-gray-400 text-sm max-w-md mx-auto leading-relaxed">
            We&apos;re building a smarter way to track your progress and plan what
            to study next based on your strengths and gaps.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 mt-5">
        <PreviewCard icon="📅" iconBg="bg-blue-100" title="Weekly goals" sub="Auto-planned by topic" />
        <PreviewCard icon="📈" iconBg="bg-green-100" title="Progress tracking" sub="See what needs work" />
        <PreviewCard icon="🎯" iconBg="bg-amber-100" title="Smart reminders" sub="Nudges before exams" />
      </div>
    </div>
  );
}

function PreviewCard({
  icon,
  iconBg,
  title,
  sub,
}: {
  icon: string;
  iconBg: string;
  title: string;
  sub: string;
}) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4">
      <div className={`w-9 h-9 ${iconBg} rounded-xl flex items-center justify-center text-base mb-2.5`}>
        {icon}
      </div>
      <p className="font-bold text-gray-900 text-sm">{title}</p>
      <p className="text-xs text-gray-400 mt-0.5">{sub}</p>
    </div>
  );
}
