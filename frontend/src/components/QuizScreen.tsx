import { useEffect, useState } from "react"
import GenerateQuizFlow from "./quiz/GenerateQuizFlow"
import { DEFAULT_SUBJECT_ICON, SUBJECT_ICONS } from "../lib/subjectIcons"
import { getQuizStats, type QuizStats } from "../lib/quizStats"
import { useUser } from "../lib/userContext"

export default function QuizScreen() {
  const [generating, setGenerating] = useState(false)
  const [stats, setStats] = useState<QuizStats | null>(null)
  const [statsError, setStatsError] = useState<string | null>(null)
  const { user } = useUser()

  const loadStats = async () => {
    if (!user?.id) return
    setStatsError(null)
    try {
      setStats(await getQuizStats(user.id))
    } catch {
      setStatsError("Couldn't load your quiz history right now.")
    }
  }

  useEffect(() => {
    void loadStats()
  }, [user?.id])

  return (
    <div className="relative bg-gray-50 h-full overflow-y-auto custom-scroll px-5 lg:px-10 pt-10 lg:pt-8 pb-8">
      {generating && (
        <GenerateQuizFlow
          onClose={() => setGenerating(false)}
          onCompleted={() => void loadStats()}
        />
      )}

      {/* Header */}
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Quizzes</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Practice with real exam questions
          </p>
        </div>
        <button
          onClick={() => setGenerating(true)}
          className="flex-shrink-0 inline-flex items-center gap-2 bg-gray-900 text-white text-sm font-semibold px-4 py-2.5 rounded-xl hover:bg-black active:scale-95 transition-all"
        >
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
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Generate Quiz
        </button>
      </div>

      {stats?.overallAverage !== null && stats && (
        <div className="relative overflow-hidden bg-gray-900 rounded-2xl px-6 py-5 flex items-center gap-5 mb-6">
          <ScoreRing percentage={stats.overallAverage} size={64} />
          <div>
            <p className="text-white font-bold text-[15px] mb-0.5">Your average score</p>
            <p className="text-gray-400 text-[13px]">
              Across {stats.totalAttempts} {stats.totalAttempts === 1 ? "quiz" : "quizzes"} completed
            </p>
          </div>
        </div>
      )}

      {statsError && <p className="mb-4 text-sm text-red-600">{statsError}</p>}

      <section>
        <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">
          Practice by topic
        </h2>
        {stats === null ? (
          <QuizStatsSkeleton />
        ) : stats.topicSummaries.length === 0 ? (
          <QuizIdleState />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 lg:gap-3 gap-2.5">
            {stats.topicSummaries.map((topic) => {
              const icon = SUBJECT_ICONS[topic.subject] ?? DEFAULT_SUBJECT_ICON
              const scoreColor = topic.latestPercentage >= 70
                ? "text-green-600"
                : topic.latestPercentage >= 40
                  ? "text-amber-600"
                  : "text-red-600"
              return (
                <div key={`${topic.subject}-${topic.strand}`} className="w-full flex items-center gap-3 p-4 bg-white rounded-2xl border border-gray-100">
                  <div className={`w-11 h-11 ${icon.bg} rounded-xl flex items-center justify-center flex-shrink-0`}>
                    <span className="text-xl">{icon.emoji}</span>
                  </div>
                  <div className="flex-1 text-left">
                    <p className="font-semibold text-gray-900 text-sm">{topic.strand}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{topic.subject} · {topic.questionCount} questions</p>
                  </div>
                  <span className={`text-sm font-bold ${scoreColor}`}>{topic.latestPercentage}%</span>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

function ScoreRing({ percentage, size }: { percentage: number; size: number }) {
  const radius = (size - 6) / 2
  const circumference = 2 * Math.PI * radius
  const dash = (percentage / 100) * circumference
  const color = percentage >= 70 ? "#22c55e" : percentage >= 40 ? "#f59e0b" : "#ef4444"
  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="6" />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${dash} ${circumference}`} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-white font-bold text-sm">{percentage}%</div>
    </div>
  )
}

function QuizStatsSkeleton() {
  return <div className="h-20 rounded-2xl bg-white skeleton-shimmer" />
}

function QuizIdleState() {
  return (
    <div className="bg-white rounded-2xl border border-dashed border-gray-200 px-6 py-10 text-center">
      <div className="w-12 h-12 bg-gray-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
        <span className="text-xl">✓</span>
      </div>
      <p className="font-bold text-gray-900 text-sm mb-1">No quizzes yet</p>
      <p className="text-gray-400 text-xs max-w-[280px] mx-auto leading-relaxed">Generate a quiz above and your completed topics will show up here.</p>
    </div>
  )
}

const QUESTIONS = [
  {
    q: "What is the balanced equation for photosynthesis?",
    options: [
      "6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂",
      "C₆H₁₂O₆ + 6O₂ → 6CO₂ + 6H₂O",
      "6H₂O + 6O₂ → C₆H₁₂O₆ + 6CO₂",
      "CO₂ + H₂O → CH₂O + O₂",
    ],
    answer: 0,
  },
  {
    q: "Which organelle carries out photosynthesis?",
    options: ["Mitochondria", "Nucleus", "Chloroplast", "Ribosome"],
    answer: 2,
  },
  {
    q: "What is the role of chlorophyll?",
    options: [
      "Store glucose",
      "Absorb sunlight",
      "Transport water",
      "Produce CO₂",
    ],
    answer: 1,
  },
]

function QuizPlayer({ onExit }: { onExit: () => void }) {
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const [done, setDone] = useState(false)

  const q = QUESTIONS[index]

  const handleSelect = (i: number) => {
    if (selected !== null) return
    setSelected(i)
    if (i === q.answer) setScore((s) => s + 1)
  }

  const handleNext = () => {
    if (index + 1 >= QUESTIONS.length) {
      setDone(true)
    } else {
      setIndex((i) => i + 1)
      setSelected(null)
    }
  }

  if (done) {
    return (
      <div className="min-h-full bg-white flex flex-col items-center justify-center px-6 text-center">
        <div className="text-5xl mb-4">
          {score === QUESTIONS.length ? "🏆" : score >= 2 ? "⭐" : "📚"}
        </div>
        <h2 className="text-2xl font-bold text-gray-900 mb-2">
          {score}/{QUESTIONS.length} correct
        </h2>
        <p className="text-gray-500 text-sm mb-8">
          {score === QUESTIONS.length
            ? "Perfect score! Amazing work!"
            : "Good effort — keep practicing!"}
        </p>
        <button
          onClick={onExit}
          className="bg-gray-900 text-white px-8 py-3 rounded-2xl font-semibold text-sm"
        >
          Back to Quizzes
        </button>
      </div>
    )
  }

  return (
    <div className="min-h-full bg-white px-5 pt-10 pb-6 flex flex-col">
      {/* Progress */}
      <div className="flex items-center gap-3 mb-6">
        <button onClick={onExit} className="text-gray-400 hover:text-gray-600">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div className="flex-1 bg-gray-100 rounded-full h-2">
          <div
            className="bg-gray-900 h-2 rounded-full transition-all"
            style={{ width: `${(index / QUESTIONS.length) * 100}%` }}
          />
        </div>
        <span className="text-xs text-gray-400 font-medium">
          {index + 1}/{QUESTIONS.length}
        </span>
      </div>

      <h2 className="text-lg font-bold text-gray-900 mb-6 leading-snug">
        {q.q}
      </h2>

      <div className="space-y-3 flex-1">
        {q.options.map((opt, i) => {
          let cls =
            "w-full text-left px-4 py-3.5 rounded-2xl border-2 text-sm font-medium transition-all "
          if (selected === null) {
            cls +=
              "border-gray-200 text-gray-800 hover:border-gray-400 hover:bg-gray-50"
          } else if (i === q.answer) {
            cls += "border-green-500 bg-green-50 text-green-800"
          } else if (i === selected) {
            cls += "border-red-400 bg-red-50 text-red-800"
          } else {
            cls += "border-gray-100 text-gray-400"
          }
          return (
            <button key={i} onClick={() => handleSelect(i)} className={cls}>
              <span className="mr-2 font-bold">
                {String.fromCharCode(65 + i)}.
              </span>
              {opt}
            </button>
          )
        })}
      </div>

      {selected !== null && (
        <button
          onClick={handleNext}
          className="mt-6 w-full bg-gray-900 text-white py-3.5 rounded-2xl font-semibold text-sm"
        >
          {index + 1 >= QUESTIONS.length ? "See results" : "Next question"}
        </button>
      )}
    </div>
  )
}
