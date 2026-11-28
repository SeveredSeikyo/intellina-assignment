import React, { useEffect, useState } from "react";
import { Calendar, Clock, MessageSquareText, Play, RefreshCw } from "lucide-react";
import { api } from "../api";
import {
  CitationTag,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  StatusIndicator,
} from "../components/ui";

export default function RevisionPlan({
  plan,
  loading,
  onPlanUpdated,
  onStartQuiz,
  onExplainTopic,
}) {
  const [daysAvailable, setDaysAvailable] = useState(plan?.days_available || 5);
  const [hoursPerDay, setHoursPerDay] = useState(plan?.hours_per_day || 2);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (plan) {
      setDaysAvailable(plan.days_available);
      setHoursPerDay(plan.hours_per_day);
    }
  }, [plan]);

  async function handleRecalculate(e) {
    e.preventDefault();
    setError("");
    setUpdating(true);
    try {
      const updated = await api.updateRevisionPlan(Number(daysAvailable), Number(hoursPerDay));
      onPlanUpdated(updated);
    } catch (err) {
      setError(err.message || "Failed to update revision plan");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div className="space-y-6 gf-enter">
      <PageHeader
        title="Adaptive Revision Plan"
        subtitle="Prioritized by Priority = (1 - Accuracy) × Exam Weightage and updated after every quiz"
      />

      <form
        onSubmit={handleRecalculate}
        className="card-surface rounded-[12px] p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4"
      >
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[13px] font-medium text-ink-secondary">
              <Calendar size={14} strokeWidth={1.5} className="text-ink-muted" />
              <span>Days until exam</span>
            </label>
            <input
              type="number"
              min={1}
              max={30}
              value={daysAvailable}
              onChange={(e) => setDaysAvailable(e.target.value)}
              className="w-28 h-9 px-3 rounded-[8px] bg-paper-bg text-ink-primary font-mono text-[14px] tabular-nums hairline focus:outline-none focus:ring-2 focus:ring-ink-accent/30"
            />
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[13px] font-medium text-ink-secondary">
              <Clock size={14} strokeWidth={1.5} className="text-ink-muted" />
              <span>Hours per day</span>
            </label>
            <input
              type="number"
              step={0.5}
              min={0.5}
              max={12}
              value={hoursPerDay}
              onChange={(e) => setHoursPerDay(e.target.value)}
              className="w-28 h-9 px-3 rounded-[8px] bg-paper-bg text-ink-primary font-mono text-[14px] tabular-nums hairline focus:outline-none focus:ring-2 focus:ring-ink-accent/30"
            />
          </div>
        </div>

        <PrimaryButton type="submit" disabled={updating || loading}>
          <RefreshCw size={15} strokeWidth={1.5} />
          <span>{updating ? "Recalculating..." : "Rebuild schedule"}</span>
        </PrimaryButton>
      </form>

      {error && (
        <div className="rounded-[8px] px-4 py-3 bg-[#b9382e]/[0.08] text-diag-weak text-[14px] hairline">
          {error}
        </div>
      )}

      {plan?.summary && (
        <div className="rounded-[10px] px-4 py-3 bg-paper-raised text-[14px] text-ink-secondary hairline">
          {plan.summary}
        </div>
      )}

      <div className="space-y-4">
        {(plan?.days || []).map((day) => (
          <section key={day.day} className="card-surface rounded-[14px] overflow-hidden">
            <div className="px-6 py-4 hairline-b flex items-center justify-between gap-4 bg-paper-bg/40">
              <div className="flex items-center gap-3">
                <span className="font-mono text-[13px] font-medium text-ink-accent tabular-nums">
                  Day {day.day}
                </span>
                <h2 className="text-[15px] font-medium text-ink-primary">{day.label}</h2>
              </div>
              <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                {day.total_hours.toFixed(1)}h scheduled
              </span>
            </div>

            <div className="divide-y divide-[rgba(31,27,22,0.09)]">
              {day.blocks.map((block, bIdx) => (
                <div
                  key={`${day.day}_${bIdx}`}
                  className="px-6 py-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4"
                >
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <StatusIndicator status={block.status} showSurface />
                      <h3 className="text-[15px] font-medium text-ink-primary">
                        {block.topic_name}
                      </h3>
                      <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                        {block.duration_hours.toFixed(1)}h
                      </span>
                    </div>

                    <ul className="space-y-1 text-[13px] text-ink-secondary">
                      {block.action_steps.map((step, sIdx) => (
                        <li key={sIdx} className="flex items-start gap-2">
                          <span className="text-ink-muted font-mono text-[12px] mt-0.5">-</span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>

                    {block.citation && (
                      <div className="pt-1">
                        <CitationTag citation={block.citation} />
                      </div>
                    )}
                  </div>

                  {block.topic_id && (
                    <div className="flex items-center gap-2 shrink-0">
                      <SecondaryButton
                        type="button"
                        onClick={() => onExplainTopic(block.topic_name)}
                        className="h-8 px-3 text-[13px]"
                      >
                        <MessageSquareText size={14} strokeWidth={1.5} className="text-ink-muted" />
                        <span>Explain</span>
                      </SecondaryButton>
                      <SecondaryButton
                        type="button"
                        onClick={() => onStartQuiz([block.topic_id])}
                        className="h-8 px-3 text-[13px]"
                      >
                        <Play size={14} strokeWidth={1.5} className="text-ink-accent" />
                        <span>Re-test</span>
                      </SecondaryButton>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
