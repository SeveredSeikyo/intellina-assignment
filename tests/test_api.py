"""End-to-end live Gemini API tests with clean isolated test user and cleanup."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from backend.main import app


def test_live_gemini_diagnostic_workflow():
    with TestClient(app) as client:
        # 1. Health & test demo login account (should start clean with no demo files)
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["gemini_configured"] is True

        demo_login = client.post(
            "/api/auth/login",
            json={"email": "student@demo.com", "password": "demo123"},
        )
        assert demo_login.status_code == 200

        # 2. Register an isolated user (fresh account starts with zero files/topics)
        unique_email = f"pytest_{uuid.uuid4().hex[:8]}@example.com"
        reg = client.post(
            "/api/auth/register",
            json={"name": "Test Student", "email": unique_email, "password": "testpassword123"},
        )
        assert reg.status_code == 200
        headers = {"Authorization": f"Bearer {reg.json()['token']}"}
        assert client.get("/api/documents", headers=headers).json() == []

        # 3. Upload real syllabus, notes, and past paper
        syllabus_txt = (
            b"Unit 1: Thermal Physics\n"
            b"1. First Law of Thermodynamics\n"
            b"- Internal energy and adiabatic processes (Q = 0)\n"
            b"- Isochoric heating at constant volume\n"
        )
        notes_txt = (
            b"First Law of Thermodynamics\n\n"
            b"The First Law of Thermodynamics states delta U = Q - W, where Q is heat added to the system "
            b"and W is work done by the system. In an adiabatic process, no heat enters or leaves (Q = 0), "
            b"so delta U = -W. During adiabatic expansion, positive work done by the gas lowers its internal "
            b"energy and temperature. In an isochoric process, volume stays constant so W = 0 and Q = delta U."
        )
        past_txt = (
            b"1. Explain why temperature drops during an adiabatic expansion where Q = 0.\n"
            b"2. How much boundary work is done during an isochoric heating process?\n"
        )

        r1 = client.post(
            "/api/documents/upload",
            headers=headers,
            data={"doc_type": "syllabus"},
            files={"file": ("Syllabus.txt", syllabus_txt, "text/plain")},
        )
        assert r1.status_code == 200, r1.text

        r2 = client.post(
            "/api/documents/upload",
            headers=headers,
            data={"doc_type": "notes"},
            files={"file": ("Thermo_Notes.txt", notes_txt, "text/plain")},
        )
        assert r2.status_code == 200, r2.text

        r3 = client.post(
            "/api/documents/upload",
            headers=headers,
            data={"doc_type": "past_paper"},
            files={"file": ("Past_Paper.txt", past_txt, "text/plain")},
        )
        assert r3.status_code == 200, r3.text

        topics = client.get("/api/topics", headers=headers).json()
        assert len(topics) >= 1
        assert topics[0]["past_paper_frequency"] >= 1

        # 4. Generate grounded quiz via Gemini and submit answers
        q_res = client.post(
            "/api/quiz/generate",
            headers=headers,
            json={"topic_ids": [topics[0]["id"]], "questions_per_topic": 2, "include_short_answer": True},
        )
        assert q_res.status_code == 200
        questions = q_res.json()
        assert len(questions) == 2
        assert all("Thermo_Notes.txt" in q["citation"] for q in questions)

        # Submit one wrong and one right answer to trigger gap diagnosis
        answers = []
        for idx, q in enumerate(questions):
            student_ans = "completely wrong unrelated answer" if idx == 0 else q["correct_answer"]
            answers.append(
                {
                    "question_id": q["question_id"],
                    "topic_id": q["topic_id"],
                    "topic_name": q["topic_name"],
                    "question_type": q["question_type"],
                    "question": q["question"],
                    "student_answer": student_ans,
                    "correct_answer": q["correct_answer"],
                    "key_concepts": q["key_concepts"],
                    "explanation": q["explanation"],
                    "citation": q["citation"],
                    "source_excerpt": q["source_excerpt"],
                }
            )

        sub = client.post(
            "/api/quiz/submit",
            headers=headers,
            json={"title": "Live Gemini Diagnostic", "answers": answers},
        )
        assert sub.status_code == 200
        assert sub.json()["gap_report"]["topics"][0]["diagnostic_reason"]

        plan = client.get("/api/revision-plan", headers=headers)
        assert plan.status_code == 200
        assert len(plan.json()["days"]) == 5

        # 5. Grounded tutor positive + out-of-scope refusal
        t_ok = client.post(
            "/api/tutor/ask",
            headers=headers,
            json={"question": "What happens to delta U during an adiabatic process?"},
        )
        assert t_ok.status_code == 200
        assert t_ok.json()["grounded"] is True
        assert len(t_ok.json()["citations"]) >= 1

        t_oos = client.post(
            "/api/tutor/ask",
            headers=headers,
            json={"question": "Who won the 1998 FIFA World Cup?"},
        )
        assert t_oos.status_code == 200
        assert t_oos.json()["grounded"] is False

        # Clean up temporary test documents and isolated test user
        for doc_id in (r1.json()["id"], r2.json()["id"], r3.json()["id"]):
            assert client.delete(f"/api/documents/{doc_id}", headers=headers).status_code == 200

        from backend.database import SessionLocal, User
        db = SessionLocal()
        try:
            u = db.query(User).filter(User.email == unique_email).first()
            if u:
                db.delete(u)
                db.commit()
        finally:
            db.close()
