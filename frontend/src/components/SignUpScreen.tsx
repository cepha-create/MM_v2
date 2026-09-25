import { useState } from "react";
import StyledDropdown from "./StyledDropdown";

interface Props {
  onSignUp: (data: SignUpData) => Promise<void>;
  onLogin: () => void;
}

interface SignUpData {
  name: string;
  email: string;
  password: string;
  grade: string;
  schoolCode: string;
  admissionNumber: string;
}

const GRADES = [
  "Grade 6", "Grade 7", "Grade 8", "Grade 9"
];

type FieldErrors = Partial<Record<
  "name" | "email" | "password" | "confirm" | "schoolCode" | "admissionNumber" | "form",
  string
>>;

export default function SignUpScreen({ onSignUp, onLogin }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [grade, setGrade] = useState("Grade 9");
  const [schoolCode, setSchoolCode] = useState("");
  const [admissionNumber, setAdmissionNumber] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const validate = (): boolean => {
    const next: FieldErrors = {};
    if (!name.trim()) next.name = "Please enter your full name.";

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email.trim()) next.email = "Please enter your email.";
    else if (!emailPattern.test(email)) next.email = "That doesn't look like a valid email address.";

    if (!password) next.password = "Please create a password.";
    else if (password.length < 8) next.password = "Password must be at least 8 characters.";

    if (!confirm) next.confirm = "Please confirm your password.";
    else if (password !== confirm) next.confirm = "Passwords must match.";

    if (!schoolCode.trim()) next.schoolCode = "Please enter your school code.";
    if (!admissionNumber.trim()) next.admissionNumber = "Please enter your admission number.";

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    if (!validate()) return;
    setSubmitting(true);
    setErrors((e) => ({ ...e, form: undefined }));
    try {
      await onSignUp({ name, email, password, grade, schoolCode, admissionNumber });
    } catch (err: any) {
      // Map backend error codes/messages to user-facing copy.
      // Adjust these checks to match whatever your API actually returns.
      const code = err?.code || err?.response?.data?.code;
      const status = err?.status ?? err?.response?.status;

      if (!navigator.onLine || err?.message === "Network Error" || !status) {
        setErrors((e) => ({ ...e, form: "Can't reach the server right now. Check your connection and try again." }));
      } else if (code === "invalid_school_code" || status === 404 && err?.response?.data?.field === "schoolCode") {
        setErrors((e) => ({ ...e, schoolCode: "We couldn't find that school code. Check with your school admin." }));
      } else if (code === "school_suspended") {
        setErrors((e) => ({ ...e, form: "This school's access is currently unavailable. Please contact your school admin." }));
      } else if (code === "invalid_admission_number") {
        setErrors((e) => ({ ...e, admissionNumber: "That admission number isn't recognized for this school." }));
      } else if (code === "admission_number_used") {
        setErrors((e) => ({ ...e, admissionNumber: "This admission number has already been used to create an account." }));
      } else if (code === "email_taken" || status === 409) {
        setErrors((e) => ({ ...e, email: "An account with this email already exists." }));
      } else {
        setErrors((e) => ({ ...e, form: "Something went wrong. Please try again." }));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-gray-50">
      {/* Left branding panel (desktop/tablet) */}
      <div className="hidden lg:flex lg:w-1/2 xl:w-[46%] bg-gray-900 flex-col items-center justify-center p-16 text-white">
        <div className="w-16 h-16 bg-blue-500 rounded-2xl flex items-center justify-center mb-6">
          <GraduationCapIcon white />
        </div>
        <h2 className="text-3xl font-bold mb-3 text-center">Join Mwalimu Mkononi</h2>
        <p className="text-gray-400 text-center max-w-xs text-sm leading-relaxed">
          Create your account and start learning smarter. Your CBC tutor is ready.
        </p>
        <div className="mt-12 space-y-4 w-full max-w-xs">
          {[
            "Covers Grade 6 to Grade 9",
            "Aligned to the KICD curriculum",
            "Personal tutor for every subject",
            "Works across your phone and computer",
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
      <div className="flex-1 flex items-center justify-center px-4 py-8 overflow-y-auto custom-scroll">
        <div className="w-full max-w-[420px] rounded-[28px] border border-gray-100 bg-white px-7 py-8 shadow-xl">
          <div className="flex flex-col items-center mb-6">
            <div className="w-14 h-14 bg-blue-100 rounded-2xl flex items-center justify-center mb-3">
              <GraduationCapIcon />
            </div>
            <h1 className="text-xl font-semibold leading-tight text-gray-900">Mwalimu Mkononi</h1>
            <p className="text-sm text-gray-500 mt-1">Create your account</p>
          </div>

        {errors.form && (
          <div className="mb-4 flex items-start gap-2 bg-red-50 border border-red-100 rounded-xl px-3 py-2.5">
            <ErrorIcon />
            <p className="text-sm text-red-700 leading-snug">{errors.form}</p>
          </div>
        )}

        <div className="space-y-4">
          <FormField label="Full name" error={errors.name}>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              className={fieldCls(!!errors.name)}
            />
          </FormField>

          <FormField label="Email" error={errors.email}>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className={fieldCls(!!errors.email)}
            />
          </FormField>

          <FormField label="Password" error={errors.password}>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a password"
                className={fieldCls(!!errors.password) + " pr-11"}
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
          </FormField>

          <FormField label="Confirm password" error={errors.confirm}>
            <div className="relative">
              <input
                type={showConfirm ? "text" : "password"}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Re-enter your password"
                className={fieldCls(!!errors.confirm) + " pr-11"}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                aria-label={showConfirm ? "Hide password" : "Show password"}
              >
                {showConfirm ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
          </FormField>

          <StyledDropdown
            label="Grade"
            options={GRADES}
            value={grade}
            onChange={setGrade}
          />

          <FormField label="School code" error={errors.schoolCode}>
            <input
              type="text"
              value={schoolCode}
              onChange={(e) => setSchoolCode(e.target.value)}
              placeholder="Enter code from your school"
              className={fieldCls(!!errors.schoolCode)}
            />
          </FormField>

          <FormField label="Admission number" error={errors.admissionNumber} hint="Provided by your school">
            <input
              type="text"
              value={admissionNumber}
              onChange={(e) => setAdmissionNumber(e.target.value)}
              placeholder="e.g. 2024/0457"
              className={fieldCls(!!errors.admissionNumber)}
            />
          </FormField>
        </div>

        <button
          onClick={handleSubmit}
          disabled={submitting}
          className="mt-6 w-full bg-gray-900 text-white font-semibold text-base py-3.5 rounded-2xl hover:bg-black active:scale-[0.98] transition-transform disabled:opacity-60"
        >
          {submitting ? "Creating account..." : "Create account"}
        </button>

        <p className="text-center text-sm text-gray-500 mt-5">
          Already have an account?{" "}
          <button onClick={onLogin} className="text-blue-600 font-semibold hover:text-blue-800">
            Log in
          </button>
        </p>
        </div>
      </div>
    </div>
  );
}

const fieldCls = (hasError: boolean) =>
  `w-full border rounded-xl px-4 py-3 text-sm text-gray-900 placeholder-gray-400 outline-none focus:ring-2 transition-all bg-white ${
    hasError
      ? "border-red-300 focus:border-red-400 focus:ring-red-100"
      : "border-gray-200 focus:border-blue-400 focus:ring-blue-100"
  }`;

function FormField({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm text-gray-600 mb-1.5">{label}</label>
      {children}
      {error ? (
        <p className="text-xs text-red-600 mt-1.5">{error}</p>
      ) : hint ? (
        <p className="text-xs text-gray-400 mt-1.5">{hint}</p>
      ) : null}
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