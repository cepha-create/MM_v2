import { useEffect, useState } from "react"

import {
  type QuizOptions,
  type QuizQuestion,
  completeQuiz,
  getQuizOptions,
  generateQuiz,
} from "../../lib/api"

import { ApiError } from "../../lib/apiErrors"
import StyledDropdown from "../StyledDropdown"

type FlowStep = "modal" | "loading" | "quiz" | "scoring"

const FALLBACK_SUBJECTS = [
  "Integrated Science",

  "Kiswahili",

  "Mathematics",

  "English",

  "History",
]

const FALLBACK_GRADES = ["Grade 7"]

export default function GenerateQuizFlow({
  onClose,
  onCompleted,
}: {
  onClose: () => void
  onCompleted?: () => void
}) {
  const [step, setStep] = useState<FlowStep>("modal")

  useEffect(() => {
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = originalOverflow
    }
  }, [])

  const [grade, setGrade] = useState("Grade 7")

  const [subject, setSubject] = useState("")

  const [strand, setStrand] = useState("")

  const [options, setOptions] = useState<QuizOptions | null>(null)

  const [questions, setQuestions] = useState<QuizQuestion[]>([])

  const [variantId, setVariantId] = useState<string | null>(null)

  const [finalScore, setFinalScore] = useState(0)

  const [timeSecs, setTimeSecs] = useState(0)

  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const opts = await getQuizOptions()

        if (cancelled) return

        setOptions(opts)

        const defaultGrade = opts.grades?.[0] ?? FALLBACK_GRADES[0]

        const subjectsForGrade = opts.byGrade?.[defaultGrade]?.length
          ? opts.byGrade[defaultGrade]
          : opts.subjects?.length
            ? opts.subjects
            : FALLBACK_SUBJECTS

        setGrade(defaultGrade)

        setSubject(subjectsForGrade[0] ?? "")

        setStrand(opts.strands?.[defaultGrade]?.[subjectsForGrade[0]]?.[0] ?? "")
      } catch {
        if (cancelled) return

        setOptions({
          subjects: FALLBACK_SUBJECTS,
          grades: FALLBACK_GRADES,
          byGrade: { [FALLBACK_GRADES[0]]: FALLBACK_SUBJECTS },
          strands: {},
        })

        setSubject(FALLBACK_SUBJECTS[0])

        setGrade("Grade 7")
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  const generate = async () => {
    setError(null)

    setStep("loading")

    try {
      const quiz = await generateQuiz(grade, subject, strand, 10)

      if (quiz.questions.length === 0) throw new Error("empty")

      setQuestions(quiz.questions)
      setVariantId(quiz.variant_id)

      setStep("quiz")
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : "Couldn't generate the quiz. Please try again.",
      )

      setStep("modal")
    }
  }

  const finishQuiz = async (answers: (number | null)[], secs: number) => {
    if (!variantId) return
    try {
      const result = await completeQuiz(variantId, answers)
      setFinalScore(result.score)
      onCompleted?.()
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : "Your score could not be saved. Please try again.",
      )
      setFinalScore(
        answers.reduce<number>(
          (total, answer, index) =>
            answer !== null && answer === questions[index]?.answer
              ? total + 1
              : total,
          0,
        ),
      )
    }
    setTimeSecs(secs)
    setStep("scoring")
  }

  const retry = async () => {
    setError(null)

    setStep("loading")

    try {
      const quiz = await generateQuiz(grade, subject, strand, 10)

      setQuestions(quiz.questions)
      setVariantId(quiz.variant_id)

      setStep("quiz")
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : "Couldn't generate the quiz. Please try again.",
      )

      setStep("modal")
    }
  }

  if (step === "modal") {
    return (
      <Modal
        grade={grade}
        subject={subject}
        strand={strand}
        options={options}
        setGrade={setGrade}
        setSubject={setSubject}
        setStrand={setStrand}
        error={error}
        onGenerate={() => void generate()}
        onClose={onClose}
      />
    )
  }

  if (step === "loading") {
    return <Generating grade={grade} subject={subject} strand={strand} />
  }

  if (step === "quiz") {
    return (
      <Player
        questions={questions}
        subject={subject}
        strand={strand}
        onFinish={finishQuiz}
        onExit={onClose}
      />
    )
  }

  return (
    <Scoring
      score={finalScore}
      total={questions.length}
      subject={subject}
      strand={strand}
      timeSecs={timeSecs}
      error={error}
      onRetry={() => void retry()}
      onExit={onClose}
    />
  )
}

function Modal({
  grade,
  subject,
  strand,
  options,

  setGrade,
  setSubject,
  setStrand,
  error,
  onGenerate,
  onClose,
}: {
  grade: string
  subject: string
  strand: string

  options: QuizOptions | null

  setGrade: (v: string) => void

  setSubject: (v: string) => void

  setStrand: (v: string) => void

  error: string | null

  onGenerate: () => void

  onClose: () => void
}) {
  const grades = options?.grades?.length ? options.grades : FALLBACK_GRADES

  const subjects = options?.byGrade?.[grade]?.length
    ? options.byGrade[grade]
    : options?.subjects?.length
      ? options.subjects
      : FALLBACK_SUBJECTS

  const strandsForSubject = options?.strands?.[grade]?.[subject] ?? []

  useEffect(() => {
    setSubject(subjects[0] ?? "")

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grade, setSubject])

  useEffect(() => {
    setStrand(strandsForSubject[0] ?? "")

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject])

  const ready = Boolean(subject && strand)

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end lg:items-center justify-center">
      <div className="bg-white w-full lg:max-w-md rounded-t-3xl lg:rounded-3xl px-6 pt-6 pb-8 lg:pb-6 shadow-2xl quiz-fade-up">
        <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mb-5 lg:hidden" />

        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Generate a Quiz</h2>
            <p className="text-xs text-gray-400 mt-0.5">
              We'll craft questions from your curriculum
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 bg-gray-100 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-200 transition-colors"
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="space-y-4">
          <StyledDropdown
            label="Grade"
            options={grades}
            value={grade}
            onChange={setGrade}
            loading={!options}
          />

          <StyledDropdown
            label="Subject"
            options={subjects}
            value={subject}
            onChange={setSubject}
            loading={!options}
          />

          <StyledDropdown
            label="Strand / Topic"
            options={strandsForSubject.length > 0 ? strandsForSubject : ["No topics"]}
            value={strand || "No topics"}
            onChange={(value) => setStrand(value === "No topics" ? "" : value)}
            loading={!options}
          />
        </div>

        {error && (
          <p className="mt-3 text-xs text-red-500 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <button
          onClick={onGenerate}
          disabled={!ready}
          className="mt-6 w-full bg-gray-900 text-white font-semibold py-3.5 rounded-2xl hover:bg-black transition-colors flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Generate quiz
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <line x1="5" y1="12" x2="19" y2="12" />
            <polyline points="12 5 19 12 12 19" />
          </svg>
        </button>
      </div>
    </div>
  )
}

function Generating({
  grade,
  subject,
  strand,
}: {
  grade: string
  subject: string
  strand: string
}) {
  const [dot, setDot] = useState(0)

  useEffect(() => {
    const t = setInterval(() => setDot((d) => (d + 1) % 3), 500)

    return () => clearInterval(t)
  }, [])

  const msgs = ["Generating your quiz…", "Crafting questions…", "Almost ready…"]

  return (
    <div className="absolute inset-0 z-50 bg-white flex flex-col items-center justify-center px-8">
      <div className="relative mb-8">
        <svg
          className="quiz-spinner"
          width="100"
          height="100"
          viewBox="0 0 100 100"
        >
          <circle
            cx="50"
            cy="50"
            r="40"
            fill="none"
            stroke="#e0e7ff"
            strokeWidth="6"
          />
          <circle
            cx="50"
            cy="50"
            r="40"
            fill="none"
            stroke="#2563eb"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray="68 184"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#2563eb"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.75V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.25A7 7 0 0 0 12 2z" />
            </svg>
          </div>
        </div>
      </div>

      <h2 className="text-xl font-bold text-gray-900 mb-2 text-center">
        {msgs[dot]}
      </h2>
      <p className="text-sm text-gray-400 text-center">
        {grade} · {subject}
      </p>
      <p className="text-sm font-semibold text-blue-600 mt-1">{strand}</p>

      <div className="flex items-end gap-1.5 mt-8 h-5">
        {[0, 0.15, 0.3, 0.45, 0.6].map((delay, i) => (
          <div
            key={i}
            className="w-1.5 bg-blue-400 rounded-full quiz-stagger-dot"
            style={{ height: "100%", animationDelay: `${delay}s` }}
          />
        ))}
      </div>

      <div className="absolute bottom-0 left-0 right-0 h-1 bg-gray-100">
        <div className="h-full bg-blue-500 rounded-r-full quiz-progress-bar" />
      </div>
    </div>
  )
}

function Player({
  questions,
  subject,
  strand,
  onFinish,
  onExit,
}: {
  questions: QuizQuestion[]

  subject: string
  strand: string

  onFinish: (answers: (number | null)[], secs: number) => void

  onExit: () => void
}) {
  const [index, setIndex] = useState(0)

  const [selected, setSelected] = useState<number | null>(null)

  const [score, setScore] = useState(0)

  const [answers, setAnswers] = useState<(number | null)[]>(() =>
    Array.from({ length: questions.length }, () => null),
  )

  const [startTime] = useState(Date.now())

  const q = questions[index]

  const pct = Math.round((index / questions.length) * 100)

  const handleSelect = (i: number) => {
    if (selected !== null) return

    setSelected(i)
    setAnswers((current) =>
      current.map((answer, questionIndex) =>
        questionIndex === index ? i : answer,
      ),
    )

    if (i === q.answer) setScore((s) => s + 1)
  }

  const handleNext = () => {
    if (index + 1 >= questions.length) {
      const secs = Math.round((Date.now() - startTime) / 1000)

      onFinish(
        answers.map((answer, questionIndex) =>
          questionIndex === index ? selected : answer,
        ),
        secs,
      )
    } else {
      setIndex((i) => i + 1)

      setSelected(null)
    }
  }

  const optionClass = (i: number) => {
    const base =
      "w-full text-left px-5 py-4 rounded-2xl border-2 text-sm font-medium transition-all "

    if (selected === null)
      return (
        base +
        "border-gray-200 text-gray-800 hover:border-gray-300 hover:bg-gray-50 cursor-pointer"
      )

    if (i === q.answer)
      return base + "border-emerald-500 bg-emerald-50 text-emerald-800"

    if (i === selected) return base + "border-red-400 bg-red-50 text-red-800"

    return base + "border-gray-100 text-gray-400"
  }

  return (
    <div className="absolute inset-0 z-50 bg-[#f4f5f7] flex flex-col">
      <div className="bg-white border-b border-gray-100 px-5 py-4 flex items-center gap-4 flex-shrink-0">
        <button
          onClick={onExit}
          className="w-8 h-8 bg-gray-100 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-200 transition-colors"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div className="flex-1">
          <p className="text-xs text-gray-400 font-medium">
            {subject} · {strand}
          </p>
          <div className="flex items-center gap-2 mt-1">
            <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 rounded-full transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="text-xs text-gray-400 font-medium tabular-nums">
              {index + 1}/{questions.length}
            </span>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-6">
        <div className="max-w-xl mx-auto">
          <p className="text-lg font-bold text-gray-900 leading-snug mb-6">
            {q.q}
          </p>
          <div className="space-y-3">
            {q.options.map((opt, i) => (
              <button
                key={i}
                onClick={() => handleSelect(i)}
                className={optionClass(i)}
              >
                <span className="font-bold mr-2 opacity-50">
                  {String.fromCharCode(65 + i)}.
                </span>
                {opt}
              </button>
            ))}
          </div>
          {selected !== null && (
            <div
              className={`mt-5 rounded-2xl px-5 py-4 quiz-fade-up ${
                selected === q.answer
                  ? "bg-emerald-50 border border-emerald-100"
                  : "bg-red-50 border border-red-100"
              }`}
            >
              <p
                className={`text-xs font-semibold mb-1 ${
                  selected === q.answer ? "text-emerald-700" : "text-red-600"
                }`}
              >
                {selected === q.answer ? "✓ Correct!" : "✗ Not quite"}
              </p>
              <p className="text-sm text-gray-700">{q.explanation}</p>
            </div>
          )}
        </div>
      </div>

      {selected !== null && (
        <div className="px-5 pb-8 pt-2 bg-white border-t border-gray-100 flex-shrink-0">
          <div className="max-w-xl mx-auto">
            <button
              onClick={handleNext}
              className="w-full bg-gray-900 text-white font-semibold py-3.5 rounded-2xl hover:bg-black transition-colors"
            >
              {index + 1 >= questions.length
                ? "See results"
                : "Next question →"}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Scoring({
  score,
  total,
  subject,
  strand,
  timeSecs,
  error,
  onRetry,
  onExit,
}: {
  score: number
  total: number

  subject: string
  strand: string

  timeSecs: number

  error: string | null

  onRetry: () => void

  onExit: () => void
}) {
  const pct = total > 0 ? Math.round((score / total) * 100) : 0

  const perf =
    pct >= 90
      ? { label: "Outstanding!", emoji: "🏆", color: "text-emerald-600" }
      : pct >= 70
        ? { label: "Great work!", emoji: "⭐", color: "text-blue-600" }
        : pct >= 50
          ? { label: "Good effort!", emoji: "💪", color: "text-amber-600" }
          : { label: "Keep practising!", emoji: "📚", color: "text-gray-600" }

  const mins = Math.floor(timeSecs / 60)

  const secs = timeSecs % 60

  const timeStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`

  return (
    <div className="absolute inset-0 z-50 bg-white flex flex-col">
      <div className="flex justify-end px-5 pt-6 flex-shrink-0">
        <button
          onClick={onExit}
          className="w-8 h-8 bg-gray-100 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-200 transition-colors"
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center px-8 pb-8">
        <div className="quiz-pop mb-2">
          <ScoreCircle score={score} total={total} pct={pct} />
        </div>
        <p className={`text-2xl font-bold mt-4 mb-1 ${perf.color}`}>
          {perf.emoji} {perf.label}
        </p>
        <p className="text-sm text-gray-500 text-center">
          You scored <strong className="text-gray-900">{pct}%</strong> on{" "}
          <strong className="text-gray-900">{strand}</strong>
        </p>
        {error && (
          <p className="mt-3 text-xs text-red-600 text-center max-w-xs">
            {error}
          </p>
        )}

        <div className="grid grid-cols-3 gap-3 w-full max-w-xs mt-7">
          {[
            {
              label: "Correct",
              value: String(score),
              color: "text-emerald-600",
              bg: "bg-emerald-50",
            },

            {
              label: "Wrong",
              value: String(total - score),
              color: "text-red-500",
              bg: "bg-red-50",
            },

            {
              label: "Time",
              value: timeStr,
              color: "text-blue-600",
              bg: "bg-blue-50",
            },
          ].map((s) => (
            <div
              key={s.label}
              className={`${s.bg} rounded-2xl py-4 px-2 flex flex-col items-center`}
            >
              <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
              <p className="text-xs text-gray-500 mt-1 font-medium">
                {s.label}
              </p>
            </div>
          ))}
        </div>

        <div className="w-full max-w-xs mt-5">
          <GradeBand pct={pct} />
        </div>
      </div>

      <div className="px-6 pb-10 flex-shrink-0 space-y-3">
        <button
          onClick={onRetry}
          className="w-full bg-gray-900 text-white font-semibold py-3.5 rounded-2xl hover:bg-black transition-colors"
        >
          Try again
        </button>
        <button
          onClick={onExit}
          className="w-full bg-gray-100 text-gray-700 font-semibold py-3.5 rounded-2xl hover:bg-gray-200 transition-colors"
        >
          Back to quizzes
        </button>
      </div>
    </div>
  )
}

function ScoreCircle({
  score,
  total,
  pct,
}: {
  score: number
  total: number
  pct: number
}) {
  const [animated, setAnimated] = useState(0)

  const r = 52

  const circ = 2 * Math.PI * r

  useEffect(() => {
    const t = setTimeout(() => setAnimated(pct), 120)

    return () => clearTimeout(t)
  }, [pct])

  const dash = (animated / 100) * circ

  const color = pct >= 70 ? "#22c55e" : pct >= 50 ? "#f59e0b" : "#ef4444"

  return (
    <div className="relative w-36 h-36">
      <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke="#f0f2f5"
          strokeWidth="8"
        />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
          style={{
            transition: "stroke-dasharray 1.1s cubic-bezier(0.34,1.2,0.64,1)",
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold text-gray-900 leading-none">
          {score}
        </span>
        <span className="text-[11px] text-gray-400 font-medium mt-0.5">
          of {total}
        </span>
      </div>
    </div>
  )
}

function GradeBand({ pct }: { pct: number }) {
  const bands = [
    { label: "D", from: 0, to: 49, color: "bg-red-400" },

    { label: "C", from: 50, to: 59, color: "bg-orange-400" },

    { label: "B", from: 60, to: 69, color: "bg-amber-400" },

    { label: "A−", from: 70, to: 79, color: "bg-blue-400" },

    { label: "A", from: 80, to: 89, color: "bg-emerald-400" },

    { label: "A+", from: 90, to: 100, color: "bg-emerald-600" },
  ]

  const active = bands.find((b) => pct >= b.from && pct <= b.to)

  return (
    <div className="flex items-center gap-1">
      {bands.map((b) => (
        <div key={b.label} className="flex-1 flex flex-col items-center gap-1">
          <div
            className={`h-2 rounded-full w-full transition-all ${
              b.label === active?.label ? b.color : "bg-gray-100"
            }`}
          />
          <span
            className={`text-[10px] font-bold ${
              b.label === active?.label ? "text-gray-800" : "text-gray-300"
            }`}
          >
            {b.label}
          </span>
        </div>
      ))}
    </div>
  )
}
