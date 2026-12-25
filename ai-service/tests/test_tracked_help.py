"""Aide pour une offre suivie : CV adapté (AI-TRACK-05), messages (06), alertes (07), négociation (08)."""

import time
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services import assistant_service
from app.services.cv_store import save_parsed_cv
from app.services.llm_client import LLMError
from app.services.offer_warnings import warnings_of
from app.services.platform_client import PlatformClient, get_platform_client
from app.services.salary_service import SalaryEstimate
from app.services.tracked_help_service import negotiate
from tests.samples import CV

client = TestClient(app)
CANDIDATE, TRACKED, SONIA = (str(uuid.uuid4()) for _ in range(3))
HEADERS = {"X-Auth-User-Id": CANDIDATE}
SKILL = CV.skills[0]


@pytest.fixture
def platform(db_session, monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")
    assistant_service._calls.clear()
    save_parsed_cv(db_session, uuid.UUID(CANDIDATE), "x", CV)
    data = {
        "offer": {"id": TRACKED, "title": "Développeur Java", "company": "Vermeg", "location": "Tunis", "status": "OFFER", "salary": None,
                  "description": "Senior", "skills": ["Kafka", SKILL], "appliedOn": "2026-12-01", "events": [],
                  "notes": [{"text": "Parlé de la migration vers Java 21"}], "contacts": [{"id": SONIA, "name": "Sonia Ben Ali"}],
                  "receivedOffer": None},
        "others": [], "profile": {"firstName": "Amal", "lastName": "Trabelsi", "headline": None, "about": None,
                                  "skills": [{"name": "Cuisine"}, {"name": SKILL}]}}

    def answer(request):
        path = request.url.path
        if path == "/api/v1/users/candidates/me":
            return httpx.Response(200, json=data["profile"]) if data["profile"] else httpx.Response(404, json={"message": "Pas de profil."})
        if path == "/api/v1/applications/tracked":
            return httpx.Response(200, json=[data["offer"], *data["others"]])
        return httpx.Response(200, json=data["offer"]) if path.endswith(TRACKED) else httpx.Response(404, json={"message": "Introuvable."})

    app.dependency_overrides[get_platform_client] = lambda: PlatformClient(HEADERS, httpx.MockTransport(answer))
    yield data
    app.dependency_overrides.pop(get_platform_client, None)


def ask(what, body=None, tracked=TRACKED):
    return client.post(f"/api/v1/ai/external-jobs/{tracked}/{what}", headers=HEADERS, json=body)


# ───── CV adapté ─────


def test_the_cv_puts_first_what_the_offer_asks_and_adds_nothing(platform):
    cv = ask("cv").json()
    assert cv["skills"] == [SKILL, "Cuisine"] and cv["missingSkills"] == ["Kafka"] and cv["engine"] == "rules"
    assert cv["headline"] in {e.title for e in CV.experiences} and SKILL in cv["about"] and "Kafka" not in cv["about"]
    platform["profile"].update(headline="Développeuse", about="Dix ans de web.")
    cv = ask("cv").json()
    assert cv["headline"] == "Développeuse" and cv["about"].startswith("Dix ans de web. Compétences utiles")


def test_an_invented_career_is_refused(platform, monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    stub_llm.api_key = "k"
    title = CV.experiences[0].title
    good = f"Profil technique avec une pratique de {SKILL}, au service de projets utiles à toute une équipe."
    stub_llm.reply({"headline": title, "about": good})
    assert ask("cv").json()["about"] == good
    for headline, about in [("Architecte Kafka", good), (title, good + " Maîtrise de Kafka."), (title, good + " 25 ans d'expérience.")]:
        stub_llm.reply({"headline": headline, "about": about})
        assert ask("cv").json()["engine"] == "rules"
    stub_llm.error = LLMError("panne")
    assert ask("cv").json()["engine"] == "rules"


def test_a_cv_needs_a_profile(platform):
    platform["profile"] = None
    assert ask("cv").status_code == 404


# ───── Messages ─────


def test_messages_use_what_the_candidate_noted(platform):
    follow_up = ask("message", {"kind": "FOLLOW_UP", "contactId": SONIA}).json()
    assert follow_up["body"].startswith("Bonjour Sonia Ben Ali,") and follow_up["body"].endswith("Amal Trabelsi")
    assert "le 1er décembre 2026" in follow_up["body"] and "chez Vermeg" in follow_up["body"]
    platform["offer"]["events"] = [{"type": "INTERVIEW", "startsAt": "2026-12-10T09:00:00Z"}, {"type": "INTERVIEW", "startsAt": "2999-01-01T09:00:00Z"}]
    assert "10 décembre 2026" in ask("message", {"kind": "THANK_YOU"}).json()["body"]
    platform["profile"] = None
    for kind in ("FOLLOW_UP", "NEGOTIATE", "ACCEPT", "DECLINE"):
        body = ask("message", {"kind": kind}).json()["body"]
        assert body.startswith("Madame, Monsieur,") and body.endswith("Cordialement,")
    assert ask("message", {"kind": "INSULT"}).status_code == 422
    assert ask("message", {"kind": "ACCEPT"}, uuid.uuid4()).status_code == 404


def test_a_message_of_the_llm_keeps_to_the_notes(platform, monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    stub_llm.api_key = "k"
    good = "Madame, Monsieur,\n\nMerci pour notre échange sur la migration vers Java 21. Ce poste m'intéresse toujours.\n\nCordialement,\nAmal Trabelsi"
    stub_llm.reply({"subject": "Merci pour notre échange", "body": good})
    assert ask("message", {"kind": "THANK_YOU"}).json() == {"subject": "Merci pour notre échange", "body": good, "engine": "llm"}
    for wrong in (good + " Je demande 9000 DT.", good + " J'étais chez Google.", good.removeprefix("Madame, ")):
        stub_llm.reply({"subject": "Merci", "body": wrong})
        assert ask("message", {"kind": "THANK_YOU"}).json()["engine"] == "rules"
    stub_llm.error = LLMError("panne")
    assert ask("message", {"kind": "THANK_YOU"}).json()["engine"] == "rules"


# ───── Alertes ─────


@pytest.mark.parametrize(("text", "code"), [
    ("Merci de verser 50 DT pour valider votre dossier.", "PAYMENT"), ("Frais de dossier : 30 DT", "PAYMENT"),
    ("A registration fee applies.", "PAYMENT"), ("Paiement par Western Union.", "PAYMENT"),
    ("Envoyez une copie de votre CIN et votre RIB.", "PERSONAL_DATA"), ("Gagnez jusqu’à 5000 DT par semaine !", "EASY_MONEY"),
    ("Revenus garantis dès le premier mois", "EASY_MONEY"), ("Votre mission : recruter de nouveaux membres.", "PYRAMID"),
    ("Écrivez à recrutement.vermeg@gmail.com", "CONTACT"), ("Postulez uniquement sur WhatsApp", "CONTACT"), ("Voir https://bit.ly/abc", "CONTACT")])
def test_a_doubtful_sentence_is_shown(text, code):
    found = warnings_of(f"Développeur Java.\n{text}\nPoste en CDI.")
    assert [w.code for w in found] == [code] and found[0].quote == text


@pytest.mark.parametrize("text", [
    "Frais de formation pris en charge.", "Aucun frais de dossier.", "Salaire versé chaque mois, 3 000 DT.", "Remboursement des frais de transport.",
    "Vous gérez la saisie des RIB et des paiements.", "Vous développez une messagerie comme WhatsApp.", "Expérience de Telegram appréciée.",
    "Vous gagnez en autonomie.", "Vous recrutez de nouveaux talents.", "Écrivez à rh@vermeg.com", "Débutant accepté, 1 200 DT par mois."])
def test_an_ordinary_sentence_is_not(text):
    assert warnings_of(text, "1 200 DT") == []


@pytest.mark.parametrize(("text", "salary", "expected"), [
    ("Sans expérience", "12 000 DT par mois", True), ("Senior", "12 000 DT par mois", False), ("Senior", "50 000 € par mois", True),
    ("Sans expérience", "36 000 € par an", False), ("Sans expérience", "12000 MAD", False), ("Sans expérience", "10k€", True), ("x", "à discuter", False)])
def test_a_salary_too_good_to_be_true(text, salary, expected):
    assert [w.code for w in warnings_of(text, salary)] == (["SALARY"] if expected else [])


def test_alerts_come_with_the_reading_and_the_tracked_offer(platform):
    text = "Développeur Java\nVermeg · Tunis\nFrais d'inscription de 40 DT à payer."
    found = client.post("/api/v1/ai/external-jobs/read", headers=HEADERS, json={"text": text}).json()
    assert [w["code"] for w in found["warnings"]] == ["PAYMENT"]
    assert ask("warnings").json() == []
    platform["offer"]["description"] = text
    assert ask("warnings").json()[0]["quote"] == "Frais d'inscription de 40 DT à payer."


@pytest.mark.parametrize("piece", ["envoyer ", "veuillez ", "contact ", "frais de ", "@", "1 000 "])
def test_a_long_text_is_checked_quickly(piece):
    started = time.perf_counter()
    warnings_of(piece * (20_000 // len(piece)), piece * 10)
    assert time.perf_counter() - started < 1.5


# ───── Négociation ─────


def test_arguments_come_from_the_other_offers_and_the_cv(platform):
    assert ask("negotiation").status_code == 422
    platform["offer"].update(receivedOffer={"monthlySalary": 3000, "remoteDays": 1, "commuteMinutes": 60}, skills=CV.skills[:2])
    platform["others"] = [{"id": str(uuid.uuid4()), "title": "Dev", "company": "Atlas", "status": "OFFER",
                           "receivedOffer": {"monthlySalary": 3200, "yearlyBonus": 1000, "remoteDays": 3}},
                          {"id": str(uuid.uuid4()), "title": "Dev", "company": "Perdu", "status": "REJECTED", "receivedOffer": {"monthlySalary": 9000}}]
    found = ask("negotiation").json()["arguments"]
    assert found[0].startswith("Atlas vous propose 3 400 DT de plus par an") and "Perdu" not in " ".join(found)
    assert any(CV.skills[0] in a for a in found) and any("3 jours de télétravail" in a for a in found) and "prime" in found[-1]


def test_the_market_and_the_commute():
    market = SalaryEstimate(sufficient=True, offers_used=8, low=2500, median=3500, high=4000, same_city=True)
    offer = {"title": "Dev", "receivedOffer": {"commuteMinutes": 45, "yearlyBonus": 500}}
    first, second = negotiate(offer, [], [], market).arguments
    assert "8 offres comparables de SmartRecruit dans la même ville" in first and "3 500 DT" in first
    assert "7,5 heures par semaine" in second
    assert negotiate({"title": "Dev", "receivedOffer": {"yearlyBonus": 1}}, [], [], None).arguments == []
