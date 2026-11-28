"""Pydantic request and response schemas for GapFinder AI."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterRequest(BaseModel):
    email: str
    name: str
    password: str


class UserOut(BaseModel):
    id: int
    email: str
    name: str
    role: str


class AuthResponse(BaseModel):
    token: str
    user: UserOut


class DocumentOut(BaseModel):
    id: int
    filename: str
    doc_type: str
    page_count: int
    chunk_count: int
    uploaded_at: str


class TopicOut(BaseModel):
    id: int
    name: str
    parent_topic: str
    subtopics: list[str]
    past_paper_frequency: int
    exam_weightage: float
    source_citation: str


class QuizGenerateRequest(BaseModel):
    topic_ids: Optional[list[int]] = None
    questions_per_topic: int = Field(default=2, ge=1, le=5)
    include_short_answer: bool = True


class QuizQuestion(BaseModel):
    question_id: str
    topic_id: int
    topic_name: str
    question_type: Literal["mcq", "short_answer"]
    question: str
    options: list[str] = Field(default_factory=list)
    correct_answer: str
    key_concepts: list[str] = Field(default_factory=list)
    explanation: str
    citation: str
    source_excerpt: str


class QuizAnswerItem(BaseModel):
    question_id: str
    topic_id: int
    topic_name: str
    question_type: Literal["mcq", "short_answer"]
    question: str
    student_answer: str
    correct_answer: str
    key_concepts: list[str] = Field(default_factory=list)
    explanation: str
    citation: str
    source_excerpt: str


class QuizSubmitRequest(BaseModel):
    title: str = "Diagnostic Assessment"
    answers: list[QuizAnswerItem]


class TopicGapItem(BaseModel):
    topic_id: Optional[int]
    topic_name: str
    correct: int
    total: int
    accuracy_pct: float
    status: Literal["Weak", "Medium", "Strong"]
    past_paper_frequency: int
    exam_weightage: float
    priority_score: float
    diagnostic_reason: str
    citation: str
    subtopics: list[str] = Field(default_factory=list)


class GapReportOut(BaseModel):
    generated_at: str
    overall_accuracy_pct: float
    weak_count: int
    medium_count: int
    strong_count: int
    topics: list[TopicGapItem]


class PlanGenerateRequest(BaseModel):
    days_available: int = Field(default=5, ge=1, le=30)
    hours_per_day: float = Field(default=2.0, ge=0.5, le=12.0)


class RevisionBlock(BaseModel):
    topic_id: Optional[int]
    topic_name: str
    status: Literal["Weak", "Medium", "Strong"]
    priority_score: float
    duration_hours: float
    focus_subtopics: list[str]
    action_steps: list[str]
    citation: str


class RevisionDay(BaseModel):
    day: int
    label: str
    total_hours: float
    blocks: list[RevisionBlock]


class RevisionPlanOut(BaseModel):
    id: int
    days_available: int
    hours_per_day: float
    updated_at: str
    summary: str
    days: list[RevisionDay]


class TutorAskRequest(BaseModel):
    question: str
    topic_name: Optional[str] = None


class CitationSnippet(BaseModel):
    citation: str
    filename: str
    page: int
    section_heading: str
    excerpt: str
    relevance: float


class TutorAskResponse(BaseModel):
    answer: str
    grounded: bool
    citations: list[CitationSnippet]
    retrieval_count: int
    generation_mode: str


class AttemptSummaryOut(BaseModel):
    id: int
    title: str
    total_questions: int
    correct_count: int
    accuracy_pct: float
    created_at: str
    topic_scores: list[dict]
