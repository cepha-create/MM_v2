import { useEffect, useRef, useState } from "react";

interface DropdownProps {
  label: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
  loading?: boolean;
}

export default function StyledDropdown({
  label,
  options,
  value,
  onChange,
  loading = false,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div>
      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
        {label}
      </label>
      <div className="relative" ref={ref}>
        <button
          type="button"
          disabled={loading}
          onClick={() => !loading && setOpen((isOpen) => !isOpen)}
          className="w-full flex items-center justify-between bg-gray-100 rounded-2xl px-4 py-3.5 text-sm font-semibold text-gray-900 hover:bg-gray-200 transition-colors disabled:cursor-default disabled:hover:bg-gray-100"
        >
          {loading ? (
            <>
              <span className="h-3.5 w-1/2 rounded-md bg-gray-300 skeleton-shimmer" />
              <span className="w-4 h-4 rounded-full border-2 border-gray-300 border-t-gray-400 animate-spin flex-shrink-0" />
            </>
          ) : (
            <>
              <span>{value}</span>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                className={`text-gray-400 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </>
          )}
        </button>

        {!loading && (
          <div
            className={`absolute top-[calc(100%+6px)] left-0 right-0 bg-white rounded-2xl shadow-lg p-1.5 z-50 max-h-72 overflow-y-auto custom-scroll overscroll-contain transition-all duration-150 origin-top ${
              open
                ? "opacity-100 scale-100 pointer-events-auto"
                : "opacity-0 scale-95 pointer-events-none"
            }`}
          >
            {options.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => {
                  onChange(option);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-left hover:bg-gray-100 transition-colors ${
                  option === value
                    ? "font-semibold text-blue-600"
                    : "font-medium text-gray-900"
                }`}
              >
                {option}
                {option === value && (
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}