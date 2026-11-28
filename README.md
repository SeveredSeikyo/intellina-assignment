# GapFinder AI

An AI-powered diagnostic study assistant built with FastAPI, SQLite, ChromaDB, Google Gemini (`gemini-3.1-flash-lite` + `gemini-embedding-001`), React, and Tailwind CSS.

## Separated RAG Architecture

Retrieval and Generation are strictly isolated in [rag_engine.py](backend/rag_engine.py):

1. **Stage A — Retrieval (`retrieve_topic_context`)**: Deterministic cosine similarity search in ChromaDB using Gemini embeddings, filtered strictly by `user_id` and `doc_type="notes"`. Zero generative LLM calls occur in Stage A.
2. **Stage B — Generation (`generate_grounded_questions`, `evaluate_answer_grounded`, `answer_tutor_question_grounded`)**: Consumes only the Stage A passages and enforces exact `<filename>, Page <page>` citations plus explicit refusal when uploaded material does not cover a question.

## Production Run (Single Server)

1. Configure `.env` with `GEMINI_API_KEY` (see `.env.example`).
2. Build the frontend bundle:
   ```powershell
   cd frontend
   npm ci
   npm run build
   ```
3. Start FastAPI (serves both `/api/*` and `frontend/dist`):
   ```powershell
   .\.venv\Scripts\uvicorn.exe backend.main:app --host 0.0.0.0 --port 8000
   ```

## Docker / Render Deployment

- **Docker:** `docker build -t gapfinder-ai . && docker run -p 8000:8000 --env-file .env gapfinder-ai`
- **Render:** Connect the repository using [render.yaml](render.yaml) and add `GEMINI_API_KEY` in environment variables.

## Test Login Account

A single empty student login account is bootstrapped on startup for testing (`student@demo.com` / `demo123`) with zero pre-seeded files or fake RAG data.
