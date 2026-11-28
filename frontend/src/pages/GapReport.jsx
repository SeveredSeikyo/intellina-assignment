import React, { useMemo, useState } from "react";
import { ArrowRight, MessageSquareText, Play } from "lucide-react";
import {
  CitationTag,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  StatCard,
  StatusIndicator,
  getStatusBarClass,
} from "../components/ui";

export default function GapReport({ report, loading, onStartQuiz, onExplainTopic, onNavigate }) {
  const [filter, setFilter] = useState("All");

  const filteredTopics = useMemo(() => {
    const list = report?.topics || [];
    if (filter === "All") return list;
    return list.filter((t) => t.status === filter);
  }, [report, filter]);

  const weakIds = useMemo(
    () => (report?.topics || []).filter((t) => t.status !== "Strong" && t.topic_id).map((t) => t.topic_id),
    [report]
  );

  if (loading && !report) {
    return (
      <div className="space-y-6">
        <PageHeader title="Diagnostic Gap Report" subtitle="Loading topic mastery and exam weightage" />
        <div className="card-surface rounded-[12px] p-8 text-[14px] text-ink-secondary">
          Computing diagnostic gap report from saved quiz attempts...
        </div>
      </div>
    );
  }

  const topics = report?.topics || [];

  return (
    <div className="space-y-6 gf-enter">
      <PageHeader
        title="Diagnostic Gap Report"
        subtitle="Topics sorted by knowledge deficit and past-paper exam weightage"
        actions={
          <>
            <SecondaryButton onClick={() => onExplainTopic(topics[0]?.topic_name || null)}>
              <MessageSquareText size={16} strokeWidth={1.5} className="text-ink-secondary" />
              <span>Explain a topic</span>
            </SecondaryButton>
            <PrimaryButton
              onClick={() => onStartQuiz(weakIds.length ? weakIds : topics.map((t) => t.topic_id))}
              disabled={topics.length === 0}
            >
              <Play size={15} strokeWidth={1.5} />
              <span>{weakIds.length ? "Quiz weak & medium topics" : "Run diagnostic quiz"}</span>
            </PrimaryButton>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Overall accuracy"
          value={`${Number(report?.overall_accuracy_pct ?? 0).toFixed(1)}%`}
          detail={`${topics.length} syllabus topics`}
          tone="accent"
        />
        <StatCard
          label="Weak topics"
          value={report?.weak_count ?? 0}
          detail="Below 50% accuracy"
          tone="weak"
        />
        <StatCard
          label="Medium topics"
          value={report?.medium_count ?? 0}
          detail="50% to 79% accuracy"
        />
        <StatCard
          label="Strong topics"
          value={report?.strong_count ?? 0}
          detail="80% or higher"
          tone="strong"
        />
      </div>

      <section className="card-surface rounded-[16px] overflow-hidden">
        <div className="px-6 py-4 hairline-b flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-medium text-ink-primary">Topic diagnosis ledger</h2>
            <p className="text-[13px] text-ink-secondary">
              Priority combines missed accuracy with how often the topic appears in past exams
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-[8px] bg-paper-raised hairline">
            {["All", "Weak", "Medium", "Strong"].map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`h-7 px-3 rounded-[6px] text-[13px] font-medium transition-colors duration-150 ${
                  filter === tab
                    ? "bg-paper-card text-ink-primary shadow-[0_1px_2px_rgba(31,27,22,0.06)]"
                    : "text-ink-secondary hover:text-ink-primary"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {filteredTopics.length === 0 ? (
          <div className="p-8 space-y-3">
            <p className="text-[14px] text-ink-secondary">
              {topics.length === 0
                ? "No study materials indexed yet. Upload your syllabus, notes, and past papers to extract topics and generate a diagnostic quiz."
                : "No topics match this filter."}
            </p>
            {topics.length === 0 && onNavigate && (
              <PrimaryButton type="button" onClick={() => onNavigate("upload")}>
                Upload study materials
              </PrimaryButton>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[rgba(31,27,22,0.09)]">
            {filteredTopics.map((item) => (
              <div
                key={item.topic_name}
                className="px-6 py-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start hover:bg-paper-bg/50 transition-colors duration-150"
              >
                <div className="lg:col-span-4 space-y-2">
                  <div className="flex items-center gap-3">
                    <StatusIndicator status={item.status} showSurface />
                    <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                      Priority {item.priority_score.toFixed(2)}
                    </span>
                  </div>
                  <h3 className="text-[16px] font-medium text-ink-primary leading-snug">
                    {item.topic_name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[12px] text-ink-muted tabular-nums">
                    <span>{item.past_paper_frequency} past-paper hits</span>
                    <span>Weight {item.exam_weightage.toFixed(1)}x</span>
                  </div>
                </div>

                <div className="lg:col-span-5 space-y-2.5">
                  <p className="text-[14px] leading-5 text-ink-secondary">
                    {item.diagnostic_reason}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <CitationTag
                      citation={item.citation}
                      onClick={() => onExplainTopic(item.topic_name)}
                    />
                  </div>
                </div>

                <div className="lg:col-span-3 flex flex-col items-stretch lg:items-end justify-between gap-3">
                  <div className="w-full lg:max-w-[180px] space-y-1.5">
                    <div className="flex items-center justify-between font-mono text-[12px] tabular-nums">
                      <span className="text-ink-muted">
                        {item.total > 0 ? `${item.correct}/${item.total} correct` : "Unattempted"}
                      </span>
                      <span className="text-ink-primary font-medium">{Number(item.accuracy_pct).toFixed(1)}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-[4px] bg-paper-raised overflow-hidden">
                      <div
                        className={`h-full rounded-[4px] ${getStatusBarClass(item.status)}`}
                        style={{ width: `${Math.max(4, item.accuracy_pct)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onExplainTopic(item.topic_name)}
                      className="h-8 px-3 rounded-[6px] text-[13px] font-medium text-ink-secondary hover:text-ink-primary hover:bg-paper-raised transition-colors duration-150"
                    >
                      Explain
                    </button>
                    {item.topic_id && (
                      <button
                        type="button"
                        onClick={() => onStartQuiz([item.topic_id])}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-[6px] text-[13px] font-medium text-ink-accent bg-ink-accent/[0.08] hover:bg-ink-accent/[0.14] transition-colors duration-150"
                      >
                        <span>Drill</span>
                        <ArrowRight size={14} strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
