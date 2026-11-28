import React, { useEffect, useState } from "react";
import { BookOpen, Send, X } from "lucide-react";
import { api } from "../api";
import { CitationTag, PrimaryButton } from "./ui";

export default function TopicChat({
  open,
  onClose,
  topics,
  initialTopic,
}) {
  const [selectedTopic, setSelectedTopic] = useState(initialTopic || "");
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialTopic) {
      setSelectedTopic(initialTopic);
    }
  }, [initialTopic]);

  if (!open) return null;

  async function ask(textToAsk) {
    const q = (textToAsk ?? question).trim();
    if (!q || loading) return;

    setMessages((prev) => [...prev, { role: "user", text: q, topic: selectedTopic }]);
    if (textToAsk === undefined) setQuestion("");
    setLoading(true);
    try {
      const res = await api.askTutor(q, selectedTopic || null);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: res.answer,
          grounded: res.grounded,
          citations: res.citations || [],
          mode: res.generation_mode,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: err.message || "Unable to query study notes.",
          grounded: false,
          citations: [],
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const quickPrompts = [
    selectedTopic
      ? `Summarize the core rules of ${selectedTopic}`
      : "Why does temperature drop during adiabatic expansion?",
    "What does Lenz's law state about induced current direction?",
    "What is the capital of Mars?",
  ];

  return (
    <aside
      className="fixed inset-y-0 right-0 z-40 w-full max-w-[440px] bg-paper-card hairline-l shadow-[0_8px_24px_rgba(31,27,22,0.10)] flex flex-col"
      aria-label="Explain this topic assistant"
    >
      <div className="px-5 py-4 hairline-b flex items-center justify-between gap-3 bg-paper-bg">
        <div className="flex items-center gap-2.5 min-w-0">
          <BookOpen size={16} strokeWidth={1.5} className="text-ink-accent shrink-0" />
          <div className="min-w-0">
            <h2 className="text-[15px] font-medium text-ink-primary truncate">
              Explain this topic
            </h2>
            <p className="text-[12px] text-ink-muted truncate">
              Answers strictly from your uploaded notes
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close tutor panel"
          className="w-8 h-8 rounded-[6px] flex items-center justify-center text-ink-muted hover:text-ink-primary hover:bg-paper-raised transition-colors duration-150"
        >
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>

      <div className="px-5 py-3 hairline-b bg-paper-bg/50">
        <label className="block text-[12px] font-medium text-ink-secondary mb-1.5">
          Topic scope
        </label>
        <select
          value={selectedTopic}
          onChange={(e) => setSelectedTopic(e.target.value)}
          className="w-full h-9 px-2.5 rounded-[8px] bg-paper-card text-ink-primary text-[13px] hairline focus:outline-none focus:ring-2 focus:ring-ink-accent/30"
        >
          <option value="">All uploaded study notes</option>
          {(topics || []).map((t) => (
            <option key={t.id} value={t.name}>
              {t.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="text-[13px] leading-5 text-ink-secondary">
              Ask a concept question to retrieve passages from your uploaded PDFs. Questions outside your material are declined without guessing.
            </p>
            <div className="space-y-2">
              <div className="text-[12px] text-ink-muted">Try a grounded query</div>
              {quickPrompts.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => ask(qp)}
                  className="w-full text-left px-3 py-2 rounded-[8px] bg-paper-bg hover:bg-paper-raised text-[13px] text-ink-primary hairline transition-colors duration-150"
                >
                  {qp}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`rounded-[10px] p-4 space-y-2.5 ${
              m.role === "user"
                ? "bg-paper-raised ml-6 hairline"
                : "bg-paper-bg mr-2 hairline"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-ink-muted">
                {m.role === "user" ? "Student" : m.grounded ? "Grounded answer" : "Material boundary"}
              </span>
              {m.role === "assistant" && m.mode && (
                <span className="font-mono text-[11px] text-ink-muted">{m.mode}</span>
              )}
            </div>

            <div className="text-[13px] leading-5 text-ink-primary whitespace-pre-line">
              {m.text}
            </div>

            {m.citations?.length > 0 && (
              <div className="pt-2 hairline-t space-y-2">
                <div className="text-[12px] font-medium text-ink-secondary">
                  Retrieved sources
                </div>
                {m.citations.map((c, cIdx) => (
                  <div
                    key={cIdx}
                    className="rounded-[6px] p-2.5 bg-paper-card hairline space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <CitationTag citation={c.citation} />
                      <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                        {Math.round(c.relevance * 100)}% match
                      </span>
                    </div>
                    <p className="text-[12px] leading-4 text-ink-secondary">{c.excerpt}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="text-[13px] text-ink-muted px-2">
            Retrieving matching chunks from ChromaDB...
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className="p-4 hairline-t bg-paper-bg flex items-center gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask from your study notes"
          className="flex-1 h-9 px-3 rounded-[8px] bg-paper-card text-ink-primary text-[13px] hairline focus:outline-none focus:ring-2 focus:ring-ink-accent/30"
        />
        <PrimaryButton type="submit" disabled={loading || !question.trim()} className="h-9 px-3">
          <Send size={15} strokeWidth={1.5} />
        </PrimaryButton>
      </form>
    </aside>
  );
}
