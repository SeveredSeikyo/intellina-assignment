import React, { useMemo, useState } from "react";
import { FileUp, Layers, RefreshCw, Trash2 } from "lucide-react";
import { api } from "../api";
import {
  CitationTag,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
} from "../components/ui";

const DOC_TYPE_LABELS = {
  syllabus: "Syllabus",
  notes: "Study material",
  past_paper: "Past exam paper",
};

export default function Upload({
  documents,
  topics,
  onDataChanged,
  onExplainTopic,
}) {
  const [docType, setDocType] = useState("notes");
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  const groupedTopics = useMemo(() => {
    const groups = {};
    for (const t of topics || []) {
      const key = t.parent_topic || "Core syllabus";
      if (!groups[key]) groups[key] = [];
      groups[key].push(t);
    }
    return Object.entries(groups);
  }, [topics]);

  const maxFreq = useMemo(
    () => Math.max(1, ...(topics || []).map((t) => t.past_paper_frequency || 0)),
    [topics]
  );

  async function handleUpload(e) {
    e.preventDefault();
    if (!file) {
      setError("Choose a PDF, TXT, or MD file before uploading.");
      return;
    }
    setError("");
    setStatusMsg("");
    setUploading(true);
    try {
      const doc = await api.uploadDocument(docType, file);
      setStatusMsg(
        `Indexed ${doc.filename} (${doc.page_count} pages, ${doc.chunk_count} chunks) and updated the syllabus map.`
      );
      setFile(null);
      await onDataChanged();
    } catch (err) {
      setError(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(docId) {
    setError("");
    setStatusMsg("");
    try {
      await api.deleteDocument(docId);
      await onDataChanged();
    } catch (err) {
      setError(err.message || "Failed to delete document");
    }
  }

  async function handleRebuild() {
    setError("");
    setRebuilding(true);
    try {
      await api.rebuildTopics();
      setStatusMsg("Rebuilt hierarchical topic map and past-paper exam weightage.");
      await onDataChanged();
    } catch (err) {
      setError(err.message || "Rebuild failed");
    } finally {
      setRebuilding(false);
    }
  }

  return (
    <div className="space-y-6 gf-enter">
      <PageHeader
        title="Topic Map & Materials"
        subtitle="Upload syllabus outlines, notes, and past papers to index chunks and measure exam weightage"
        actions={
          <SecondaryButton onClick={handleRebuild} disabled={rebuilding || documents.length === 0}>
            <RefreshCw size={15} strokeWidth={1.5} className="text-ink-muted" />
            <span>{rebuilding ? "Rebuilding..." : "Rebuild topic map"}</span>
          </SecondaryButton>
        }
      />

      {error && (
        <div className="rounded-[8px] px-4 py-3 bg-[#b9382e]/[0.08] text-diag-weak text-[14px] hairline">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-[8px] px-4 py-3 bg-[#1f7a4c]/[0.08] text-diag-strong text-[14px] hairline">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-6">
          <form onSubmit={handleUpload} className="card-surface rounded-[14px] p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <FileUp size={16} strokeWidth={1.5} className="text-ink-muted" />
              <h2 className="text-[16px] font-medium text-ink-primary">Upload study material</h2>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[13px] font-medium text-ink-secondary">
                Material category
              </label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full h-10 px-3 rounded-[8px] bg-paper-bg text-ink-primary text-[14px] hairline focus:outline-none focus:ring-2 focus:ring-ink-accent/30"
              >
                <option value="syllabus">Syllabus outline</option>
                <option value="notes">Textbook chapters / notes</option>
                <option value="past_paper">Past exam paper</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[13px] font-medium text-ink-secondary">
                File (PDF, TXT, or MD)
              </label>
              <input
                type="file"
                accept=".pdf,.txt,.md"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="w-full text-[13px] text-ink-secondary file:mr-3 file:h-8 file:px-3 file:rounded-[6px] file:border-0 file:bg-paper-raised file:text-ink-primary file:text-[13px] file:font-medium hover:file:bg-paper-hover"
              />
            </div>

            <PrimaryButton type="submit" disabled={uploading} className="w-full h-10">
              {uploading ? "Extracting & indexing chunks..." : "Upload and index"}
            </PrimaryButton>
          </form>

          <section className="card-surface rounded-[14px] overflow-hidden">
            <div className="px-5 py-4 hairline-b flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-ink-primary">Indexed files</h2>
              <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                {documents.length} files
              </span>
            </div>

            <div className="divide-y divide-[rgba(31,27,22,0.09)]">
              {documents.map((doc) => (
                <div key={doc.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[14px] font-medium text-ink-primary truncate">
                      {doc.filename}
                    </div>
                    <div className="font-mono text-[12px] text-ink-muted tabular-nums">
                      {DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type} · {doc.page_count}p · {doc.chunk_count} chunks
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(doc.id)}
                    aria-label={`Delete ${doc.filename}`}
                    className="w-8 h-8 rounded-[6px] flex items-center justify-center text-ink-muted hover:text-diag-weak hover:bg-[#b9382e]/[0.08] transition-colors duration-150 shrink-0"
                  >
                    <Trash2 size={15} strokeWidth={1.5} />
                  </button>
                </div>
              ))}
              {documents.length === 0 && (
                <div className="p-5 text-[14px] text-ink-secondary">
                  No documents uploaded yet.
                </div>
              )}
            </div>
          </section>
        </div>

        <section className="lg:col-span-7 card-surface rounded-[14px] overflow-hidden">
          <div className="px-6 py-4 hairline-b flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Layers size={16} strokeWidth={1.5} className="text-ink-muted" />
              <h2 className="text-[16px] font-medium text-ink-primary">
                Syllabus topic tree & exam weightage
              </h2>
            </div>
            <span className="font-mono text-[12px] text-ink-muted tabular-nums">
              {topics.length} topics
            </span>
          </div>

          <div className="divide-y divide-[rgba(31,27,22,0.09)]">
            {groupedTopics.map(([unitName, unitTopics]) => (
              <div key={unitName} className="p-6 space-y-4">
                <div className="text-[13px] font-medium text-ink-secondary">{unitName}</div>

                <div className="space-y-3">
                  {unitTopics.map((t) => {
                    const barPct = Math.round(((t.past_paper_frequency || 0) / maxFreq) * 100);
                    return (
                      <div
                        key={t.id}
                        className="rounded-[10px] p-4 bg-paper-bg hairline space-y-2.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                          <h3 className="text-[15px] font-medium text-ink-primary">{t.name}</h3>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-mono text-[12px] text-ink-secondary tabular-nums">
                              {t.past_paper_frequency} past-paper hits
                            </span>
                            <span className="font-mono text-[12px] text-ink-accent tabular-nums">
                              {t.exam_weightage.toFixed(1)}x weight
                            </span>
                          </div>
                        </div>

                        <div className="h-1.5 w-full rounded-[4px] bg-paper-raised overflow-hidden">
                          <div
                            className="h-full rounded-[4px] bg-ink-accent"
                            style={{ width: `${Math.max(8, barPct)}%` }}
                          />
                        </div>

                        {t.subtopics?.length > 0 && (
                          <ul className="space-y-1 text-[13px] text-ink-secondary pt-1">
                            {t.subtopics.map((sub, i) => (
                              <li key={i} className="flex items-start gap-2">
                                <span className="font-mono text-ink-muted">-</span>
                                <span>{sub}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div className="pt-1 flex items-center justify-between gap-2">
                          <CitationTag
                            citation={t.source_citation}
                            onClick={() => onExplainTopic(t.name)}
                          />
                          <button
                            type="button"
                            onClick={() => onExplainTopic(t.name)}
                            className="text-[13px] font-medium text-ink-accent hover:underline"
                          >
                            Explain from notes
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {groupedTopics.length === 0 && (
              <div className="p-8 text-[14px] text-ink-secondary">
                Upload a syllabus document to automatically build the hierarchical topic map.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
