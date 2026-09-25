import { useState, useRef, useEffect, useCallback } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import rehypeKatex from "rehype-katex"
import rehypeRaw from "rehype-raw"
import ImageViewer from "./ImageViewer"
import LabelLegend from "./LabelLegend"
import SafeSvg from "./SafeSvg"
import { api, streamTutor } from "../lib/api"
import { supabase } from "../lib/supabase"
import { useUser } from "../lib/userContext"
import { useNavigate, useParams } from "react-router-dom"

interface Message {
  id: string // temp id (while sending) or server id
  role: "user" | "assistant"
  text: string
  imageUrl?: string
  svg?: string
  illustrationLoading?: boolean
  illustrationError?: string
  caption?: string
  labels?: string[]
  sourceMeta?: {
    grade: string | null
    subject: string | null
    strand: string
    sub_strand: string | null
    source_url?: string | null
    source_name?: string | null
  }[]
  suggestions?: string[]
}

interface ChatSummary {
  id: string
  title: string
  subject: string
  strand: string | null
  sub_strand: string | null
  source_label: string | null
  grade: string
  updated_at: string
}

interface TutorResponse {
  reply: string
  chat_id: string
  message_id: string | null
  subject: string
  grade: string
  sources: {
    grade: string | null
    subject: string | null
    strand: string
    sub_strand: string | null
    objective: string
    source_url: string | null
    source_name: string | null
    similarity: number
  }[]
  suggestions: string[]
  illustration_pending: boolean
  context_available: boolean
}

interface IlloResponse {
  illustration_id: string
  svg?: string
  labels?: string[]
}

const FALLBACK_REPLIES = [
  "Give an example",
  "Explain simpler",
  "Show a diagram",
]

const SUGGESTED_PROMPTS = [
  { icon: "bulb", text: "Explain photosynthesis simply" },
  { icon: "help", text: "Help me with homework" },
  { icon: "quiz", text: "What should I learn next?" },
]

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const STORAGE_URL = SUPABASE_URL
  ? SUPABASE_URL + "/storage/v1/object/public/generated_images"
  : ""

function deriveCaption(value: string): string {
  const text = value.trim()
  if (!text) return ""
  const cleaned = text
    .replace(/^(please\s+)?(can you\s+)?/i, "")
    .replace(/^(show me\s+)?(a |an |the )?(diagram|picture|image|illustration|sketch|drawing)?\s*(of|for|about|showing|shows|depicting|depicts|illustrating|illustrates|that shows|showing)?\s*/i, "")
    .replace(/\bplease\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
  if (!cleaned) return ""
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

function matchesDiagramIntent(value: string): boolean {
  const text = value.trim().toLowerCase()
  if (!text) return false

  const explicitPatterns = [
    /\bshow me a diagram\b/i,
    /\bshow me a picture of\b/i,
    /\bshow.*diagram\b/i,
    /\bgenerate a? diagram\b/i,
    /\bgenerate an? image\b/i,
    /\bgenerate a picture\b/i,
    /\bgenerate me (a|the)? (diagram|picture|image)\b/i,
    /\bgenerate (me )?(a |the )?(diagram|picture|image)\b/i,
    /\bmake a (diagram|picture|image)\b/i,
    /\bdraw\b/i,
    /\billustrate\b/i,
    /\bvisualize\b/i,
    /\bsketch\b/i,
    /\bwhat does .* look like\b/i,
    /\bdiagram of\b/i,
    /\bdiagram for\b/i,
    /\bpicture of\b/i,
  ]

  return explicitPatterns.some((pattern) => pattern.test(text))
}

export default function LearnScreen() {
  const { user, profile } = useUser()
  const navigate = useNavigate()
  const { chatId: urlChatId } = useParams<{ chatId?: string }>()
  const [subject, setSubject] = useState("Integrated Science")
  const [grade, setGrade] = useState(profile?.grade || "Grade 7")
  const [strand, setStrand] = useState("")
  const [messages, setMessages] = useState<Message[]>([])
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [loadingChats, setLoadingChats] = useState(true)
  const initialChatsLoadRef = useRef(true)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const [input, setInput] = useState("")
  const [typing, setTyping] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [imageViewer, setImageViewer] = useState<{
    title: string
    url?: string
    svg?: string
    labels?: string[]
  } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  // Smooth streaming: deltas accumulate here and are flushed to state a few
  // times a second instead of re-rendering on every token.
  const streamBufRef = useRef("")
  const streamTargetRef = useRef<string | null>(null)
  const flushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const skipUrlReopenRef = useRef(false)

  const loadChats = useCallback(async () => {
    if (initialChatsLoadRef.current) setLoadingChats(true)
    try {
      const { data } = await supabase
        .from("chats")
        .select("id, title, subject, strand, sub_strand, source_label, grade, updated_at")
        .order("updated_at", { ascending: false })
      setChats(data as ChatSummary[] ?? [])
    } finally {
      setLoadingChats(false)
      initialChatsLoadRef.current = false
    }
  }, [])

  useEffect(() => {
    void loadChats()
  }, [loadChats])

  const loadMessages = useCallback(async (chatId: string) => {
    setLoadingMessages(true)
    try {
      const { data: msgs } = await supabase
        .from("messages")
        .select("id, role, text, sources, suggestions, caption")
        .eq("chat_id", chatId)
        .order("created_at", { ascending: true })
      const { data: links } = await supabase
        .from("message_illustrations")
        .select("message_id, generated_illustrations(storage_path, labels, svg_markup)")
        .eq("chat_id", chatId)
      const illoByMsg: Record<string, string> = {}
      const labelsByMsg: Record<string, string[]> = {}
      const svgByMsg: Record<string, string> = {}
      ;(links ?? []).forEach((l) => {
        const anyL = l as any
        const gi = anyL.generated_illustrations
        if (gi?.storage_path) {
          illoByMsg[anyL.message_id] = gi.storage_path
        }
        if (typeof gi?.svg_markup === "string" && gi.svg_markup) {
          svgByMsg[anyL.message_id] = gi.svg_markup
        }
        if (Array.isArray(gi.labels)) labelsByMsg[anyL.message_id] = gi.labels
      })
      setMessages(
        ((msgs ?? []) as any[]).map((m) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          caption: typeof m.caption === "string" && m.caption ? m.caption : undefined,
          sourceMeta:
            Array.isArray(m.sources) && m.sources.length
              ? m.sources.map(
                  (s: {
                    grade?: string | null
                    subject?: string | null
                    strand: string
                    sub_strand?: string | null
                    source_url?: string | null
                    source_name?: string | null
                  }) => ({
                    grade: s.grade ?? null,
                    subject: s.subject ?? null,
                    strand: s.strand,
                    sub_strand: s.sub_strand ?? null,
                    source_url: s.source_url ?? null,
                    source_name: s.source_name ?? null,
                  }),
                )
              : undefined,
          suggestions:
            Array.isArray(m.suggestions) && m.suggestions.length
              ? m.suggestions
              : undefined,
          imageUrl: illoByMsg[m.id]
            ? STORAGE_URL + "/" + illoByMsg[m.id]
            : undefined,
          svg: svgByMsg[m.id],
          labels: labelsByMsg[m.id],
        })),
      )
    } finally {
      setLoadingMessages(false)
    }
  }, [])

  // Cross-device realtime: keep the open chat in sync.
  useEffect(() => {
    if (!activeChatId) return
    const channel = supabase
      .channel("chat:" + activeChatId)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: "chat_id=eq." + activeChatId,
        },
        (payload) => {
          const m = payload.new as any
          const real: Message = {
            id: m.id,
            role: m.role === "assistant" ? "assistant" : "user",
            text: m.text ?? "",
            caption:
              typeof m.caption === "string" && m.caption ? m.caption : undefined,
          }
          setMessages((prev) => {
            if (prev.some((p) => p.id === m.id)) return prev
            // Upgrade a matching optimistic placeholder (user "temp-" or the
            // streaming assistant "stream-") to the real server id.
            const idx = prev.findIndex(
              (p) =>
                (p.id.startsWith("stream-") || p.id.startsWith("diagram-")) &&
                m.role === "assistant"
                  ? true
                  : p.id.startsWith("temp-") && p.text === m.text,
            )
            if (idx >= 0) {
              const next = [...prev]
              next[idx] = {
                ...prev[idx],
                id: m.id,
                role: real.role,
                text: m.text ?? "",
                caption:
                  typeof m.caption === "string" && m.caption
                    ? m.caption
                    : prev[idx].caption,
                sourceMeta:
                  Array.isArray(m.sources) && m.sources.length
                    ? (m.sources as {
                        grade?: string | null
                        subject?: string | null
                        strand: string
                        sub_strand?: string | null
                        source_url?: string | null
                        source_name?: string | null
                      }[]).map((s) => ({
                        grade: s.grade ?? null,
                        subject: s.subject ?? null,
                        strand: s.strand,
                        sub_strand: s.sub_strand ?? null,
                        source_url: s.source_url ?? null,
                        source_name: s.source_name ?? null,
                      }))
                    : undefined,
                suggestions:
                  Array.isArray(m.suggestions) && m.suggestions.length
                    ? m.suggestions
                    : undefined,
              }
              return next
            }
            return [...prev, real]
          })
        },
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [activeChatId])

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    })
  }, [messages, typing])

  useEffect(() => {
    // Clear any in-flight streaming flush interval on unmount.
    return () => {
      if (flushTimerRef.current) {
        clearInterval(flushTimerRef.current)
        flushTimerRef.current = null
      }
    }
  }, [])
  const autoResize = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = el.scrollHeight + "px"
  }, [])

  const openChat = useCallback(
    async (chatId: string) => {
      const chat = chats.find((c) => c.id === chatId)
      setActiveChatId(chatId)
      if (chat) {
        setSubject(chat.subject)
        setGrade(chat.grade)
        setStrand(chat.strand ?? "")
      }
      await loadMessages(chatId)
    },
    [chats, loadMessages],
  )

  // Keep the URL in sync with the currently open chat (so refreshes/deep-links work).
  useEffect(() => {
    if (activeChatId) {
      const target = `/learn/${activeChatId}`
      if (target !== window.location.pathname) navigate(target, { replace: true })
    } else {
      if (window.location.pathname.startsWith("/learn") && window.location.pathname !== "/learn") {
        navigate("/learn", { replace: true })
      }
    }
  }, [activeChatId, navigate])

  // Open a deep-linked /learn/:id chat (refresh or direct navigation); a plain
  // /learn shows the empty new-chat state.

  useEffect(() => {
    // After delete/new-chat we cleared state while the URL update was still
    // pending. Skip the re-open so the old chat id doesn't get restored.

    if (skipUrlReopenRef.current) {
      skipUrlReopenRef.current = false
      return
    }
    if (urlChatId && urlChatId !== activeChatId) {
      void openChat(urlChatId)
    } else if (!urlChatId && !activeChatId) {
      setMessages([])
    }
  }, [urlChatId, activeChatId, openChat])

  const flushStreamBuffer = () => {
    const target = streamTargetRef.current
    if (!target || streamBufRef.current === "") return
    const chunk = streamBufRef.current
    streamBufRef.current = ""
    setMessages((prev) =>
      prev.map((p) =>
        p.id === target ? { ...p, text: (p.text || "") + chunk } : p,
      ),
    )
  }

  const sendMessage = async (text: string, forceDiagram: boolean = false) => {
    if (!text.trim() || typing) return

    setLoadingMessages(false)

    const diagramBypass = forceDiagram || matchesDiagramIntent(text)
    const tempId = "temp-" + Date.now()

    setMessages((prev) => [
      ...prev,
      { id: tempId, role: "user", text },
    ])
    setInput("")
    if (textareaRef.current) textareaRef.current.style.height = "auto"
    setTyping(true)
    setStreaming(false)

    if (diagramBypass) {
      const diagId = "diagram-" + Date.now()

      setMessages((prev) => [
        ...prev,
        { id: diagId, role: "assistant", text: "", illustrationLoading: true },
      ])
      setStreaming(true)

      try {
        if (!user?.id) throw new Error("Not signed in.")

        // Resolve or create the chat, mirroring the tutor edge function.
        let chatId = activeChatId
        if (!chatId) {
          const { data: newChat, error: chatErr } = await supabase
            .from("chats")
            .insert({ user_id: user.id, title: "New chat", subject, grade })
            .select("id")
            .single()
          if (chatErr || !newChat) {
            throw new Error(chatErr?.message || "Could not start a chat.")
          }
          chatId = newChat.id
          setActiveChatId(chatId)
        }

        // Persist the user's message.
        const { error: userMsgErr } = await supabase
          .from("messages")
          .insert({ chat_id: chatId, user_id: user.id, role: "user", text })
        if (userMsgErr) {
          console.error("diagram bypass: save user message failed", userMsgErr)
        }

        // Persist the assistant message placeholder with a real id, but no visible caption text.
        const { data: asstMsg, error: asstMsgErr } = await supabase
          .from("messages")
          .insert({
            chat_id: chatId,
            user_id: user.id,
            role: "assistant",
            text: "",
            caption: deriveCaption(text),
          })
          .select("id, caption")
          .single()
        if (asstMsgErr || !asstMsg) {
          throw new Error(asstMsgErr?.message || "Could not save the assistant message.")
        }
        const realMessageId = asstMsg.id

        const contextText = `${subject}${strand ? ` · ${strand}` : ""} ${text}`.trim()
        const illo = await api.post<IlloResponse>("generate-illustration", {
          chat_id: chatId,
          message_id: realMessageId,
          context_text: contextText,
          subject,
          grade,
        })

        if (illo.error || !illo.data?.svg) {
          throw new Error(illo.error?.message || "Illustration unavailable")
        }

        // Reconcile local state with the real persisted message id without ever showing caption text.
        setMessages((prev) =>
          prev.map((p) =>
            p.illustrationLoading
              ? {
                  ...p,
                  id: realMessageId,
                  text: "",
                  svg: illo.data?.svg,
                  caption: deriveCaption(text),
                  labels: illo.data?.labels,
                  illustrationLoading: false,
                  illustrationError: undefined,
                }
              : p,
          ),
        )

        // Bump updated_at so chat ordering stays correct, then refresh the sidebar.
        await supabase
          .from("chats")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", chatId)
          .eq("user_id", user.id)
        await loadChats()
      } catch (err) {
        setMessages((prev) =>
          prev.map((p) =>
            p.illustrationLoading
              ? {
                  ...p,
                  text: "I couldn't generate the diagram right now.",
                  illustrationLoading: false,
                  illustrationError:
                    err instanceof Error ? err.message : "Illustration unavailable",
                }
              : p,
          ),
        )
      } finally {
        setTyping(false)
        setStreaming(false)
      }

      return
    }

    const streamAsstId = "stream-" + Date.now()
    streamTargetRef.current = streamAsstId
    streamBufRef.current = ""
    if (flushTimerRef.current) clearInterval(flushTimerRef.current)
    flushTimerRef.current = setInterval(flushStreamBuffer, 40)
    setMessages((prev) => [
      ...prev,
      { id: streamAsstId, role: "assistant", text: "" },
    ])

    // Streaming metadata is populated as events arrive.
    let chatId = activeChatId
    let replyFull = ""

    try {
      const result = await streamTutor(
        { message: text, chat_id: activeChatId, subject, grade },
        {
          onMeta: (meta) => {
            chatId = meta.chat_id
            setActiveChatId(meta.chat_id)
            const sourceMeta = meta.sources?.length
              ? meta.sources.map((s) => ({
                  grade: s.grade ?? null,
                  subject: s.subject ?? null,
                  strand: s.strand,
                  sub_strand: s.sub_strand ?? null,
                  source_url: s.source_url ?? null,
                  source_name: s.source_name ?? null,
                }))
              : undefined
            setMessages((prev) =>
              prev.map((p) =>
                p.id === streamAsstId
                  ? {
                      ...p,
                      sourceMeta,
                      suggestions: meta.suggestions?.length
                        ? meta.suggestions
                        : undefined,
                    }
                  : p,
              ),
            )
          },
          onDelta: (delta) => {
            setStreaming(true)
            replyFull += delta
            streamBufRef.current += delta
            if (!flushTimerRef.current) {
              // Safety net in case the interval was cleared prematurely.
              flushTimerRef.current = setInterval(flushStreamBuffer, 40)
            }
          },
        },
      )

      const realId = result.message_id
      const asstIdFinal = realId ?? streamAsstId
      // Illustrations are generated ONLY on explicit user request (the diagram
      // bypass path above). The tutor's illustration_pending signal is ignored,
      // so no image is ever auto-generated after an ordinary reply.

      // Ensure the placeholder carries the final text even if realtime dropped it.
      setMessages((prev) =>
        prev.map((p) =>
          p.id === streamAsstId
            ? { ...p, id: asstIdFinal, text: replyFull }
            : p,
        ),
      )

      await loadChats()
    } catch {
      // network / unknown error
      setMessages((prev) =>
        prev
          .filter((p) => p.id !== tempId && p.id !== streamAsstId)
          .concat([
            {
              id: "err-" + Date.now(),
              role: "assistant",
              text: "Sorry, I couldn't reach the tutor right now. Please try again in a moment.",
            },
          ]),
      )
    } finally {
      flushStreamBuffer()
      if (flushTimerRef.current) {
        clearInterval(flushTimerRef.current)
        flushTimerRef.current = null
      }
      streamTargetRef.current = null
      setTyping(false)
      setStreaming(false)
    }
  }

  const startNewChat = () => {
    skipUrlReopenRef.current = true
    navigate("/learn")
    setActiveChatId(null)
    setMessages([])
    setLoadingMessages(false)
    setInput("")
    setTyping(false)
    setStreaming(false)
    if (flushTimerRef.current) {
      clearInterval(flushTimerRef.current)
      flushTimerRef.current = null
    }
    streamTargetRef.current = null
    streamBufRef.current = ""
    if (textareaRef.current) textareaRef.current.style.height = "auto"
  }

  // Rename/delete hit the DB directly (RLS scopes to this user) so changes are
  // atomic and mirrored to every device instantly.
  const renameChat = async (chatId: string, title: string) => {
    const t = title.trim()
    if (!t) return
    await supabase
      .from("chats")
      .update({ title: t, updated_at: new Date().toISOString() })
      .eq("id", chatId)
    await loadChats()
  }

  const deleteChat = async (chatId: string) => {
    const isActive = activeChatId === chatId
    await supabase.from("chats").delete().eq("id", chatId)
    if (isActive) {
      skipUrlReopenRef.current = true
      navigate("/learn")
      setMessages([])
      setActiveChatId(null)
    }
    await loadChats()
  }
  if (showHistory) {
    return (
      <HistoryPanel
        chats={chats}
        loadingChats={loadingChats}
        activeChatId={activeChatId}
        onClose={() => setShowHistory(false)}
        onSelectChat={(chatId) => {
          setShowHistory(false)
          void openChat(chatId)
        }}
        onRename={renameChat}
        onDelete={deleteChat}
      />
    )
  }

  const isNewChat = messages.length === 0 && !activeChatId
  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === "assistant")
  const quickReplies = lastAssistant?.suggestions?.length
    ? lastAssistant.suggestions
    : FALLBACK_REPLIES

  return (
    <div className="flex flex-col lg:flex-row h-full min-h-0 overflow-hidden bg-white">
      {/* Persistent history sidebar on desktop (lg+). Mobile uses the overlay HistoryPanel. */}
      <HistorySidebar
        chats={chats}
        loadingChats={loadingChats}
        activeChatId={activeChatId}
        onNewChat={startNewChat}
        onSelectChat={(chatId) => void openChat(chatId)}
        onRename={renameChat}
        onDelete={deleteChat}
      />
      <div className="flex-1 flex flex-col min-w-0 h-full min-h-0 overflow-hidden">
        {/* Header */}
        <div className="px-4 lg:px-6 pt-10 lg:pt-4 pb-3 bg-white border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 bg-blue-100 rounded-full flex items-center justify-center">
                <GraduationCapIcon />
              </div>
              <div>
                <p className="font-semibold text-gray-900 text-sm leading-tight">
                  Mwalimu
                </p>
                <p className="text-xs text-gray-400">CBC tutor</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={startNewChat}
                className="w-9 h-9 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors lg:hidden"
                aria-label="New chat"
              >
                <PlusIcon />
              </button>
              <button
                onClick={() => setShowHistory(true)}
                className="w-9 h-9 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors lg:hidden"
                aria-label="Chat history"
              >
                <HistoryIcon />
              </button>
            </div>
          </div>
        </div>

        {/* New-chat empty state OR message list */}
        {loadingMessages && messages.length === 0 ? (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <ChatSkeleton />
          </div>
        ) : isNewChat ? (
          <div className="flex-1 flex flex-col items-center justify-center px-6 pb-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-blue-100 flex items-center justify-center mb-4">
              <ChatBubbleBigIcon />
            </div>
            <p className="text-lg font-semibold text-gray-900 mb-1.5">
              How can I help you learn?
            </p>
            <p className="text-sm text-gray-400 mb-7">
              Ask about any CBC topic across all subjects and grades
            </p>
            <div className="flex flex-col gap-2 w-full max-w-sm">
              {SUGGESTED_PROMPTS.map((p) => (
                <button
                  key={p.text}
                  onClick={() => void sendMessage(p.text, p.text.trim().toLowerCase() === "show a diagram")}
                  disabled={typing}
                  className="flex items-center gap-2.5 text-left bg-white border border-gray-100 rounded-2xl px-4 py-3 text-sm text-gray-700 shadow-sm hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  <SuggestedPromptIcon type={p.icon} />
                  {p.text}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div
            ref={scrollRef}
            className="flex-1 min-h-0 chat-scroll custom-scroll px-4 py-4 space-y-4"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={
                  msg.role === "user"
                    ? "flex justify-end"
                    : "flex justify-start"
                }
              >
                {msg.role === "user" ? (
                  <div className="bg-gray-900 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 max-w-[80%]">
                    <p className="text-sm leading-relaxed">{msg.text}</p>
                  </div>
                ) : msg.text || msg.imageUrl || msg.illustrationLoading || msg.illustrationError ? (
                  <div className="max-w-[92%]">
                    {msg.text ? (
                      <div className="text-sm text-gray-800 md-content">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm, remarkMath]}
                          rehypePlugins={[rehypeKatex, rehypeRaw]}
                        >
                          {normalizeMathDelimiters(msg.text)}
                        </ReactMarkdown>
                      </div>
                    ) : null}

                    {msg.illustrationLoading && (
                      <div className="mt-2.5 h-32 w-48 rounded-xl bg-gray-100 animate-pulse flex items-center justify-center text-xs text-gray-400">
                        Generating illustration…
                      </div>
                    )}
                    {msg.illustrationError && !msg.imageUrl && (
                      <p className="mt-2 text-xs text-gray-400">
                        Illustration unavailable right now.
                      </p>
                    )}
                    {(msg.imageUrl || msg.svg) && (
                      <>
                        <button
                          onClick={() =>
                            setImageViewer({
                              title: "Illustration",
                              url: msg.imageUrl,
                              svg: msg.svg,
                              labels: msg.labels,
                            })
                          }
                          className="mt-2.5 block relative"
                          aria-label="View illustration"
                        >
                          {msg.svg ? (
                            <div className="h-40 w-64 sm:w-72 rounded-xl overflow-hidden bg-white border border-gray-100 flex items-center justify-center">
                              <SafeSvg svg={msg.svg} />
                            </div>
                          ) : (
                            <img
                              src={msg.imageUrl}
                              alt="Illustration"
                              className="h-40 max-w-full rounded-xl object-cover border border-gray-100"
                            />
                          )}
                          {msg.caption && (
                            <span className="absolute bottom-1.5 left-0 right-0 px-2 py-0.5 bg-black/60 text-white text-[11px] font-medium truncate block">
                              {msg.caption}
                            </span>
                          )}
                        </button>
                        {msg.labels && msg.labels.length > 0 && (
                          <div className="mt-2 bg-white rounded-xl border border-gray-100 p-3 max-w-64">
                            <LabelLegend labels={msg.labels} />
                          </div>
                        )}
                      </>
                    )}

                    {msg.sourceMeta && msg.sourceMeta.length > 0 && (
                      <div className="mt-3">
                        <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-2">
                          Sources
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {msg.sourceMeta.map((src, i) => (
                            <button
                              key={i}
                              className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-full px-3 py-1.5 text-xs text-gray-500 hover:bg-gray-100 hover:border-gray-300 transition-colors max-w-[260px]"
                            >
                              <span className="text-[11px] opacity-60 flex-shrink-0">
                                📄
                              </span>
                              <span className="truncate">
                                {src.source_name ||
                                  (src.grade || src.subject
                                    ? `${src.grade || ""}·${src.subject || ""} · `
                                    : "")}
                                {src.source_name ? " · " : ""}
                                {src.strand}
                                {src.sub_strand ? ` · ${src.sub_strand}` : ""}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ))}
            {typing && !streaming && (
              <div className="flex justify-start pl-1">
                <ThinkingIndicator />
              </div>
            )}
            <div className="h-2" />
          </div>
        )}
        {/* Quick replies — suggested follow-ups from the tutor */}
        {!isNewChat && (
          <div className="px-4 pb-2 flex-shrink-0">
            <div
              className="flex gap-2 overflow-x-auto pb-1"
              style={{ scrollbarWidth: "none" }}
            >
              {quickReplies.map((r) => (
                <button
                  key={r}
                  onClick={() => void sendMessage(r, r.trim().toLowerCase() === "show a diagram")}
                  disabled={typing}
                  className="flex-shrink-0 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-medium px-3 py-2 rounded-full transition-colors disabled:opacity-50"
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Input bar — auto-growing textarea */}
        <div className="px-4 pb-6 pt-2 bg-white border-t border-gray-100 flex-shrink-0">
          <div className="flex items-end gap-2">
            <button
              className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center text-gray-600 hover:bg-gray-200 transition-colors flex-shrink-0 mb-0.5"
              aria-label="Record speech"
            >
              <MicIcon />
            </button>

            <textarea
              ref={textareaRef}
              value={input}
              rows={1}
              onChange={(e) => {
                setInput(e.target.value)
                autoResize()
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  void sendMessage(input)
                }
              }}
              placeholder="Ask Mwalimu..."
              className="auto-grow-textarea flex-1 bg-gray-100 rounded-2xl px-4 py-2.5 text-sm text-gray-800 placeholder-gray-400 outline-none border-none resize-none overflow-hidden leading-relaxed"
              style={{ minHeight: "42px" }}
            />

            <button
              onClick={() => void sendMessage(input)}
              disabled={!input.trim() || typing}
              className="w-10 h-10 bg-gray-900 rounded-full flex items-center justify-center text-white flex-shrink-0 disabled:opacity-30 transition-opacity mb-0.5"
            >
              <SendIcon />
            </button>
          </div>
        </div>
      </div>

      {/* Image viewer overlay */}
      {imageViewer && (
        <ImageViewer
          title={imageViewer.title}
          imageUrl={imageViewer.url}
          svg={imageViewer.svg}
          labels={imageViewer.labels}
          onClose={() => setImageViewer(null)}
        />
      )}
    </div>
  )
}

function ChatSkeleton() {
  return (
    <div className="px-5 py-6 max-w-2xl mx-auto space-y-6">
      <div className="flex justify-end">
        <div className="w-2/5 h-9 rounded-2xl skeleton-shimmer" />
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="h-3 rounded-md w-[92%] skeleton-shimmer" />
        <div className="h-3 rounded-md w-[85%] skeleton-shimmer" />
        <div className="h-3 rounded-md w-[70%] skeleton-shimmer" />
        <div className="h-3 rounded-md w-[55%] mt-2 skeleton-shimmer" />
      </div>
    </div>
  )
}

function normalizeMathDelimiters(value: string): string {
  return value
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, math: string) => `$$${math}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, math: string) => `$${math}$`)
}

function ChatListItemSkeleton() {
  return (
    <div className="px-4 py-3 space-y-2">
      <div className="h-3.5 rounded-md w-3/5 skeleton-shimmer" />
      <div className="h-2.5 rounded-md w-2/5 skeleton-shimmer" />
    </div>
  )
}

/* ---- Desktop history sidebar (lg+) ---- */
function HistorySidebar({
  chats,
  loadingChats,
  activeChatId,
  onNewChat,
  onSelectChat,
  onRename,
  onDelete,
}: {
  chats: ChatSummary[]
  loadingChats: boolean
  activeChatId: string | null
  onNewChat: () => void
  onSelectChat: (chatId: string) => void
  onRename: (chatId: string, title: string) => void
  onDelete: (chatId: string) => void
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const handleRename = (chat: ChatSummary) => {
    const next = window.prompt("Rename chat", chat.title)
    if (next && next.trim()) onRename(chat.id, next)
  }

  const handleDelete = (chatId: string) => {
    if (confirmDeleteId === chatId) {
      setConfirmDeleteId(null)
      onDelete(chatId)
    } else {
      setConfirmDeleteId(chatId)
    }
  }

  return (
    <aside className="hidden lg:flex flex-col w-[260px] flex-shrink-0 bg-white border-r border-gray-100 min-h-0">
      <div className="p-3 border-b border-gray-100">
        <button
          onClick={onNewChat}
          className="w-full flex items-center justify-center gap-2 bg-gray-900 text-white rounded-xl px-4 py-2.5 text-sm font-semibold hover:bg-black transition-colors"
        >
          <PlusIcon />
          New chat
        </button>
      </div>
      <div className="flex-1 overflow-y-auto custom-scroll divide-y divide-gray-50">
        {loadingChats ? (
          <>
            <ChatListItemSkeleton />
            <ChatListItemSkeleton />
            <ChatListItemSkeleton />
            <ChatListItemSkeleton />
          </>
        ) : chats.length === 0 ? (
          <p className="px-4 py-6 text-sm text-gray-400 text-center">
            No chats yet.
          </p>
        ) : (
          chats.map((chat) => (
            <div
              key={chat.id}
              className={`flex items-center gap-2 px-3 py-2.5 transition-colors hover:bg-gray-50 ${
                activeChatId === chat.id ? "bg-blue-50/60" : ""
              }`}
            >
              <button
                onClick={() => onSelectChat(chat.id)}
                className="flex-1 min-w-0 text-left"
              >
                <p
                  className={`text-sm font-medium truncate ${
                    activeChatId === chat.id ? "text-blue-900" : "text-gray-800"
                  }`}
                >
                  {chat.title}
                </p>
                <p className="text-xs text-gray-400 truncate">
                  {chat.source_label || chat.subject}
                </p>
              </button>
              <div className="flex gap-1 flex-shrink-0">
                <button
                  onClick={() => handleRename(chat)}
                  className="w-7 h-7 rounded-full hover:bg-gray-200 flex items-center justify-center text-gray-400 transition-colors"
                  aria-label="Rename chat"
                  title="Rename"
                >
                  <PencilIcon />
                </button>
                <button
                  onClick={() => handleDelete(chat.id)}
                  className={
                    "w-7 h-7 rounded-full flex items-center justify-center transition-colors " +
                    (confirmDeleteId === chat.id
                      ? "bg-red-100 text-red-600"
                      : "hover:bg-gray-200 text-gray-400")
                  }
                  aria-label="Delete chat"
                  title={
                    confirmDeleteId === chat.id ? "Confirm delete" : "Delete"
                  }
                >
                  <TrashIcon />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  )
}

/* ---- History Panel ---- */
function HistoryPanel({
  chats,
  loadingChats,
  activeChatId,
  onClose,
  onSelectChat,
  onRename,
  onDelete,
}: {
  chats: ChatSummary[]
  loadingChats: boolean
  activeChatId: string | null
  onClose: () => void
  onSelectChat: (chatId: string) => void
  onRename: (chatId: string, title: string) => void
  onDelete: (chatId: string) => void
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const handleRename = (chat: ChatSummary) => {
    const next = window.prompt("Rename chat", chat.title)
    if (next && next.trim()) onRename(chat.id, next)
  }

  const handleDelete = (chatId: string) => {
    if (confirmDeleteId === chatId) {
      setConfirmDeleteId(null)
      onDelete(chatId)
    } else {
      setConfirmDeleteId(chatId)
    }
  }

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="flex items-center gap-3 px-4 pt-10 pb-4 border-b border-gray-100 flex-shrink-0">
        <button
          onClick={onClose}
          className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors"
          aria-label="Back"
        >
          <BackIcon />
        </button>
        <h2 className="font-bold text-gray-900 text-base">Chat history</h2>
      </div>
      <div className="flex-1 overflow-y-auto custom-scroll divide-y divide-gray-50">
        {loadingChats ? (
          <>
            <ChatListItemSkeleton />
            <ChatListItemSkeleton />
            <ChatListItemSkeleton />
            <ChatListItemSkeleton />
          </>
        ) : chats.length === 0 ? (
          <p className="px-4 py-8 text-sm text-gray-400 text-center">
            No chats yet. Start a new conversation to see it here.
          </p>
        ) : (
          chats.map((chat) => (
            <div
              key={chat.id}
              className="w-full flex items-center gap-3 px-4 py-4 hover:bg-gray-50 transition-colors"
            >
              <button
                onClick={() => onSelectChat(chat.id)}
                className="flex-1 flex items-start gap-3 text-left min-w-0"
              >
                <div className="w-9 h-9 bg-blue-50 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
                  <ChatBubbleHistIcon />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-900 text-sm truncate">
                    {chat.title}
                  </p>
                  <p className="text-xs text-gray-400 mt-0.5 truncate">
                    {chat.source_label || chat.subject}
                  </p>
                </div>
              </button>
              {activeChatId === chat.id && (
                <span className="text-[10px] text-blue-500 font-medium">
                  Open
                </span>
              )}
              <div className="flex gap-1 flex-shrink-0">
                <button
                  onClick={() => handleRename(chat)}
                  className="w-7 h-7 rounded-full hover:bg-gray-200 flex items-center justify-center text-gray-400 transition-colors"
                  aria-label="Rename chat"
                  title="Rename"
                >
                  <PencilIcon />
                </button>
                <button
                  onClick={() => handleDelete(chat.id)}
                  className={
                    "w-7 h-7 rounded-full flex items-center justify-center transition-colors " +
                    (confirmDeleteId === chat.id
                      ? "bg-red-100 text-red-600"
                      : "hover:bg-gray-200 text-gray-400")
                  }
                  aria-label="Delete chat"
                  title={
                    confirmDeleteId === chat.id ? "Confirm delete" : "Delete"
                  }
                >
                  <TrashIcon />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
/* ---- Icons ---- */
function GraduationCapIcon() {
  return (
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
      <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
      <path d="M6 12v5c3 3 9 3 12 0v-5" />
    </svg>
  )
}

function HistoryIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 .49-4.95" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}

function BackIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
    >
      <polyline points="15 18 9 12 15 6" />
    </svg>
  )
}

const LOADING_MESSAGES = [
  "Reading your question",
  "Checking notes",
  "Gathering info",
  "Putting it together",
]

function ThinkingIndicator() {
  const [msgIndex, setMsgIndex] = useState(0)

  useEffect(() => {
    const interval = setInterval(() => {
      setMsgIndex((i) => (i + 1) % LOADING_MESSAGES.length)
    }, 1900)
    return () => clearInterval(interval)
  }, [])

  return (
    <div className="flex justify-start py-8">
      <div
        className="flex flex-col items-center gap-2"
        role="status"
        aria-live="polite"
        aria-label="Mwalimu is thinking"
      >
        <div className="typing-dots" aria-hidden="true">
          <span
            className="typing-dot"
          />
          <span
            className="typing-dot"
          />
          <span
            className="typing-dot"
          />
        </div>
        <p className="text-sm text-gray-500 font-medium text-center shimmer-text" aria-hidden="true">
          {LOADING_MESSAGES[msgIndex]}
        </p>
      </div>
    </div>
  )
}

function ChatBubbleHistIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#2563eb"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  )
}

function ChatBubbleBigIcon() {
  return (
    <svg
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#2563eb"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  )
}

function SuggestedPromptIcon({ type }: { type: string }) {
  if (type === "bulb") {
    return (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#f59e0b"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="flex-shrink-0"
      >
        <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.75V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.25A7 7 0 0 0 12 2z" />
      </svg>
    )
  }
  if (type === "quiz") {
    return (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#10b981"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="flex-shrink-0"
      >
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="M9 8h6M9 12h6M9 16h4" />
      </svg>
    )
  }
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#8b5cf6"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="flex-shrink-0"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01" />
    </svg>
  )
}

function MicIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  )
}

function SendIcon() {
  return (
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
      <line x1="12" y1="19" x2="12" y2="5" />
      <polyline points="5 12 12 5 19 12" />
    </svg>
  )
}

function PencilIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  )
}