import React, { useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, FileText, RotateCcw, XCircle } from "lucide-react";
import { api } from "../api";
import {
  CitationTag,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
} from "../components/ui";

export default function Quiz({
  topics,
  preselectedTopicIds,
  onQuizSubmitted,
  onNavigate,
  onExplainTopic,
}) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [questionsPerTopic, setQuestionsPerTopic] = useState(2);
  const [includeShortAnswer, setIncludeShortAnswer] = useState(true);
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [expandedSources, setExpandedSources] = useState({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (preselectedTopicIds && preselectedTopicIds.length > 0) {
      setSelectedIds(preselectedTopicIds);
    } else if (topics.length > 0 && selectedIds.length === 0) {
      setSelectedIds(topics.slice(0, 3).map((t) => t.id));
    }
  }, [preselectedTopicIds, topics]);

  async function handleGenerate(overrideIds = null) {
    const ids = overrideIds || selectedIds;
    if (!ids.length) {
      setError("Select at least one syllabus topic to generate a diagnostic quiz.");
      return;
    }
    setError("");
    setResult(null);
    setLoading(true);
    try {
      const generated = await api.generateQuiz({
        topic_ids: ids,
        questions_per_topic: questionsPerTopic,
        include_short_answer: includeShortAnswer,
      });
      setQuestions(generated);
      setAnswers({});
      setExpandedSources({});
    } catch (err) {
      setError(err.message || "Failed to generate grounded quiz");
    } finally {
      setLoading(false);
    }
  }

  function toggleTopic(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const payload = {
        title:
          selectedIds.length === topics.length
            ? "Full Syllabus Diagnostic"
            : `Targeted Check (${selectedIds.length} topics)`,
        answers: questions.map((q) => ({
          question_id: q.question_id,
          topic_id: q.topic_id,
          topic_name: q.topic_name,
          question_type: q.question_type,
          question: q.question,
          student_answer: answers[q.question_id] || "",
          correct_answer: q.correct_answer,
          key_concepts: q.key_concepts || [],
          explanation: q.explanation,
          citation: q.citation,
          source_excerpt: q.source_excerpt,
        })),
      };
      const evalRes = await api.submitQuiz(payload);
      setResult(evalRes);
      onQuizSubmitted();
    } catch (err) {
      setError(err.message || "Failed to evaluate answers");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 gf-enter">
      <PageHeader
        title="Diagnostic Quiz"
        subtitle="Questions retrieved strictly from your uploaded notes with verifiable source citations"
        actions={
          questions.length > 0 && (
            <SecondaryButton
              onClick={() => {
                setQuestions([]);
                setResult(null);
              }}
            >
              <RotateCcw size={15} strokeWidth={1.5} className="text-ink-secondary" />
              <span>Change topics</span>
            </SecondaryButton>
          )
        }
      />

      {error && (
        <div className="rounded-[8px] px-4 py-3 bg-[#b9382e]/[0.08] text-diag-weak text-[14px] hairline">
          {error}
        </div>
      )}

      {!questions.length && !result && (
        <div className="card-surface rounded-[16px] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-medium text-ink-primary">Select topics to test</h2>
              <p className="text-[13px] text-ink-secondary">
                Stage A retrieves chunks from your notes; Stage B constructs grounded questions
              </p>
            </div>
            <div className="flex items-center gap-2">
              <SecondaryButton onClick={() => setSelectedIds(topics.map((t) => t.id))}>
                Select all
              </SecondaryButton>
              <SecondaryButton onClick={() => setSelectedIds([])}>Clear</SecondaryButton>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {topics.length === 0 && (
              <div className="md:col-span-2 p-4 rounded-[10px] bg-paper-bg hairline flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <span className="text-[14px] text-ink-secondary">
                  No syllabus topics found yet. Upload your syllabus and study notes first.
                </span>
                <PrimaryButton type="button" onClick={() => onNavigate("upload")}>
                  Go to Materials & topics
                </PrimaryButton>
              </div>
            )}
            {topics.map((topic) => {
              const active = selectedIds.includes(topic.id);
              return (
                <label
                  key={topic.id}
                  className={`flex items-start gap-3 p-4 rounded-[10px] hairline cursor-pointer transition-colors duration-150 ${
                    active ? "bg-ink-accent/[0.06] border-ink-accent/40" : "bg-paper-bg hover:bg-paper-raised"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggleTopic(topic.id)}
                    className="mt-1 accent-[#1b4d7e]"
                  />
                  <div className="space-y-1 min-w-0">
                    <div className="text-[14px] font-medium text-ink-primary">{topic.name}</div>
                    <div className="text-[12px] text-ink-muted font-mono tabular-nums">
                      {topic.parent_topic} · {topic.past_paper_frequency} past papers
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 hairline-t">
            <div className="flex flex-wrap items-center gap-6">
              <label className="flex items-center gap-2.5 text-[14px] text-ink-secondary">
                <span>Questions per topic</span>
                <select
                  value={questionsPerTopic}
                  onChange={(e) => setQuestionsPerTopic(Number(e.target.value))}
                  className="h-9 px-2.5 rounded-[8px] bg-paper-bg text-ink-primary hairline font-mono text-[13px]"
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={3}>3</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-[14px] text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeShortAnswer}
                  onChange={(e) => setIncludeShortAnswer(e.target.checked)}
                  className="accent-[#1b4d7e]"
                />
                <span>Include short-answer diagnostics</span>
              </label>
            </div>

            <PrimaryButton onClick={() => handleGenerate()} disabled={loading || selectedIds.length === 0}>
              {loading ? "Retrieving & generating..." : "Start diagnostic quiz"}
            </PrimaryButton>
          </div>
        </div>
      )}

      {questions.length > 0 && !result && (
        <form onSubmit={handleSubmit} className="space-y-5">
          {questions.map((q, index) => {
            const isExpanded = Boolean(expandedSources[q.question_id]);
            return (
              <div key={q.question_id} className="card-surface rounded-[12px] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                      Question {index + 1} of {questions.length}
                    </span>
                    <span className="text-[13px] font-medium text-ink-secondary">{q.topic_name}</span>
                  </div>
                  <CitationTag citation={q.citation} />
                </div>

                <h3 className="text-[16px] leading-6 font-medium text-ink-primary">{q.question}</h3>

                {q.question_type === "mcq" ? (
                  <div className="space-y-2">
                    {q.options.map((opt, optIdx) => {
                      const picked = answers[q.question_id] === opt;
                      return (
                        <label
                          key={optIdx}
                          className={`flex items-start gap-3 p-3.5 rounded-[8px] hairline cursor-pointer transition-colors duration-150 ${
                            picked
                              ? "bg-ink-accent/[0.08] border-ink-accent/40 text-ink-primary"
                              : "bg-paper-bg hover:bg-paper-raised text-ink-secondary"
                          }`}
                        >
                          <input
                            type="radio"
                            name={q.question_id}
                            value={opt}
                            checked={picked}
                            onChange={() =>
                              setAnswers((prev) => ({ ...prev, [q.question_id]: opt }))
                            }
                            className="mt-1 accent-[#1b4d7e]"
                          />
                          <span className="text-[14px] leading-5">{opt}</span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <textarea
                      rows={3}
                      value={answers[q.question_id] || ""}
                      onChange={(e) =>
                        setAnswers((prev) => ({ ...prev, [q.question_id]: e.target.value }))
                      }
                      placeholder="Write your concise explanation based on your course notes"
                      className="w-full p-3 rounded-[8px] bg-paper-bg text-ink-primary text-[14px] hairline focus:outline-none focus:ring-2 focus:ring-ink-accent/30"
                    />
                  </div>
                )}

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSources((prev) => ({
                        ...prev,
                        [q.question_id]: !prev[q.question_id],
                      }))
                    }
                    className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted hover:text-ink-primary transition-colors duration-150"
                  >
                    <FileText size={14} strokeWidth={1.5} />
                    <span>{isExpanded ? "Hide retrieved passage" : "Inspect retrieved passage"}</span>
                    {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>

                  {isExpanded && (
                    <div className="mt-2.5 p-3.5 rounded-[8px] bg-paper-raised text-[13px] leading-5 text-ink-secondary hairline font-mono">
                      {q.source_excerpt}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          <div className="flex items-center justify-end gap-3 pt-2">
            <PrimaryButton type="submit" disabled={submitting} className="h-10 px-5">
              {submitting ? "Evaluating answers..." : "Submit for diagnosis"}
            </PrimaryButton>
          </div>
        </form>
      )}

      {result && (
        <div className="space-y-5">
          <div className="card-surface rounded-[16px] p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[13px] text-ink-secondary">Attempt #{result.attempt_id} graded</div>
              <div className="text-[28px] font-medium text-ink-primary tabular-nums">
                {result.correct_count} of {result.total_questions} correct ({result.accuracy_pct}%)
              </div>
              <p className="text-[14px] text-ink-secondary">
                Your Gap Report and Adaptive Revision Plan have updated automatically from these results.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <SecondaryButton onClick={() => onNavigate("plan")}>View revision plan</SecondaryButton>
              <PrimaryButton onClick={() => onNavigate("gap-report")}>Open gap report</PrimaryButton>
            </div>
          </div>

          <div className="space-y-3">
            {result.evaluated.map((item, idx) => (
              <div key={item.question_id} className="card-surface rounded-[12px] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {item.is_correct ? (
                      <CheckCircle2 size={16} strokeWidth={1.5} className="text-diag-strong" />
                    ) : (
                      <XCircle size={16} strokeWidth={1.5} className="text-diag-weak" />
                    )}
                    <span className="text-[14px] font-medium text-ink-primary">
                      Q{idx + 1} · {item.topic_name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CitationTag
                      citation={item.citation}
                      onClick={() => onExplainTopic(item.topic_name)}
                    />
                  </div>
                </div>

                <p className="text-[14px] text-ink-primary">{item.question}</p>
                <div className="text-[13px] text-ink-secondary bg-paper-raised rounded-[8px] p-3.5 space-y-1 hairline">
                  <div>
                    <span className="font-medium text-ink-primary">Your answer: </span>
                    <span>{item.student_answer || "(Left blank)"}</span>
                  </div>
                  <div>
                    <span className="font-medium text-ink-primary">Evaluation: </span>
                    <span>{item.feedback}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
