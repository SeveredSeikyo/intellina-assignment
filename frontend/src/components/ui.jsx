import React from "react";
import { BookOpen } from "lucide-react";

const STATUS_STYLES = {
  Weak: {
    dot: "bg-[#b9382e]",
    text: "text-[#b9382e]",
    bar: "bg-[#b9382e]",
    surface: "bg-[#b9382e]/[0.07]",
    label: "Weak",
  },
  Medium: {
    dot: "bg-[#ca8a04]",
    text: "text-[#9a6310]",
    bar: "bg-[#ca8a04]",
    surface: "bg-[#ca8a04]/[0.09]",
    label: "Medium",
  },
  Strong: {
    dot: "bg-[#16a34a]",
    text: "text-[#166534]",
    bar: "bg-[#1f7a4c]",
    surface: "bg-[#16a34a]/[0.08]",
    label: "Strong",
  },
};

export function StatusIndicator({ status, showSurface = false }) {
  const s = STATUS_STYLES[status] || STATUS_STYLES.Weak;
  return (
    <span
      className={`inline-flex items-center gap-2 text-[13px] leading-5 font-medium ${s.text} ${
        showSurface ? `px-2 py-0.5 rounded-[4px] ${s.surface}` : ""
      }`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${s.dot}`} aria-hidden="true" />
      <span>{s.label}</span>
    </span>
  );
}

export function getStatusBarClass(status) {
  return (STATUS_STYLES[status] || STATUS_STYLES.Weak).bar;
}

/**
 * Format "Physics_Notes.pdf, Page 3" as crisp signature citation ledger tag.
 */
export function CitationTag({ citation, onClick }) {
  if (!citation) return null;
  const formatted = citation.replace(", Page ", " · p. ");
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 font-mono text-[12px] leading-4 text-ink-secondary bg-paper-raised px-2 py-1 rounded-[4px] hairline ${
        onClick
          ? "hover:text-ink-primary hover:bg-paper-hover transition-colors duration-150 ease-unslop cursor-pointer"
          : ""
      }`}
    >
      <BookOpen size={13} strokeWidth={1.5} className="text-ink-muted shrink-0" />
      <span className="truncate max-w-[260px]">{formatted}</span>
    </Tag>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-6 hairline-b">
      <div className="space-y-1">
        <h1 className="font-display text-[30px] leading-[1.15] font-medium text-ink-primary tracking-[-0.015em]">
          {title}
        </h1>
        {subtitle && (
          <p className="text-[14px] leading-5 text-ink-secondary max-w-[60ch]">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}

export function StatCard({ label, value, detail, tone = "neutral" }) {
  const toneClass =
    tone === "accent"
      ? "text-ink-accent"
      : tone === "weak"
      ? "text-diag-weak"
      : tone === "strong"
      ? "text-diag-strong"
      : "text-ink-primary";

  return (
    <div className="card-surface rounded-[12px] p-5 flex flex-col justify-between gap-3">
      <span className="text-[13px] leading-5 text-ink-secondary">{label}</span>
      <div className={`text-[30px] leading-none font-medium tabular-nums ${toneClass}`}>
        {value}
      </div>
      {detail && (
        <span className="text-[12px] leading-4 text-ink-muted font-mono tabular-nums">
          {detail}
        </span>
      )}
    </div>
  );
}

export function PrimaryButton({ children, className = "", ...props }) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 h-9 px-4 rounded-[8px] bg-ink-accent text-[#fdfbf7] text-[14px] font-medium hover:bg-ink-accent-hover active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop disabled:opacity-50 disabled:pointer-events-none focus:outline-none focus:ring-2 focus:ring-ink-accent/40 ${className}`}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({ children, className = "", ...props }) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 h-9 px-4 rounded-[8px] bg-paper-card text-ink-primary text-[14px] font-medium hairline hover:bg-paper-raised active:scale-[0.98] transition-[background-color,transform] duration-150 ease-unslop disabled:opacity-50 disabled:pointer-events-none focus:outline-none focus:ring-2 focus:ring-ink-accent/30 ${className}`}
    >
      {children}
    </button>
  );
}
