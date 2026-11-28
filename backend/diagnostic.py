"""Diagnostic gap classification, quiz evaluation, and adaptive revision plan builder."""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy.orm import Session

from backend.database import QuizAttempt, RevisionPlan, Topic, TopicResult
from backend.rag_engine import (
    evaluate_answer_grounded,
    generate_gap_reason_grounded,
    generate_grounded_questions,
    retrieve_topic_context,
)


def classify_topic_gap(correct: int, total: int, exam_frequency: int) -> dict[str, Any]:
    """Classify topic into Weak, Medium, or Strong and compute urgency priority score."""
    accuracy = (correct / total) if total > 0 else 0.0

    if accuracy < 0.50:
        status = "Weak"
    elif accuracy < 0.80:
        status = "Medium"
    else:
        status = "Strong"

    # Priority = (1 - Accuracy) * Exam_Weightage (scaled by past-paper frequency)
    exam_weightage = round(1.0 + exam_frequency * 0.2, 2)
    priority_score = round((1.0 - accuracy) * exam_weightage, 2)

    return {
        "accuracy_pct": round(accuracy * 100, 1),
        "status": status,
        "exam_weightage": exam_weightage,
        "priority_score": priority_score,
    }


def generate_quiz_session(
    db: Session,
    user_id: int,
    topic_ids: Optional[list[int]] = None,
    questions_per_topic: int = 2,
    include_short_answer: bool = True,
) -> list[dict[str, Any]]:
    """Run Stage A retrieval per topic, then Stage B grounded question generation."""
    query = db.query(Topic).filter(Topic.user_id == user_id)
    if topic_ids:
        query = query.filter(Topic.id.in_(topic_ids))
    topics = query.order_by(Topic.past_paper_frequency.desc(), Topic.id.asc()).all()

    all_questions: list[dict[str, Any]] = []
    for topic in topics:
        retrieved = retrieve_topic_context(
            user_id=user_id,
            query_text=topic.name,
            top_k=4,
            doc_type="notes",
        )
        if not retrieved:
            # Fallback to syllabus chunks only if notes aren't uploaded for this topic yet
            retrieved = retrieve_topic_context(
                user_id=user_id,
                query_text=topic.name,
                top_k=3,
                doc_type="syllabus",
            )
        qs = generate_grounded_questions(
            topic_id=topic.id,
            topic_name=topic.name,
            retrieved_blocks=retrieved,
            count=questions_per_topic,
            include_short_answer=include_short_answer,
        )
        all_questions.extend(qs)

    return all_questions


def submit_and_evaluate_quiz(
    db: Session,
    user_id: int,
    title: str,
    answers: list[dict[str, Any]],
) -> dict[str, Any]:
    """Evaluate submitted answers, store QuizAttempt + TopicResults, and refresh RevisionPlan."""
    evaluated_items: list[dict[str, Any]] = []
    by_topic: dict[int, list[dict[str, Any]]] = defaultdict(list)

    for ans in answers:
        eval_res = evaluate_answer_grounded(ans)
        item_record = {
            **ans,
            "is_correct": eval_res["is_correct"],
            "score": eval_res["score"],
            "feedback": eval_res["feedback"],
        }
        evaluated_items.append(item_record)
        by_topic[int(ans["topic_id"])].append(item_record)

    total_q = len(evaluated_items)
    correct_q = sum(1 for item in evaluated_items if item["is_correct"])
    overall_acc = round((correct_q / total_q) * 100, 1) if total_q else 0.0

    attempt = QuizAttempt(
        user_id=user_id,
        title=title or "Diagnostic Assessment",
        total_questions=total_q,
        correct_count=correct_q,
        accuracy_pct=overall_acc,
        details_json=json.dumps(evaluated_items),
    )
    db.add(attempt)
    db.commit()
    db.refresh(attempt)

    topics_by_id = {
        t.id: t for t in db.query(Topic).filter(Topic.user_id == user_id).all()
    }

    for tid, items in by_topic.items():
        topic_obj = topics_by_id.get(tid)
        t_name = topic_obj.name if topic_obj else items[0]["topic_name"]
        freq = topic_obj.past_paper_frequency if topic_obj else 0
        t_correct = sum(1 for i in items if i["is_correct"])
        t_total = len(items)
        missed = [i for i in items if not i["is_correct"]]
        cite = items[0].get("citation", topic_obj.source_citation if topic_obj else "")

        gap = classify_topic_gap(correct=t_correct, total=t_total, exam_frequency=freq)
        reason = generate_gap_reason_grounded(
            topic_name=t_name,
            correct=t_correct,
            total=t_total,
            missed_items=missed,
            citation=cite,
            exam_frequency=freq,
        )

        tr = TopicResult(
            attempt_id=attempt.id,
            user_id=user_id,
            topic_id=topic_obj.id if topic_obj else None,
            topic_name=t_name,
            correct=t_correct,
            total=t_total,
            accuracy_pct=gap["accuracy_pct"],
            status=gap["status"],
            priority_score=gap["priority_score"],
            diagnostic_reason=reason,
            citation=cite,
        )
        db.add(tr)

    db.commit()

    # Auto-adapt any existing revision plan with the updated diagnostic state
    latest_plan = (
        db.query(RevisionPlan)
        .filter(RevisionPlan.user_id == user_id)
        .order_by(RevisionPlan.updated_at.desc())
        .first()
    )
    if latest_plan:
        build_or_update_revision_plan(
            db=db,
            user_id=user_id,
            days_available=latest_plan.days_available,
            hours_per_day=latest_plan.hours_per_day,
        )

    gap_report = compute_gap_report(db, user_id)
    return {
        "attempt_id": attempt.id,
        "title": attempt.title,
        "total_questions": total_q,
        "correct_count": correct_q,
        "accuracy_pct": overall_acc,
        "evaluated": evaluated_items,
        "gap_report": gap_report,
    }


def compute_gap_report(db: Session, user_id: int) -> dict[str, Any]:
    """Build current Weak / Medium / Strong gap report using latest result per topic."""
    topics = db.query(Topic).filter(Topic.user_id == user_id).order_by(Topic.id.asc()).all()
    all_results = (
        db.query(TopicResult)
        .filter(TopicResult.user_id == user_id)
        .order_by(TopicResult.attempt_id.desc(), TopicResult.id.desc())
        .all()
    )

    latest_by_topic_id: dict[int, TopicResult] = {}
    latest_by_name: dict[str, TopicResult] = {}
    for res in all_results:
        if res.topic_id and res.topic_id not in latest_by_topic_id:
            latest_by_topic_id[res.topic_id] = res
        key = res.topic_name.lower()
        if key not in latest_by_name:
            latest_by_name[key] = res

    gap_items: list[dict[str, Any]] = []
    total_correct = 0
    total_questions = 0

    for topic in topics:
        res = latest_by_topic_id.get(topic.id) or latest_by_name.get(topic.name.lower())
        subtopics = json.loads(topic.subtopics_json or "[]")

        if res:
            correct = res.correct
            total = res.total
            total_correct += correct
            total_questions += total
            gap = classify_topic_gap(correct, total, topic.past_paper_frequency)
            reason = res.diagnostic_reason
            citation = res.citation or topic.source_citation
        else:
            correct = 0
            total = 0
            gap = classify_topic_gap(0, 0, topic.past_paper_frequency)
            reason = (
                f"Not yet diagnosed ({topic.past_paper_frequency} past-paper appearances). "
                f"Take a diagnostic quiz to verify readiness."
            )
            citation = topic.source_citation

        # Retrieve best study-note citation if current citation only points to syllabus
        if citation and "syllabus" in citation.lower():
            hits = retrieve_topic_context(user_id=user_id, query_text=topic.name, top_k=1, doc_type="notes")
            if hits:
                citation = hits[0]["citation"]

        gap_items.append(
            {
                "topic_id": topic.id,
                "topic_name": topic.name,
                "correct": correct,
                "total": total,
                "accuracy_pct": gap["accuracy_pct"],
                "status": gap["status"],
                "past_paper_frequency": topic.past_paper_frequency,
                "exam_weightage": gap["exam_weightage"],
                "priority_score": gap["priority_score"],
                "diagnostic_reason": reason,
                "citation": citation,
                "subtopics": subtopics,
            }
        )

    # Weakest + highest exam priority first
    status_rank = {"Weak": 0, "Medium": 1, "Strong": 2}
    gap_items.sort(key=lambda x: (status_rank[x["status"]], -x["priority_score"], x["accuracy_pct"]))

    weak_count = sum(1 for x in gap_items if x["status"] == "Weak")
    medium_count = sum(1 for x in gap_items if x["status"] == "Medium")
    strong_count = sum(1 for x in gap_items if x["status"] == "Strong")
    overall = round((total_correct / total_questions) * 100, 1) if total_questions else 0.0

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "overall_accuracy_pct": overall,
        "weak_count": weak_count,
        "medium_count": medium_count,
        "strong_count": strong_count,
        "topics": gap_items,
    }


def build_or_update_revision_plan(
    db: Session,
    user_id: int,
    days_available: int = 5,
    hours_per_day: float = 2.0,
) -> dict[str, Any]:
    """Generate a time-bound adaptive daily revision plan prioritized by gap and exam weightage."""
    gap_report = compute_gap_report(db, user_id)
    topics = gap_report["topics"]

    if not topics:
        return {
            "id": 0,
            "days_available": days_available,
            "hours_per_day": hours_per_day,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "summary": "Upload your syllabus and study notes, then run a diagnostic quiz to generate a personalized revision schedule.",
            "days": [],
        }

    # Exclude already-mastered topics from heavy blocks; keep a short spaced review if space permits
    prioritized = sorted(topics, key=lambda x: (-x["priority_score"], x["accuracy_pct"]))
    focus_topics = [t for t in prioritized if t["status"] in ("Weak", "Medium")]
    if not focus_topics:
        focus_topics = prioritized[:3]

    total_budget = round(days_available * hours_per_day, 2)
    weight_sum = sum(max(0.25, t["priority_score"]) for t in focus_topics) or 1.0

    # Allocate study hours proportional to priority_score
    queue: list[dict[str, Any]] = []
    for t in focus_topics:
        share = max(0.25, t["priority_score"]) / weight_sum
        alloc_hours = max(0.5, round((total_budget * share) * 2) / 2)
        queue.append({**t, "remaining_hours": alloc_hours})

    days: list[dict[str, Any]] = []
    q_idx = 0

    for day_num in range(1, days_available + 1):
        day_cap = hours_per_day
        blocks: list[dict[str, Any]] = []
        used = 0.0

        # Last day reserves at least 0.5h for a re-test verification block when budget allows
        reserve_retest = 0.5 if (day_num == days_available and hours_per_day >= 1.5) else 0.0
        target_cap = max(0.5, day_cap - reserve_retest)

        while used < target_cap and queue:
            # Pick next topic with remaining hours
            attempts = 0
            while attempts < len(queue) and queue[q_idx % len(queue)]["remaining_hours"] <= 0:
                q_idx += 1
                attempts += 1
            if attempts >= len(queue):
                break

            item = queue[q_idx % len(queue)]
            q_idx += 1

            slice_hours = min(target_cap - used, item["remaining_hours"], max(1.0, hours_per_day * 0.75))
            slice_hours = round(slice_hours * 2) / 2
            if slice_hours <= 0:
                break

            item["remaining_hours"] = round(item["remaining_hours"] - slice_hours, 2)
            used = round(used + slice_hours, 2)

            subtopics = item.get("subtopics", [])[:3]
            action_steps = [
                f"Review source material at {item['citation'] or 'uploaded notes'}",
                f"Drill missed concepts: {', '.join(subtopics) if subtopics else item['topic_name']}",
                f"Complete a targeted 2-question check on {item['topic_name']}",
            ]

            blocks.append(
                {
                    "topic_id": item["topic_id"],
                    "topic_name": item["topic_name"],
                    "status": item["status"],
                    "priority_score": item["priority_score"],
                    "duration_hours": slice_hours,
                    "focus_subtopics": subtopics,
                    "action_steps": action_steps,
                    "citation": item["citation"],
                }
            )

        if reserve_retest > 0:
            weak_names = [t["topic_name"] for t in focus_topics[:2]]
            blocks.append(
                {
                    "topic_id": focus_topics[0]["topic_id"] if focus_topics else None,
                    "topic_name": "Verification Re-test",
                    "status": "Medium",
                    "priority_score": 0.0,
                    "duration_hours": reserve_retest,
                    "focus_subtopics": weak_names,
                    "action_steps": [
                        f"Retake diagnostic quiz on {', '.join(weak_names)}",
                        "Confirm accuracy reaches 80% or higher to update plan",
                    ],
                    "citation": "Diagnostic Quiz",
                }
            )
            used = round(used + reserve_retest, 2)

        day_label = (
            "Highest-impact weak topics"
            if day_num == 1
            else ("Final consolidation & re-test" if day_num == days_available else "Priority gap remediation")
        )
        days.append(
            {
                "day": day_num,
                "label": day_label,
                "total_hours": used,
                "blocks": blocks,
            }
        )

    weak_titles = [t["topic_name"] for t in focus_topics if t["status"] == "Weak"]
    if weak_titles:
        summary = (
            f"Allocated {total_budget:.1f} hours across {days_available} days, "
            f"front-loading Weak high-weightage topics ({', '.join(weak_titles[:3])})."
        )
    else:
        summary = (
            f"No Weak topics remaining. Allocated {total_budget:.1f} hours across {days_available} days "
            f"for Medium reinforcement and exam-readiness checks."
        )

    plan_payload = {"summary": summary, "days": days}

    existing = (
        db.query(RevisionPlan)
        .filter(RevisionPlan.user_id == user_id)
        .order_by(RevisionPlan.id.desc())
        .first()
    )
    if existing:
        existing.days_available = days_available
        existing.hours_per_day = hours_per_day
        existing.plan_json = json.dumps(plan_payload)
        db.commit()
        db.refresh(existing)
        plan_row = existing
    else:
        plan_row = RevisionPlan(
            user_id=user_id,
            days_available=days_available,
            hours_per_day=hours_per_day,
            plan_json=json.dumps(plan_payload),
        )
        db.add(plan_row)
        db.commit()
        db.refresh(plan_row)

    return {
        "id": plan_row.id,
        "days_available": plan_row.days_available,
        "hours_per_day": plan_row.hours_per_day,
        "updated_at": plan_row.updated_at.isoformat(),
        "summary": summary,
        "days": days,
    }
