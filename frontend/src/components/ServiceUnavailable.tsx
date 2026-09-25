// "Service unavailable" screen.
//
// Shown when the school's subscription is suspended. The global API wrapper
// (`src/lib/api.ts`) signs the user out and routes here automatically the
// moment any request returns `school_suspended`.

export default function ServiceUnavailable() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-6">
      <div className="w-full max-w-[420px] rounded-[28px] border border-gray-100 bg-white px-7 py-10 text-center shadow-xl">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100">
          <svg
            width="30"
            height="30"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#b45309"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        </div>

        <h1 className="text-xl font-semibold text-gray-900">
          Service unavailable
        </h1>
        <p className="mt-2 text-sm text-gray-500 leading-relaxed">
          Your school's access is currently suspended. Please contact your
          school administrator to restore access. You'll be able to log back in
          once it's active again.
        </p>
      </div>
    </div>
  );
}