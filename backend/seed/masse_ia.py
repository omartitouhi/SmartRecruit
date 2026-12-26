"""Partie IA de seed_masse.py, exécutée dans le conteneur ai-service (qui a la base et les règles de calcul).

Reçoit du JSON sur l'entrée standard dans `d` et écrit du JSON sur la sortie. Le moteur est forcé sur « rules » et aucun
client de modèle n'est utilisé : rien n'est envoyé à OpenRouter, même avec AI_ENGINE=llm dans le .env.
"""
import asyncio
import json
import random
import sys
import uuid
from datetime import datetime

from sqlalchemy.orm import sessionmaker

from app.core.config import settings

settings.ai_engine = "rules"

from app.core.database import get_engine  # noqa: E402
from app.models import JobAnalysis, ParsedCV, PracticeReportRow  # noqa: E402
from app.schemas.common import CandidateLanguage, CandidateSkill, CVParsingResult, JobFacts, JobLanguageSpec, JobSkillSpec  # noqa: E402
from app.schemas.enums import EducationLevel  # noqa: E402
from app.services.coaching_service import PracticeAnswer, feedback_rules, practice_questions  # noqa: E402
from app.services.first_interview_service import Topic, interview_notes  # noqa: E402
from app.services.job_analysis_service import find_job, save_job_analysis, with_declared_skills  # noqa: E402
from app.services.local_models import VisionClient  # noqa: E402
from app.services.matching_service import InsufficientDataError, score_match  # noqa: E402
from app.services.practice_report_service import PracticeReport, PracticeSession, build_report  # noqa: E402
from app.services.rules_job import analyze_job_rules  # noqa: E402


def save_jobs(session, jobs):
    for job in jobs:
        skills = [JobSkillSpec.model_validate(s) for s in job["skills"]]
        save_job_analysis(
            session, uuid.UUID(job["id"]), job["title"], job["description"],
            with_declared_skills(analyze_job_rules(job["description"], job["title"]), skills), skills, JobFacts.model_validate(job["facts"]),
            [JobLanguageSpec.model_validate(s) for s in job["languages"]], EducationLevel(job["minEducation"]) if job["minEducation"] else None)
        session.get(JobAnalysis, uuid.UUID(job["id"])).analyzed_at = datetime.fromisoformat(job["analyzedAt"])
    session.commit()


async def score(session, data):
    """Enregistre les CV et les offres, puis renvoie le score de chaque candidature (None si l'offre n'est pas analysée)."""
    save_jobs(session, data["jobs"])
    people = {}
    for person in data["candidates"]:
        cv = CVParsingResult.model_validate(person["cv"])
        session.merge(ParsedCV(candidate_id=uuid.UUID(person["id"]), file_sha256=person["sha"], result=cv.model_dump(mode="json", by_alias=True),
                               parsed_at=datetime.fromisoformat(person["parsedAt"])))
        people[person["id"]] = (cv, [CandidateSkill.model_validate(s) for s in person["skills"]],
                                [CandidateLanguage.model_validate(s) for s in person["languages"]])
    session.commit()
    for candidate in {c for c, _ in data["pairs"]} - people.keys():  # candidat déjà présent : son CV est celui de la base
        stored = session.get(ParsedCV, uuid.UUID(candidate))
        people[candidate] = (CVParsingResult.model_validate(stored.result), [], []) if stored else None
    jobs, scores = {}, []
    for candidate, job_id in data["pairs"]:
        if job_id not in jobs:
            jobs[job_id] = find_job(session, uuid.UUID(job_id))
        try:
            found = await score_match(people[candidate][0], jobs[job_id], None, *people[candidate][1:]) if people[candidate] and jobs[job_id] else None
        except InsufficientDataError:
            found = None
        scores.append(found and found.model_dump(mode="json", by_alias=True, exclude_none=True) | {"engine": "rules"})
    return scores


async def interviews(session, data):
    """Notes des premiers entretiens (par les règles) et bilans d'entraînement des candidats."""
    nobody = VisionClient(None, "", 1)
    notes = [(await interview_notes([Topic.model_validate(t) for t in topics], None, nobody)).model_dump(mode="json", by_alias=True)
             for topics in data["interviews"]]
    previous = {}
    for practice in data["practices"]:
        rng = random.Random(practice["id"])
        candidate = uuid.UUID(practice["candidateId"])
        job = find_job(session, uuid.UUID(practice["jobId"]))
        cv = CVParsingResult.model_validate(session.get(ParsedCV, candidate).result)
        questions = practice_questions(cv, job).questions
        answers = []
        for question in questions:
            text = rng.choice(data["answers"][0 if rng.random() < practice["level"] else 1])
            skill = ", ".join(question.skills) or practice["skill"]
            answers.append(PracticeAnswer(question=question.question, skills=question.skills, answer=text.replace("{s0}", skill)))
        feedback = feedback_rules(answers)
        session_type = {"type": "MIXED", "difficulty": "STANDARD", "mode": "WRITTEN"}
        report = build_report(PracticeSession.model_validate(session_type | {"exchanges": [
            a.model_dump(by_alias=True) | {"category": q.category, "score": f.score, "strengths": f.strengths, "improvements": f.improvements}
            for q, a, f in zip(questions, answers, feedback.answers, strict=True)]}), job, previous.get(candidate))
        report.created_at = datetime.fromisoformat(practice["at"])
        previous[candidate] = PracticeReport.model_validate(report.model_dump())
        session.merge(PracticeReportRow(id=uuid.UUID(practice["id"]), candidate_id=candidate, created_at=report.created_at,
                                        report=report.model_dump(mode="json", by_alias=True, exclude={"id"})))
    session.commit()
    return notes


with sessionmaker(bind=get_engine())() as db:
    json.dump(asyncio.run({"score": score, "interviews": interviews}[d["step"]](db, d)), sys.stdout)  # noqa: F821 (d : voir en tête)
