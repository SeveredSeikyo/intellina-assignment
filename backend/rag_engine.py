"""Separated Retrieval (ChromaDB + Gemini Embeddings) and Constrained Generation (Gemini).

Architecture guarantee:
- Stage A (Retrieval): Deterministic vector search in ChromaDB using Gemini embeddings,
  filtered strictly by user_id and doc_type. Never calls a generative LLM.
- Stage B (Generation): Consumes ONLY Stage A retrieved passages and explicit metadata.
  Requires a valid GEMINI_API_KEY; never fabricates answers without grounded context.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from typing import Any, Optional

import chromadb
from chromadb.api.types import Documents, EmbeddingFunction, Embeddings
from google import genai
from google.genai import types

from backend.database import CHROMA_DIR


class GeminiConfigError(RuntimeError):
    """Raised when GEMINI_API_KEY is missing or the Gemini API cannot complete."""


def _get_gemini_client() -> genai.Client:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise GeminiConfigError(
            "GEMINI_API_KEY is not configured. Add a valid key to .env or environment variables."
        )
    return genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=20000))


def _get_gen_model() -> str:
    return os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite").strip() or "gemini-3.1-flash-lite"


def _get_embed_model() -> str:
    return os.getenv("GEMINI_EMBED_MODEL", "gemini-embedding-001").strip() or "gemini-embedding-001"


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Embed text batches using Gemini's embedding model."""
    if not texts:
        return []
    client = _get_gemini_client()
    model = _get_embed_model()
    vectors: list[list[float]] = []
    batch_size = 32
    try:
        for i in range(0, len(texts), batch_size):
            batch = texts[i : i + batch_size]
            res = client.models.embed_content(model=model, contents=batch)
            for emb in res.embeddings:
                vectors.append(list(emb.values))
        return vectors
    except Exception as exc:
        raise GeminiConfigError(f"Gemini embedding request failed: {exc}") from exc


class GeminiStudyEmbedding(EmbeddingFunction):
    """ChromaDB embedding function backed strictly by Gemini embeddings."""

    def __init__(self) -> None:
        self._model = _get_embed_model()

    @staticmethod
    def name() -> str:
        return "gemini_study_embedding_v1"

    def get_config(self) -> dict[str, Any]:
        return {"model": self._model}

    @classmethod
    def build_from_config(cls, config: dict[str, Any]) -> "GeminiStudyEmbedding":
        return cls()

    def __call__(self, input: Documents) -> Embeddings:
        return embed_texts(list(input))


_chroma_client = chromadb.PersistentClient(path=str(CHROMA_DIR))
_embedding_fn = GeminiStudyEmbedding()
_collection = _chroma_client.get_or_create_collection(
    name="student_materials_gemini",
    embedding_function=_embedding_fn,
    metadata={"hnsw:space": "cosine"},
)


def index_document_chunks(user_id: int, doc_id: int, chunks: list[dict[str, Any]]) -> int:
    """Store extracted chunks and citation metadata in ChromaDB with Gemini vectors."""
    if not chunks:
        return 0

    ids: list[str] = []
    documents: list[str] = []
    metadatas: list[dict[str, Any]] = []
    for idx, chunk in enumerate(chunks):
        meta = dict(chunk["metadata"])
        meta["user_id"] = int(user_id)
        meta["doc_id"] = int(doc_id)
        digest = hashlib.md5(chunk["text"][:64].encode("utf-8")).hexdigest()[:8]
        ids.append(f"u{user_id}_d{doc_id}_c{idx}_{digest}")
        documents.append(chunk["text"])
        metadatas.append(meta)

    _collection.upsert(ids=ids, documents=documents, metadatas=metadatas)
    return len(ids)


def delete_document_chunks(user_id: int, doc_id: int) -> None:
    """Remove all vector chunks belonging to a deleted document."""
    _collection.delete(where={"$and": [{"user_id": int(user_id)}, {"doc_id": int(doc_id)}]})


# ---------------------------------------------------------------------------
# STAGE 1: RETRIEVAL ONLY (Deterministic Vector Search — No Generative LLM)
# ---------------------------------------------------------------------------

def retrieve_topic_context(
    user_id: int,
    query_text: str,
    top_k: int = 4,
    doc_type: Optional[str] = "notes",
) -> list[dict[str, Any]]:
    """Stage A: Query ChromaDB strictly filtered by user_id and doc_type."""
    filters: list[dict[str, Any]] = [{"user_id": int(user_id)}]
    if doc_type:
        filters.append({"doc_type": doc_type})

    where_clause: dict[str, Any] = filters[0] if len(filters) == 1 else {"$and": filters}

    existing = _collection.get(where=where_clause, include=["metadatas"])
    available_count = len(existing.get("ids", []))
    if available_count == 0:
        return []

    n_results = min(top_k, available_count)
    results = _collection.query(
        query_texts=[query_text],
        n_results=n_results,
        where=where_clause,
        include=["documents", "metadatas", "distances"],
    )

    docs = results.get("documents", [[]])[0]
    metas = results.get("metadatas", [[]])[0]
    dists = results.get("distances", [[]])[0]

    retrieved_blocks: list[dict[str, Any]] = []
    for doc, meta, dist in zip(docs, metas, dists):
        cosine_sim = max(0.0, min(1.0, 1.0 - float(dist)))
        filename = str(meta.get("filename", "Material"))
        page = int(meta.get("page", 1))
        section_heading = str(meta.get("section_heading", "General"))
        retrieved_blocks.append(
            {
                "content": doc,
                "filename": filename,
                "page": page,
                "section_heading": section_heading,
                "doc_type": str(meta.get("doc_type", "notes")),
                "citation": f"{filename}, Page {page}",
                "relevance": round(cosine_sim, 3),
            }
        )

    retrieved_blocks.sort(key=lambda b: b["relevance"], reverse=True)
    return retrieved_blocks


def get_chunks_by_doc_type(user_id: int, doc_type: str) -> list[dict[str, Any]]:
    """Fetch all indexed chunks of a given doc_type for syllabus/past-paper mapping."""
    res = _collection.get(
        where={"$and": [{"user_id": int(user_id)}, {"doc_type": doc_type}]},
        include=["documents", "metadatas"],
    )
    items: list[dict[str, Any]] = []
    for doc, meta in zip(res.get("documents", []), res.get("metadatas", [])):
        items.append(
            {
                "content": doc,
                "filename": str(meta.get("filename", "")),
                "page": int(meta.get("page", 1)),
                "section_heading": str(meta.get("section_heading", "")),
                "citation": f"{meta.get('filename', '')}, Page {meta.get('page', 1)}",
            }
        )
    items.sort(key=lambda x: (x["filename"], x["page"]))
    return items


# ---------------------------------------------------------------------------
# STAGE 2: GROUNDED GENERATION (Strictly consumes Stage 1 output via Gemini)
# ---------------------------------------------------------------------------

def call_gemini_json(prompt: str, temperature: float = 0.15) -> Any:
    """Invoke Gemini in structured JSON mode with live model failover on transient 503/504."""
    client = _get_gemini_client()
    primary = _get_gen_model()
    candidates = []
    for m in (primary, "gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.8-flash"):
        if m and m not in candidates:
            candidates.append(m)

    last_exc: Exception | None = None
    for model in candidates:
        # gemini-3.5-flash-lite rejects thinking_config with 400 INVALID_ARGUMENT
        use_thinking_zero = "3.5-flash-lite" not in model
        for attempt_thinking in ([True, False] if use_thinking_zero else [False]):
            try:
                cfg_kwargs: dict[str, Any] = {
                    "temperature": temperature,
                    "response_mime_type": "application/json",
                }
                if attempt_thinking:
                    cfg_kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=0)

                response = client.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=types.GenerateContentConfig(**cfg_kwargs),
                )
                raw = (response.text or "").strip()
                if raw.startswith("```"):
                    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.S)
                return json.loads(raw)
            except Exception as exc:
                last_exc = exc
                msg = str(exc)
                if attempt_thinking and ("400" in msg or "INVALID_ARGUMENT" in msg):
                    continue
                if any(code in msg for code in ("503", "504", "429", "UNAVAILABLE", "DEADLINE_EXCEEDED")):
                    break
                raise GeminiConfigError(f"Gemini generation failed: {exc}") from exc

    raise GeminiConfigError(f"Gemini generation failed across live models: {last_exc}") from last_exc


def get_rag_architecture_spec() -> dict[str, Any]:
    """Return a transparent explanation of how Retrieval and Generation are separated."""
    return {
        "generation_mode": f"gemini ({_get_gen_model()} + {_get_embed_model()})",
        "stages": [
            {
                "stage": "Stage A — Retrieval (Deterministic)",
                "module": "backend/rag_engine.py :: retrieve_topic_context()",
                "behavior": (
                    "Queries ChromaDB vector store using Gemini embeddings, filtered strictly by "
                    "user_id and doc_type='notes'. Returns top-k passages with filename, page number, "
                    "and section heading metadata. Zero generative LLM calls occur in this stage."
                ),
            },
            {
                "stage": "Stage B — Generation (Constrained)",
                "module": "backend/rag_engine.py :: generate_grounded_*()",
                "behavior": (
                    "Receives only the retrieved chunks from Stage A. Gemini prompts enforce strict "
                    "context grounding, exact filename/page citations, and explicit refusal when the "
                    "retrieved passages do not cover the student's question."
                ),
            },
        ],
        "citation_format": "<filename>, Page <page_number>",
    }


def build_grounded_quiz_prompt(topic_name: str, retrieved_blocks: list[dict[str, Any]], count: int) -> str:
    """Build the strict Stage B prompt for grounded quiz generation."""
    context_str = "\n\n".join(
        [f"[Source: {b['citation']} | Section: {b['section_heading']}]\n{b['content']}" for b in retrieved_blocks]
    )
    return f"""You are a diagnostic exam generator. Create {count} conceptual diagnostic questions on "{topic_name}".

STRICT RULES:
1. Base every question, option, correct answer, and explanation ONLY on the Context provided below. Do not use outside knowledge.
2. Include the exact citation string from the Context headers (e.g., "{retrieved_blocks[0]['citation']}") for every question.
3. Mix multiple-choice ("mcq") and short-answer ("short_answer") when count >= 2 (at most 1 short_answer per 2 questions).
4. For "mcq", provide 4 clear, plausible options where exactly 1 matches "correct_answer" verbatim.
5. Return a valid JSON array where each object has keys:
   question_type ("mcq" or "short_answer"),
   question (string),
   options (array of 4 strings for "mcq", empty array [] for "short_answer"),
   correct_answer (string),
   key_concepts (array of 2 to 4 concise keywords),
   explanation (string citing the exact source),
   citation (string matching one of the [Source: ...] headers).

Context:
{context_str}"""


def generate_grounded_questions(
    topic_id: int,
    topic_name: str,
    retrieved_blocks: list[dict[str, Any]],
    count: int = 2,
    include_short_answer: bool = True,
) -> list[dict[str, Any]]:
    """Stage B: Generate grounded diagnostic questions from Stage A chunks using Gemini."""
    if not retrieved_blocks:
        return []

    prompt = build_grounded_quiz_prompt(topic_name, retrieved_blocks, count)
    parsed = call_gemini_json(prompt, temperature=0.2)
    if not isinstance(parsed, list) or not parsed:
        raise GeminiConfigError("Gemini returned an unexpected quiz structure.")

    valid_citations = {b["citation"]: b for b in retrieved_blocks}
    formatted: list[dict[str, Any]] = []

    for idx, item in enumerate(parsed[:count]):
        cite = str(item.get("citation", "")).strip()
        block = valid_citations.get(cite, retrieved_blocks[idx % len(retrieved_blocks)])

        qtype = str(item.get("question_type", "mcq")).strip()
        if not include_short_answer or qtype not in ("mcq", "short_answer"):
            qtype = "mcq"

        options = [str(o).strip() for o in item.get("options", []) if str(o).strip()] if qtype == "mcq" else []
        correct_ans = str(item.get("correct_answer", "")).strip()
        if qtype == "mcq" and options and correct_ans not in options:
            correct_ans = options[0]

        formatted.append(
            {
                "question_id": f"t{topic_id}_q{idx + 1}",
                "topic_id": topic_id,
                "topic_name": topic_name,
                "question_type": qtype,
                "question": str(item.get("question", "")).strip(),
                "options": options,
                "correct_answer": correct_ans,
                "key_concepts": [str(k).strip() for k in item.get("key_concepts", []) if str(k).strip()],
                "explanation": str(item.get("explanation", "")).strip(),
                "citation": block["citation"],
                "source_excerpt": block["content"],
            }
        )

    return formatted


def evaluate_answer_grounded(item: dict[str, Any]) -> dict[str, Any]:
    """Stage B: Evaluate student answer strictly against the retrieved source chunk."""
    student_ans = item["student_answer"].strip()
    correct_ans = item["correct_answer"].strip()
    qtype = item["question_type"]
    citation = item["citation"]

    if qtype == "mcq":
        is_correct = student_ans.lower() == correct_ans.lower() and bool(student_ans)
        score = 1.0 if is_correct else 0.0
        feedback = (
            f"Correct. {item['explanation']} ({citation})"
            if is_correct
            else f"Incorrect. Based on {citation}, the accurate answer is \"{correct_ans}\". {item['explanation']}"
        )
        return {"is_correct": is_correct, "score": score, "feedback": feedback}

    if not student_ans:
        return {
            "is_correct": False,
            "score": 0.0,
            "feedback": f"No answer submitted. Reference ({citation}): {correct_ans}",
        }

    prompt = f"""Evaluate the student's short answer using ONLY the Source Excerpt below.
Question: {item['question']}
Reference Answer: {correct_ans}
Student Answer: {student_ans}
Source Excerpt ({citation}): {item['source_excerpt']}

Return a JSON object with keys:
- is_correct (boolean: true if the student captures the core principle accurately)
- score (number from 0.0 to 1.0)
- feedback (1-2 clear sentences explaining why the answer is right or wrong, citing {citation})."""

    parsed = call_gemini_json(prompt, temperature=0.1)
    return {
        "is_correct": bool(parsed.get("is_correct", False)),
        "score": round(max(0.0, min(1.0, float(parsed.get("score", 0.0)))), 2),
        "feedback": str(parsed.get("feedback", "")).strip() or item["explanation"],
    }


def generate_gap_reason_grounded(
    topic_name: str,
    correct: int,
    total: int,
    missed_items: list[dict[str, Any]],
    citation: str,
    exam_frequency: int,
) -> str:
    """Stage B: Produce a clinical diagnostic reason summarizing quiz performance."""
    if total == 0:
        return (
            f"Not yet tested ({exam_frequency} past-paper hits). "
            f"Run a diagnostic quiz grounded in {citation or 'your uploaded notes'}."
        )

    if not missed_items:
        return f"Answered {correct}/{total} accurately across {citation or 'uploaded study notes'}."

    missed_summary = "\n".join(
        [
            f"- Question: {m['question']} | Student answered: {m.get('student_answer') or '(blank)'} | Reference ({m.get('citation', citation)}): {m['correct_answer']}"
            for m in missed_items[:4]
        ]
    )
    prompt = f"""Write a concise, 1-sentence medical-style study diagnosis for "{topic_name}".
Score: {correct} of {total} correct.
Missed questions:
{missed_summary}

Return JSON object: {{"reason": "<one concise sentence naming exact missed sub-concepts and citing the page>"}}"""

    parsed = call_gemini_json(prompt, temperature=0.1)
    reason = str(parsed.get("reason", "")).strip()
    if reason:
        return reason
    return f"Missed {total - correct} of {total} questions on {topic_name}; review {citation}."


def answer_tutor_question_grounded(
    user_id: int,
    question: str,
    topic_name: Optional[str] = None,
) -> dict[str, Any]:
    """Run strict Stage A retrieval + Stage B grounded explanation via Gemini."""
    search_query = f"{topic_name}: {question}" if topic_name else question
    blocks = retrieve_topic_context(user_id=user_id, query_text=search_query, top_k=4, doc_type="notes")

    if not blocks:
        return {
            "answer": (
                "No study notes are uploaded yet. Upload your textbook chapters or lecture notes "
                "under Materials & topics to receive grounded explanations."
            ),
            "grounded": False,
            "citations": [],
            "retrieval_count": 0,
            "generation_mode": get_rag_architecture_spec()["generation_mode"],
        }

    top_blocks = blocks[:3]
    context_str = "\n\n".join(
        [f"[Source: {b['citation']} | Section: {b['section_heading']}]\n{b['content']}" for b in top_blocks]
    )

    prompt = f"""You are a strictly grounded study tutor ("Explain this topic").
Answer the student's question using ONLY the Context provided below.

STRICT RULES:
1. Do NOT use outside knowledge, general facts, or assumptions not present in the Context.
2. If the Context does not directly cover or answer the student's question, set "covered" to false and explain briefly that the uploaded study materials do not cover it.
3. If covered, set "covered" to true, give a clear explanation grounded strictly in the Context, and cite sources inline as (Filename.pdf, Page N).

Student Question: {question}
{f"Focus Topic: {topic_name}" if topic_name else ""}

Context:
{context_str}

Return JSON object:
{{"covered": boolean, "answer": string}}"""

    parsed = call_gemini_json(prompt, temperature=0.15)
    covered = bool(parsed.get("covered", False))
    answer = str(parsed.get("answer", "")).strip()

    if not covered:
        return {
            "answer": answer
            or "Your uploaded study materials do not cover this question. Upload relevant notes to get a cited explanation.",
            "grounded": False,
            "citations": [],
            "retrieval_count": len(top_blocks),
            "generation_mode": get_rag_architecture_spec()["generation_mode"],
        }

    citations = [
        {
            "citation": b["citation"],
            "filename": b["filename"],
            "page": b["page"],
            "section_heading": b["section_heading"],
            "excerpt": b["content"][:280].strip() + ("..." if len(b["content"]) > 280 else ""),
            "relevance": b["relevance"],
        }
        for b in top_blocks
    ]

    return {
        "answer": answer,
        "grounded": True,
        "citations": citations,
        "retrieval_count": len(top_blocks),
        "generation_mode": get_rag_architecture_spec()["generation_mode"],
    }
