"""AI-INT-02, AI-REC-03, AI-CHAT-01 — coaching du candidat (moteur à règles)."""

from app.services.assistant_service import MAX_PER_MINUTE, allow_message, answer_rules
from app.services.coaching_service import PracticeAnswer, feedback_rules, practice_questions, progression_plan
from tests.samples import CV, job


def test_five_questions():
    assert len(practice_questions(CV, job()).questions) == 5


def test_empty_and_off_topic_answers_are_flagged():
    question = "Décrivez un projet récent où vous avez utilisé Java."
    empty, off, good = feedback_rules([
        PracticeAnswer(question=question, skills=["Java"], answer="  "),
        PracticeAnswer(question=question, skills=["Java"], answer="Bonjour bonsoir"),
        PracticeAnswer(question=question, skills=["Java"], answer="Chez Acme, j'ai migré une API Java. " * 8 + "Délai réduit de 30 %."),
    ]).answers
    assert (empty.score, off.score, good.score) == (0, 10, 100)


def test_an_anecdote_without_link_to_the_skill_is_off_topic():
    question = "Décrivez un projet récent où vous avez utilisé Java."
    pizza, neighbour, soft = feedback_rules([
        PracticeAnswer(question=question, skills=["Java"], answer="J'ai mangé une pizza hier"),
        PracticeAnswer(question=question, skills=["Java"], answer="J'ai construit une API avec Spring Boot"),
        PracticeAnswer(question="Parlez d'un désaccord dans une équipe.", skills=[], answer="Chez Acme, j'ai écouté mon collègue"),
    ]).answers
    assert pizza.score == 10 and "ne semble pas traiter la question" in pizza.improvements[0]
    assert neighbour.score > 10 and soft.score > 10


def test_plan_priorities_and_empty_plan():
    offer = job(declared=[{"name": "Kubernetes", "mandatory": False}, {"name": "Kafka", "weight": 5}])
    assert [g.skill for g in progression_plan(offer, ["Kubernetes", "Kafka"]).goals] == ["Kafka", "Kubernetes"]
    assert progression_plan(offer, []).goals == []


def test_chat_answers_from_the_offer_only():
    offer = job(facts={"salaryMin": 2000, "salaryMax": 3000})
    assert "2 000" in answer_rules("Quel est le salaire ?", offer, CV).reply
    assert not answer_rules("Quel est le salaire ?", job(), CV).answered
    assert not answer_rules("Qui a gagné le match hier ?", offer, CV).answered


def test_chat_rate_limit():
    assert all(allow_message("u", 0.0) for _ in range(MAX_PER_MINUTE))
    assert not allow_message("u", 1.0)
    assert allow_message("u", 61.0)
