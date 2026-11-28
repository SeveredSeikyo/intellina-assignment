import React, { useMemo } from "react";
import { ShieldCheck } from "lucide-react";
import { PageHeader, StatCard, StatusIndicator } from "../components/ui";

export default function Dashboard({ progress, documents, ragSpec }) {
  const attempts = progress || [];

  const stats = useMemo(() => {
    const totalChunks = (documents || []).reduce((acc, d) => acc + (d.chunk_count || 0), 0);
    if (!attempts.length) {
      return { count: 0, latest: 0, delta: "0.0%", chunks: totalChunks };
    }
    const first = attempts[0].accuracy_pct;
    const latest = attempts[attempts.length - 1].accuracy_pct;
    const diff = (latest - first).toFixed(1);
    return {
      count: attempts.length,
      latest,
      delta: `${Number(diff) >= 0 ? "+" : ""}${diff}%`,
      chunks: totalChunks,
    };
  }, [attempts, documents]);

  // Compute topic trajectory across earliest vs latest attempt
  const topicTrajectories = useMemo(() => {
    if (!attempts.length) return [];
    const firstMap = {};
    const latestMap = {};
    for (const a of attempts) {
      for (const ts of a.topic_scores || []) {
        if (!(ts.topic_name in firstMap)) firstMap[ts.topic_name] = ts.accuracy_pct;
        latestMap[ts.topic_name] = { accuracy: ts.accuracy_pct, status: ts.status };
      }
    }
    return Object.entries(latestMap)
      .map(([name, cur]) => ({
        topic_name: name,
        first: firstMap[name] ?? cur.accuracy,
        latest: cur.accuracy,
        delta: Number((cur.accuracy - (firstMap[name] ?? cur.accuracy)).toFixed(1)),
        status: cur.status,
      }))
      .sort((a, b) => b.delta - a.delta);
  }, [attempts]);

  // SVG line chart dimensions
  const chartW = 680;
  const chartH = 270;
  const padL = 48;
  const padR = 48;
  const padT = 24;
  const padB = 40;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const points = attempts.map((a, idx) => {
    const x =
      attempts.length === 1
        ? padL + innerW / 2
        : padL + (idx / (attempts.length - 1)) * innerW;
    const y = padT + ((100 - Math.min(100, Math.max(0, a.accuracy_pct))) / 100) * innerH;
    return { x, y, attempt: a, idx };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(
          1
        )} L ${points[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : "";

  return (
    <div className="space-y-6 gf-enter">
      <PageHeader
        title="Progress & RAG Architecture"
        subtitle="Score progression across diagnostic attempts and strict retrieval-generation separation"
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Attempts completed"
          value={stats.count}
          detail="Saved in SQLite"
        />
        <StatCard
          label="Latest accuracy"
          value={`${Number(stats.latest).toFixed(1)}%`}
          detail="Most recent diagnostic"
          tone="accent"
        />
        <StatCard
          label="Improvement since attempt 1"
          value={stats.delta}
          detail="Across evaluated topics"
          tone={Number(stats.delta.replace("%", "")) >= 0 ? "strong" : "weak"}
        />
        <StatCard
          label="Indexed material chunks"
          value={stats.chunks}
          detail={`${documents.length} source files`}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-8 card-surface rounded-[16px] p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-medium text-ink-primary">
                Accuracy across attempts
              </h2>
              <p className="text-[13px] text-ink-secondary">
                Each point records one graded diagnostic quiz session
              </p>
            </div>
            <span className="font-mono text-[12px] text-ink-muted tabular-nums">
              {attempts.length} sessions
            </span>
          </div>

          {attempts.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-[14px] text-ink-secondary">
              Complete your first diagnostic quiz to record attempt history.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-[270px] min-w-[460px]"
                role="img"
                aria-label="Attempt accuracy line chart"
              >
                {[0, 25, 50, 75, 100].map((tick) => {
                  const y = padT + ((100 - tick) / 100) * innerH;
                  return (
                    <g key={tick}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={chartW - padR}
                        y2={y}
                        stroke="rgba(31, 27, 22, 0.09)"
                        strokeWidth="1"
                      />
                      <text
                        x={padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        fill="#7b7266"
                        fontSize="11"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                {areaPath && (
                  <path d={areaPath} fill="rgba(27, 77, 126, 0.07)" />
                )}

                {points.length > 1 && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke="#1b4d7e"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {points.map(({ x, y, attempt, idx }) => (
                  <g key={attempt.id}>
                    <circle
                      cx={x}
                      cy={y}
                      r="5"
                      fill="#fdfbf7"
                      stroke="#1b4d7e"
                      strokeWidth="2.25"
                    />
                    <text
                      x={x}
                      y={y - 11}
                      textAnchor="middle"
                      fill="#1f1b16"
                      fontSize="11.5"
                      fontWeight="500"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {Number(attempt.accuracy_pct).toFixed(1)}%
                    </text>
                    <text
                      x={x}
                      y={chartH - 12}
                      textAnchor="middle"
                      fill="#7b7266"
                      fontSize="11"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      Attempt {idx + 1}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          )}
        </section>

        <section className="lg:col-span-4 card-surface rounded-[16px] overflow-hidden flex flex-col">
          <div className="px-5 py-4 hairline-b">
            <h2 className="text-[15px] font-medium text-ink-primary">Topic trajectory</h2>
            <p className="text-[12px] text-ink-secondary">Attempt 1 vs latest accuracy</p>
          </div>
          <div className="divide-y divide-[rgba(31,27,22,0.09)] flex-1">
            {topicTrajectories.map((item) => (
              <div key={item.topic_name} className="px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="text-[13px] font-medium text-ink-primary truncate">
                    {item.topic_name}
                  </div>
                  <StatusIndicator status={item.status} />
                </div>
                <div className="text-right font-mono text-[12px] tabular-nums shrink-0 space-y-0.5">
                  <div className="text-ink-primary font-medium">
                    {Number(item.first).toFixed(1)}% → {Number(item.latest).toFixed(1)}%
                  </div>
                  <div
                    className={
                      item.delta > 0
                        ? "text-diag-strong"
                        : item.delta < 0
                        ? "text-diag-weak"
                        : "text-ink-muted"
                    }
                  >
                    {item.delta > 0 ? `+${item.delta.toFixed(1)}%` : `${item.delta.toFixed(1)}%`}
                  </div>
                </div>
              </div>
            ))}
            {topicTrajectories.length === 0 && (
              <div className="p-5 text-[13px] text-ink-secondary">
                No topic history recorded yet.
              </div>
            )}
          </div>
        </section>
      </div>

      {ragSpec && (
        <section className="card-surface rounded-[16px] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck size={17} strokeWidth={1.5} className="text-ink-accent" />
              <h2 className="text-[16px] font-medium text-ink-primary">
                Separated RAG architecture
              </h2>
            </div>
            <span className="font-mono text-[12px] text-ink-muted px-2.5 py-1 rounded-[4px] bg-paper-raised hairline">
              Mode: {ragSpec.generation_mode} · Citation: {ragSpec.citation_format}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ragSpec.stages?.map((st) => (
              <div key={st.stage} className="rounded-[10px] p-4 bg-paper-bg hairline space-y-1.5">
                <div className="text-[14px] font-medium text-ink-primary">{st.stage}</div>
                <div className="font-mono text-[12px] text-ink-accent">{st.module}</div>
                <p className="text-[13px] leading-5 text-ink-secondary">{st.behavior}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
