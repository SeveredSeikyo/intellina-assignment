"""PDF/text ingestion, overlapping chunking, and Gemini-powered syllabus/past-paper mapping."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import numpy as np
import pymupdf
from sqlalchemy.orm import Session

from backend.database import UPLOAD_DIR, Document, Topic
from backend.rag_engine import (
    call_gemini_json,
    embed_texts,
    get_chunks_by_doc_type,
    index_document_chunks,
)


def _detect_heading(text: str, fallback: str = "General") -> str:
    """Pick the most likely section heading from the top of a page/chunk."""
    for line in text.splitlines()[:6]:
        stripped = line.strip()
        if 3 <= len(stripped) <= 80 and not stripped.endswith("."):
            if (
                stripped.startswith("#")
                or stripped.lower().startswith(("chapter", "unit", "module", "section", "topic"))
                or re.match(r"^\d+(\.\d+)?\s+[A-Z]", stripped)
                or stripped.istitle()
            ):
                return stripped.lstrip("# ").strip()
    return fallback


def extract_chunks_with_metadata(
    file_path: Path,
    filename: str,
    doc_type: str,
) -> tuple[list[dict[str, Any]], int]:
    """Extract text page-by-page from PDF or text files and chunk cleanly with overlap."""
    suffix = file_path.suffix.lower()
    pages: list[tuple[int, str]] = []

    if suffix == ".pdf":
        doc = pymupdf.open(str(file_path))
        for page_idx in range(len(doc)):
            txt = doc[page_idx].get_text("text").strip()
            if txt:
                pages.append((page_idx + 1, txt))
        page_count = max(1, len(doc))
        doc.close()
    else:
        raw_text = file_path.read_text(encoding="utf-8", errors="replace").strip()
        if "\f" in raw_text:
            sections = [s.strip() for s in raw_text.split("\f") if s.strip()]
        elif re.search(r"(?m)^---\s*Page\s+\d+\s*---$", raw_text):
            sections = [
                s.strip()
                for s in re.split(r"(?m)^---\s*Page\s+\d+\s*---$", raw_text)
                if s.strip()
            ]
        else:
            paragraphs = raw_text.split("\n\n")
            sections = []
            buf = ""
            for p in paragraphs:
                if len(buf) + len(p) > 1400 and buf:
                    sections.append(buf.strip())
                    buf = p
                else:
                    buf = f"{buf}\n\n{p}" if buf else p
            if buf.strip():
                sections.append(buf.strip())

        for idx, sec in enumerate(sections, start=1):
            pages.append((idx, sec))
        page_count = max(1, len(pages))

    chunks: list[dict[str, Any]] = []
    step = 500
    chunk_size = 650

    for page_num, page_text in pages:
        heading = _detect_heading(page_text, fallback=f"Page {page_num}")
        if len(page_text) <= chunk_size:
            chunks.append(
                {
                    "text": page_text,
                    "metadata": {
                        "filename": filename,
                        "doc_type": doc_type,
                        "page": page_num,
                        "section_heading": heading,
                    },
                }
            )
            continue

        i = 0
        while i < len(page_text):
            end = min(len(page_text), i + chunk_size)
            if end < len(page_text):
                nl = page_text.rfind("\n", i + step // 2, end)
                sp = page_text.rfind(" ", i + step // 2, end)
                if nl > i + 100:
                    end = nl
                elif sp > i + 100:
                    end = sp
            chunk_text = page_text[i:end].strip()
            if len(chunk_text) >= 40 or not chunks:
                chunk_heading = _detect_heading(chunk_text, fallback=heading)
                chunks.append(
                    {
                        "text": chunk_text,
                        "metadata": {
                            "filename": filename,
                            "doc_type": doc_type,
                            "page": page_num,
                            "section_heading": chunk_heading,
                        },
                    }
                )
            if end >= len(page_text):
                break
            next_start = max(i + 1, end - 120)
            ws = page_text.find(" ", next_start, end)
            i = ws + 1 if ws != -1 else next_start

    return chunks, page_count


def ingest_uploaded_file(
    db: Session,
    user_id: int,
    filename: str,
    doc_type: str,
    content_bytes: bytes,
) -> Document:
    """Save raw file, extract overlapping chunks, index in ChromaDB, and record in SQLite."""
    user_dir = UPLOAD_DIR / f"user_{user_id}"
    user_dir.mkdir(parents=True, exist_ok=True)
    safe_name = Path(filename).name
    dest_path = user_dir / safe_name
    dest_path.write_bytes(content_bytes)

    chunks, page_count = extract_chunks_with_metadata(dest_path, safe_name, doc_type)

    existing = (
        db.query(Document)
        .filter(
            Document.user_id == user_id,
            Document.filename == safe_name,
            Document.doc_type == doc_type,
        )
        .first()
    )
    if existing:
        existing.page_count = page_count
        existing.chunk_count = len(chunks)
        existing.file_path = str(dest_path)
        db.commit()
        db.refresh(existing)
        doc_record = existing
    else:
        doc_record = Document(
            user_id=user_id,
            filename=safe_name,
            doc_type=doc_type,
            file_path=str(dest_path),
            page_count=page_count,
            chunk_count=len(chunks),
        )
        db.add(doc_record)
        db.commit()
        db.refresh(doc_record)

    index_document_chunks(user_id=user_id, doc_id=doc_record.id, chunks=chunks)
    return doc_record


def _extract_topics_from_chunks(chunks: list[dict[str, Any]], source_kind: str) -> list[dict[str, Any]]:
    """Extract hierarchical syllabus topics and subtopics via Gemini."""
    if not chunks:
        return []

    combined = "\n\n".join([f"[{c['citation']}]\n{c['content']}" for c in chunks])
    prompt = f"""Extract the hierarchical topics and subtopics from the {source_kind} text below.
Return a JSON array of objects with keys:
- name (concise topic title, 2 to 8 words)
- parent_topic (module, unit, or chapter title)
- subtopics (array of 2 to 5 concise subtopic strings)
- source_citation (exact citation string from brackets, e.g. "{chunks[0]['citation']}")

Text:
{combined[:14000]}"""

    parsed = call_gemini_json(prompt, temperature=0.1)
    if not isinstance(parsed, list):
        return []

    cleaned: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in parsed:
        name = str(row.get("name", "")).strip()
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        cleaned.append(
            {
                "name": name,
                "parent_topic": str(row.get("parent_topic", "Core Syllabus")).strip() or "Core Syllabus",
                "subtopics": [str(s).strip() for s in row.get("subtopics", []) if str(s).strip()],
                "source_citation": str(row.get("source_citation", chunks[0]["citation"])).strip(),
            }
        )
    return cleaned


def _extract_past_questions(past_chunks: list[dict[str, Any]]) -> list[str]:
    """Extract individual exam questions from past paper chunks via Gemini."""
    if not past_chunks:
        return []

    combined = "\n\n".join([f"[{c['citation']}]\n{c['content']}" for c in past_chunks])
    prompt = f"""Extract every individual exam question from the past paper text below.
Return a JSON array of strings, each containing one complete question without its number prefix.

Past paper text:
{combined[:14000]}"""

    parsed = call_gemini_json(prompt, temperature=0.1)
    if not isinstance(parsed, list):
        return []
    return [str(q).strip() for q in parsed if len(str(q).strip()) >= 10]


def _cosine_sim(a: np.ndarray, b: np.ndarray) -> float:
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    return float(np.dot(a, b) / denom) if denom > 0 else 0.0


def build_topic_map_and_weightage(db: Session, user_id: int) -> list[Topic]:
    """Build syllabus topic tree and link past paper questions using Gemini vector similarity."""
    syllabus_chunks = get_chunks_by_doc_type(user_id, "syllabus")
    if syllabus_chunks:
        extracted = _extract_topics_from_chunks(syllabus_chunks, "syllabus")
    else:
        note_chunks = get_chunks_by_doc_type(user_id, "notes")
        extracted = _extract_topics_from_chunks(note_chunks, "study notes") if note_chunks else []

    if not extracted:
        existing_docs = db.query(Document).filter(Document.user_id == user_id).count()
        if existing_docs == 0:
            db.query(Topic).filter(Topic.user_id == user_id).delete()
            db.commit()
        return db.query(Topic).filter(Topic.user_id == user_id).order_by(Topic.exam_weightage.desc()).all()

    past_chunks = get_chunks_by_doc_type(user_id, "past_paper")
    past_questions = _extract_past_questions(past_chunks) if past_chunks else []

    freq_map: dict[str, int] = {t["name"]: 0 for t in extracted}
    if past_questions:
        topic_texts = [
            f"{t['name']}. {t['parent_topic']}. {' '.join(t['subtopics'])}" for t in extracted
        ]
        topic_vecs = [np.array(v, dtype=np.float32) for v in embed_texts(topic_texts)]
        question_vecs = [np.array(v, dtype=np.float32) for v in embed_texts(past_questions)]

        for q_vec in question_vecs:
            best_idx = -1
            best_sim = -1.0
            for idx, t_vec in enumerate(topic_vecs):
                sim = _cosine_sim(q_vec, t_vec)
                if sim > best_sim:
                    best_sim = sim
                    best_idx = idx
            if best_idx >= 0 and best_sim >= 0.40:
                t_name = extracted[best_idx]["name"]
                freq_map[t_name] = freq_map.get(t_name, 0) + 1

    existing_topics = {
        t.name.lower(): t
        for t in db.query(Topic).filter(Topic.user_id == user_id).all()
    }
    extracted_names = {t["name"].lower() for t in extracted}

    for key, old_row in list(existing_topics.items()):
        if key not in extracted_names:
            db.delete(old_row)

    saved_topics: list[Topic] = []
    max_freq = max(freq_map.values(), default=1) or 1
    for item in extracted:
        freq = freq_map.get(item["name"], 0)
        weightage = round(1.0 + (freq / max_freq) * 1.5, 2) if freq > 0 else 1.0
        key = item["name"].lower()
        if key in existing_topics:
            row = existing_topics[key]
            row.parent_topic = item["parent_topic"]
            row.subtopics_json = json.dumps(item["subtopics"])
            row.past_paper_frequency = freq
            row.exam_weightage = weightage
            row.source_citation = item["source_citation"]
        else:
            row = Topic(
                user_id=user_id,
                name=item["name"],
                parent_topic=item["parent_topic"],
                subtopics_json=json.dumps(item["subtopics"]),
                past_paper_frequency=freq,
                exam_weightage=weightage,
                source_citation=item["source_citation"],
            )
            db.add(row)
        saved_topics.append(row)

    db.commit()
    for row in saved_topics:
        db.refresh(row)

    return (
        db.query(Topic)
        .filter(Topic.user_id == user_id)
        .order_by(Topic.past_paper_frequency.desc(), Topic.id.asc())
        .all()
    )
