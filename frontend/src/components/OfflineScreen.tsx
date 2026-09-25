// Full-screen "You're offline" notice shown when the device loses connectivity.
// Rendered globally (replaces the app) so it never leaves the user on a broken
// screen. The "Try again" button simply reloads.

export default function OfflineScreen({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F5F5F5] px-4">
      <div className="w-[280px] bg-white border-[0.5px] border-[#E5E5E5] rounded-3xl px-7 py-10 flex flex-col items-center text-center md:w-[520px] md:flex-row md:items-center md:text-left md:gap-10 md:px-10 md:py-12 md:rounded-2xl">
        <div className="relative w-16 h-16 rounded-2xl bg-blue-100 flex items-center justify-center mb-6 flex-shrink-0 md:w-20 md:h-20 md:rounded-[20px] md:mb-0">
          <svg width="30" height="30" viewBox="0 0 64 64" fill="none" className="md:w-[38px] md:h-[38px]">
            <path d="M32 22 L46 28 L32 34 L18 28 Z" stroke="#1E3A8A" strokeWidth="2.3" strokeLinejoin="round" />
            <path d="M24 31 V38 C24 40.5 27.5 42.5 32 42.5 C36.5 42.5 40 40.5 40 38 V31" stroke="#1E3A8A" strokeWidth="2.3" strokeLinecap="round" />
            <line x1="46" y1="28" x2="46" y2="36" stroke="#1E3A8A" strokeWidth="2.3" strokeLinecap="round" />
          </svg>
          <div className="absolute -bottom-1.5 -right-1.5 w-[22px] h-[22px] rounded-full bg-red-600 border-[3px] border-white flex items-center justify-center md:w-[26px] md:h-[26px]">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" className="md:w-[13px] md:h-[13px]">
              <path d="M1 1l22 22M16.72 11.06A10.94 10.94 0 0 1 19 12.55M5 12.55a10.94 10.94 0 0 1 5.17-2.39M10.71 5.05A16 16 0 0 1 22.58 9M1.42 9a15.91 15.91 0 0 1 4.7-2.88M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01" />
            </svg>
          </div>
        </div>

        <div>
          <h1 className="text-[17px] font-medium text-[#111111] mb-2 md:text-xl">You&rsquo;re offline</h1>
          <p className="text-[13px] text-[#6B6B6B] leading-relaxed mb-6 md:text-sm md:max-w-[340px]">
            Check your connection to keep learning with Mwalimu.
          </p>
          <button
            onClick={onRetry}
            className="w-full px-7 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors md:w-auto"
          >
            Try again
          </button>
        </div>
      </div>
    </div>
  );
}