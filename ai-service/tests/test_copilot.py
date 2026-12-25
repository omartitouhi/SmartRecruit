"""Copilote des recruteurs (AI-COPILOT-01) : outils, sources, embauche anonyme, actions à confirmer."""

import json
import uuid
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.schemas.common import CVParsingResult, JobAnalysisResult, ParsedEducation, ParsedExperience
from app.schemas.enums import ExperienceLevel
from app.services import assistant_service
from app.services.copilot_service import _count
from app.services.copilot_tools import clean_message, make_ref
from app.services.cv_store import save_parsed_cv
from app.services.job_analysis_service import save_job_analysis
from app.services.llm_client import OpenRouterClient, get_llm_client
from app.services.platform_client import PlatformClient, get_platform_client, identity_of

URL = "/api/v1/ai/copilot/chat"
RECRUITER = str(uuid.uuid4())
JAVA_JOB, SALES_JOB, OLD_JOB = (str(uuid.uuid4()) for _ in range(3))
AMIRA, BILEL, HIDDEN, PAST = (str(uuid.uuid4()) for _ in range(4))
STAGE = str(uuid.uuid4())
IDENTITY = {"X-Auth-User-Id": RECRUITER, "X-Auth-User-Role": "RECRUITER", "X-Auth-Timestamp": "1", "X-Auth-Signature": "signed"}


def offer(job_id, title, status="PUBLISHED", count=0):
    return {"id": job_id, "title": title, "status": status, "location": "Tunis", "applicationsCount": count,
            "applicationDeadline": "2027-01-31", "requiredSkills": [{"name": "Java"}], "anonymous": False}


def application(candidate, job=JAVA_JOB, status="RECEIVED", score=None, **more):
    match = None if score is None else {"score": score, "criteria": [
        {"label": "Compétences", "weight": 0.5, "contribution": 40, "explanation": f"compétence Java présente ({score:g})."}]}
    return {"id": str(uuid.uuid4()), "candidateId": candidate, "jobId": job, "status": status, "matchScore": match, "anonymous": False,
            "statusHistory": [{"status": "RECEIVED", "changedAt": "2026-12-01T09:00:00Z"}], "averageRating": None, **more}


class Platform:
    """Faux services de la plateforme ; seules des lectures existent."""

    def __init__(self):
        self.requests: list[httpx.Request] = []
        self.offers = [offer(JAVA_JOB, "Développeur Java", count=3), offer(SALES_JOB, "Commercial terrain", count=1),
                       offer(OLD_JOB, "Ingénieur backend", "CLOSED")]
        self.amira = application(AMIRA, status="IN_REVIEW", score=82.0, averageRating=4.5)
        self.hidden = application(HIDDEN, score=74.0, anonymous=True)
        self.bilel = application(BILEL, score=41.0, outOfCriteria=True)
        self.past = application(PAST, OLD_JOB, "REJECTED", 60.0)
        self.tests = [{"candidateId": AMIRA, "state": "SUBMITTED", "score": 90, "passed": True},
                      {"candidateId": HIDDEN, "state": "SUBMITTED", "score": 30, "passed": False},
                      {"candidateId": BILEL, "state": "SUBMITTED", "score": 20, "passed": False}]
        self.reviews = []
        self.talents = [{"id": PAST, "firstName": "Dora", "lastName": "Hamdi", "headline": "Développeuse", "location": "Sfax",
                         "skills": [{"name": "Java"}], "availability": "OPEN", "match": {"score": 90, "reason": "Compétences : Java"}}]
        self.names = {AMIRA: ("Amira", "Trabelsi"), BILEL: ("Bilel", "Gharbi"), PAST: ("Dora", "Hamdi")}
        self.down = False

    def __call__(self, request):
        assert request.method == "GET", "le copilote ne doit rien écrire"
        self.requests.append(request)
        if self.down:
            raise httpx.ConnectError("arrêté")
        path, query = request.url.path, request.url.params
        if path == "/api/v1/jobs":
            page = int(query["page"])
            return httpx.Response(200, json={"content": self.offers[page * 2:page * 2 + 2], "totalPages": 2})
        if path.endswith("/test/results"):
            return httpx.Response(200, json=self.tests) if JAVA_JOB in path else httpx.Response(404, json={"message": "Aucun test"})
        if path == "/api/v1/applications/human-reviews":
            return httpx.Response(200, json=self.reviews)
        if path == "/api/v1/applications/past-finalists":
            return httpx.Response(200, json=[self.past])
        if path.startswith("/api/v1/applications/pipelines"):
            return httpx.Response(200, json={"stages": [{"id": STAGE, "name": "Entretien équipe", "phase": "INTERVIEW"}]})
        if path == "/api/v1/applications":
            return httpx.Response(200, json=[self.amira, self.hidden, self.bilel] if query["jobId"] == JAVA_JOB else [])
        if path == "/api/v1/users/candidates/search":
            return httpx.Response(200, json={"content": self.talents, "totalElements": len(self.talents)})
        candidate = path.rsplit("/", 1)[1]
        if candidate == HIDDEN:
            return httpx.Response(200, json={"id": HIDDEN, "anonymous": True, "firstName": None})
        if candidate not in self.names:
            return httpx.Response(200, json={"id": candidate, "deleted": True})
        first, last = self.names[candidate]
        return httpx.Response(200, json={"id": candidate, "firstName": first, "lastName": last, "email": "secret@example.com"})


class ToolLLM:
    """Faux OpenRouter : joue les tours prévus et garde ce qui lui est envoyé."""

    def __init__(self):
        self.turns: list = []
        self.requests: list[dict] = []

    def call(self, tool, /, **arguments):
        self.turns.append({"content": None, "tool_calls": [
            {"id": f"c{len(self.turns)}", "type": "function", "function": {"name": tool, "arguments": json.dumps(arguments)}}]})
        return self

    def say(self, text):
        self.turns.append({"content": text})
        return self

    def __call__(self, request):
        if request.url.path.endswith("/embeddings"):
            return httpx.Response(500)
        self.requests.append(json.loads(request.content))
        turn = self.turns.pop(0) if self.turns else 500
        return httpx.Response(turn) if isinstance(turn, int) else httpx.Response(200, json={"choices": [{"message": turn}]})

    @property
    def sent(self) -> str:
        return json.dumps(self.requests, ensure_ascii=False)

    def results(self) -> list[dict]:
        return [json.loads(m["content"]) for m in self.requests[-1]["messages"] if m["role"] == "tool"]


@pytest.fixture(autouse=True)
def fresh_limits():
    assistant_service._calls.clear()


@pytest.fixture
def platform():
    fake = Platform()

    async def override():
        client = PlatformClient(IDENTITY, httpx.MockTransport(fake))
        yield client
        await client.close()

    app.dependency_overrides[get_platform_client] = override
    yield fake
    app.dependency_overrides.pop(get_platform_client, None)


@pytest.fixture
def rules(monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")


@pytest.fixture
def llm(monkeypatch):
    monkeypatch.setattr(settings, "openrouter_api_key", "key")
    fake = ToolLLM()
    app.dependency_overrides[get_llm_client] = lambda: OpenRouterClient("key", "m", "https://llm.test/v1", 5, httpx.MockTransport(fake))
    yield fake
    app.dependency_overrides.pop(get_llm_client, None)


@pytest.fixture
def cvs(db_session):
    for candidate, title in ((AMIRA, "Développeuse Java"), (HIDDEN, "Développeur Kotlin"), (PAST, "Ingénieur backend")):
        save_parsed_cv(db_session, uuid.UUID(candidate), "0" * 64, CVParsingResult(
            skills=["Java"], languages=["Français"], education=[ParsedEducation(degree="Master", institution="ESPRIT", year=2019)],
            experiences=[ParsedExperience(title=title, company="Banque Zitouna", start_date=date(2020, 1, 1), end_date=None,
                                          description="Paiements en ligne")]))
    save_job_analysis(db_session, uuid.UUID(JAVA_JOB), "Développeur Java", "Java", JobAnalysisResult(
        required_skills=["Java"], experience_level=ExperienceLevel.JUNIOR, seniority=ExperienceLevel.JUNIOR))


def ask(message, **more):
    response = TestClient(app).post(URL, json={"message": message, **more}, headers=IDENTITY)
    assert response.status_code == 200, response.text
    return response.json()


def labels(answer):
    return [s["label"] for s in answer["sources"]]


# ───── Sans clé ─────

@pytest.mark.parametrize("engine, key, expected", [
    ("rules", None, {"engine": "rules", "limitation": "RULES_ENGINE"}),
    ("llm", None, {"engine": "rules", "limitation": "NO_KEY"}),
    ("llm", "key", {"engine": "llm", "limitation": None}),
])
def test_status_says_what_is_missing(monkeypatch, engine, key, expected):
    monkeypatch.setattr(settings, "ai_engine", engine)
    monkeypatch.setattr(settings, "openrouter_api_key", key)
    assert TestClient(app).get("/api/v1/ai/copilot/status").json() == expected


def test_strongest_candidates_with_reasons_and_sources(rules, platform):
    answer = ask("Qui sont les deux meilleurs candidats pour l'offre Développeur Java ?")
    assert (answer["engine"], answer["limitation"], answer["actions"]) == ("rules", "RULES_ENGINE", [])
    assert labels(answer) == ["Développeur Java", "Amira Trabelsi", "Candidat n°2"]
    amira, hidden = answer["sources"][1:]
    assert "score 82 %" in amira["detail"] and "test 90 % (réussi)" in amira["detail"] and "équipe 4.5/5" in amira["detail"]
    assert amira["evidence"] == ["Compétences : compétence Java présente (82)."]
    assert amira["applicationId"] == platform.amira["id"]
    assert (hidden["anonymous"], hidden["firstName"]) == (True, None)
    assert "Amira" not in answer["reply"]  # le nom vient de la source, que l'interface affiche
    assert {r.headers["x-auth-signature"] for r in platform.requests} == {"signed"}


def test_uses_the_offer_of_the_page_and_sets_aside_reviewed_scores(rules, platform):
    platform.reviews = [{"applicationId": platform.amira["id"], "outcome": "SCORE_SET_ASIDE"}]
    answer = ask("Qui sont les meilleurs ?", jobId=JAVA_JOB)
    assert labels(answer)[1] == "Candidat n°2"
    assert "score écarté par une revue humaine" in answer["sources"][3]["detail"]
    assert answer["sources"][3]["evidence"] == []


def test_the_test_decides_between_equal_scores(rules, platform):
    platform.bilel["matchScore"]["score"] = platform.hidden["matchScore"]["score"] = 82.0
    platform.tests[2]["score"] = 95
    assert labels(ask("Classe les candidats", jobId=JAVA_JOB))[1:] == ["Bilel Gharbi", "Amira Trabelsi", "Candidat n°2"]


def test_asks_which_offer_when_it_is_not_clear(rules, platform):
    answer = ask("Classe les candidats")
    assert answer["reply"].startswith("De quelle offre parlez-vous ?")
    assert labels(answer) == ["Développeur Java", "Commercial terrain"]
    assert "Aucune candidature à examiner" in ask("Les meilleurs candidats du poste Commercial terrain")["reply"]
    platform.offers = []
    assert "pas encore d'offre" in ask("Classe les candidats")["reply"]
    assert ask("Le point sur mes offres")["reply"] == "Aucune offre publiée en ce moment."


def test_prepares_a_refusal_for_those_who_failed_the_test(rules, platform):
    answer = ask("Rédige un refus bienveillant pour ceux qui ont échoué au test", jobId=JAVA_JOB)
    [action] = answer["actions"]
    assert (action["type"], action["status"], action["rejectionReason"]) == ("REJECT", "REJECTED", "SKILLS")
    assert [r["label"] for r in action["recipients"]] == ["Candidat n°2", "Bilel Gharbi"]
    assert "{prenom}" in action["message"] and "{offre}" in action["message"]
    assert "rien ne part sans votre confirmation" in answer["reply"]
    platform.tests = []
    assert "Personne à refuser" in ask("Refuse ceux qui ont raté le test", jobId=JAVA_JOB)["reply"]


def test_past_finalists_then_invitation(rules, platform, cvs):
    found = ask("Trouve d'anciens finalistes pour l'offre Développeur Java")
    assert labels(found) == ["Développeur Java", "Dora Hamdi"]
    assert "Finaliste pour « Ingénieur backend »" in found["sources"][1]["detail"]
    invited = ask("Invite-les", history=[{"role": "user", "text": "Trouve"}, {"role": "assistant", "text": found["reply"]}],
                  known=found["sources"])
    [action] = invited["actions"]
    assert (action["type"], action["jobId"], action["recipients"][0]["candidateId"]) == ("INVITE", JAVA_JOB, PAST)
    assert "Cherchez d'abord" in ask("Invite-les")["reply"]
    platform.names.pop(PAST)  # compte supprimé depuis
    assert "Aucun ancien finaliste" in ask("Anciens finalistes pour Développeur Java")["reply"]


def test_talent_search_overview_and_help(rules, platform):
    found = ask("Cherche quelqu'un qui a déjà fait du Java dans une banque")
    assert labels(found) == ["Dora Hamdi"]
    assert found["sources"][0]["kind"] == "TALENT"
    platform.talents = []
    assert "Aucun profil" in ask("Cherche un soudeur")["reply"]
    overview = ask("Où en sont mes offres ?")
    assert "2 offres publiées" in overview["reply"] and "clôture le 31/01/2027" in overview["reply"]
    assert "Je peux :" in ask("Bonjour")["reply"]


@pytest.mark.parametrize("message", ["Montre seulement les femmes", "les candidats de moins de 30 ans", "Classe par origine", "les plus jeunes"])
def test_never_sorts_people_by_protected_criteria(rules, platform, message):
    answer = ask(message, jobId=JAVA_JOB)
    assert "la loi l'interdit" in answer["reply"]
    assert answer["sources"] == []


def test_years_of_experience_are_not_an_age(rules, platform):
    assert "la loi" not in ask("Cherche un profil avec plus de 5 ans d'expérience en Java")["reply"]
    assert _count("les 4 meilleurs avec 5 ans", 3) == 4
    assert _count("un profil avec 10 ans", 3) == 3


def test_platform_failures_are_told(rules, platform):
    platform.down = True
    assert "ne répond pas" in ask("Classe les candidats")["reply"]
    response = TestClient(app).post(URL, json={"message": "Bonjour", "jobId": JAVA_JOB}, headers=IDENTITY)
    assert response.status_code == 503


def test_limits_the_number_of_messages(rules, platform):
    client = TestClient(app)
    codes = [client.post(URL, json={"message": "Bonjour"}, headers=IDENTITY).status_code for _ in range(21)]
    assert codes[-2:] == [200, 429]


# ───── Avec le LLM ─────

def test_llm_reads_with_tools_and_never_receives_a_name(llm, platform, cvs):
    java, amira, hidden = make_ref("O", JAVA_JOB), make_ref("C", platform.amira["id"]), make_ref("C", platform.hidden["id"])
    llm.call("list_offers", text="java").call("rank_candidates", offer=f"[{java}]", limit=2)
    llm.call("candidate_details", offer=java, candidate=amira).call("candidate_details", offer=java, candidate=hidden)
    llm.say(f"Je retiens {amira} (82 %, test 90 %), devant [{hidden}] et [C-00000000]. Il a 57 projets.")
    answer = ask("Les deux meilleurs pour Java ?")

    assert (answer["engine"], answer["limitation"]) == ("llm", None)
    assert answer["reply"].startswith(f"Je retiens [{amira}] (82 %, test 90 %)")
    assert "(référence inconnue)" in answer["reply"]
    assert answer["unverifiedNumbers"] == ["57"]
    assert labels(answer) == ["Amira Trabelsi", "Candidat n°2"]

    assert not any(secret in llm.sent for secret in ("Amira", "Trabelsi", "secret@example.com"))
    details, anonymous = llm.results()[-2:]
    assert details["cv"]["experiences"][0]["company"] == "Banque Zitouna"
    assert anonymous["identityHidden"] and anonymous["cv"]["experiences"] == [{"title": "Développeur Kotlin"}]
    assert "education" not in anonymous["cv"]
    assert llm.requests[0]["provider"] == {"data_collection": "deny"}


def test_llm_prepares_actions_that_only_the_recruiter_confirms(llm, platform):
    java = make_ref("O", JAVA_JOB)
    amira, bilel = make_ref("C", platform.amira["id"]), make_ref("C", platform.bilel["id"])
    llm.call("test_results", offer=java)
    llm.call("propose_refusal", offer=java, candidates=[bilel], message=f"Bonjour {{prenom}} [{bilel}], merci.", reason="SKILLS")
    llm.call("propose_move", offer=java, candidates=[amira], stage="entretien equipe")
    llm.call("propose_message", offer=java, candidates=[amira], message="Bonjour {prenom}").say("Tout est prêt à relire.")
    answer = ask("Refuse Bilel et fais avancer Amira", jobId=JAVA_JOB)
    refusal, move, message = answer["actions"]
    assert refusal["message"] == "Bonjour {prenom}, merci."
    assert (move["stageId"], move["status"], move["stageName"]) == (STAGE, "INTERVIEW", "Entretien équipe")
    assert message["recipients"][0]["firstName"] == "Amira"
    assert "Le recruteur regarde l'offre" in llm.requests[0]["messages"][0]["content"]


def test_llm_gets_its_mistakes_back(llm, platform):
    java, closed = make_ref("O", JAVA_JOB), make_ref("O", OLD_JOB)
    platform.amira["status"] = "ACCEPTED"
    amira = make_ref("C", platform.amira["id"])
    hidden = make_ref("C", platform.hidden["id"])
    llm.call("rank_candidates", offer="O-ffffffff").call("send_email", to="x").call("rank_candidates", offers=java)
    llm.call("propose_refusal", offer=java, candidates=[amira], message="x").say("Impossible.")
    ask("Refuse", jobId=JAVA_JOB)
    errors = [r["error"] for r in llm.results()]
    assert errors == ["Offre inconnue : utilise une référence O-… renvoyée par list_offers.", "Outil inconnu : send_email.",
                      "Arguments invalides pour cet outil.", "Ces candidatures sont déjà terminées."]
    llm.call("propose_refusal", offer=java, candidates=[], message="x").call("propose_message", offer=java, candidates=[hidden], message=" ")
    llm.call("propose_move", offer=java, candidates=[hidden], stage="Lune").call("propose_invitation", offer=closed, candidates=["T-00000000"])
    llm.say("Impossible.")
    ask("Refuse", jobId=JAVA_JOB)
    assert [r["error"] for r in llm.results()] == [
        "Aucun candidat choisi.", "Le message est vide.", "Étape inconnue. Étapes de cette offre : Entretien équipe.",
        "Publiez l'offre avant d'inviter des candidats."]
    llm.call("rank_candidates", offer=java).call("propose_invitation", offer=java, candidates=[hidden])
    llm.call("propose_invitation", offer=java, candidates=["T-00000000"]).call("propose_message", offer=java, candidates="C-1", message="x")
    llm.call("candidate_details", offer=java, candidate="C-00000000").say("Impossible.")
    ask("Invite", jobId=JAVA_JOB)
    errors = [r["error"] for r in llm.results()[1:]]
    assert "Une identité masquée" in errors[0] and "Profils inconnus : T-00000000" in errors[1]
    assert errors[2] == "Arguments invalides pour cet outil." and "ne sont pas des candidatures" in errors[3]


def test_llm_finds_people_by_name_except_hidden_ones(llm, platform, cvs):
    java = make_ref("O", JAVA_JOB)
    llm.call("find_applicant", offer=java, name="trabelsi").call("find_applicant", offer=java, name="Candidat")
    llm.call("search_applicants", offer=java, query="kotlin").call("search_talents", query="banque")
    llm.call("past_finalists", offer=java).say("Voilà.")
    ask("Que vaut Trabelsi ?")
    named, nobody, described, talents, finalists = llm.results()
    assert [c["ref"] for c in named["candidates"]] == [make_ref("C", platform.amira["id"])]
    assert nobody["candidates"] == [] and nobody["note"]
    assert described["candidates"][0]["identityHidden"]
    assert talents["talents"][0]["why"] == "Compétences : Java" and "Dora" not in json.dumps(talents)
    assert finalists["candidates"][0]["earlierOffer"] == "Ingénieur backend"


@pytest.mark.parametrize("prepare", [
    lambda llm: llm.turns.append(401),
    lambda llm: llm.say("  "),
    lambda llm: llm.turns.append({"content": None, "tool_calls": [{"id": "x"}]}),
    lambda llm: [llm.call("list_offers") for _ in range(6)],
])
def test_rules_answer_when_the_llm_fails(llm, platform, prepare):
    prepare(llm)
    answer = ask("Classe les candidats", jobId=JAVA_JOB)
    assert (answer["engine"], answer["limitation"]) == ("rules", "LLM_FAILED")
    assert "Amira Trabelsi" in labels(answer)


# ───── Détails ─────

def test_messages_never_carry_a_reference():
    assert clean_message("Bonjour [C-1a2b3c4d], merci O-1a2b3c4d.") == "Bonjour, merci."
    assert len(clean_message("a" * 3000)) == 2000


def test_forwards_only_the_signed_identity():
    request = type("R", (), {"headers": httpx.Headers({**IDENTITY, "Cookie": "x", "Authorization": "Bearer x"})})()
    assert identity_of(request) == {k.lower(): v for k, v in IDENTITY.items()}


@pytest.mark.parametrize("status, body, message", [
    (401, {}, "Votre session a expiré : renvoyez votre message."),
    (403, {"message": "Rejoignez d'abord une entreprise"}, "Rejoignez d'abord une entreprise"),
    (500, {"message": "NullPointerException"}, "Ces données sont momentanément indisponibles."),
])
def test_errors_of_the_services_are_readable(rules, status, body, message):
    async def override():
        yield PlatformClient(IDENTITY, httpx.MockTransport(lambda _: httpx.Response(status, json=body)))
    app.dependency_overrides[get_platform_client] = override
    try:
        assert ask("Classe les candidats")["reply"] == message
    finally:
        app.dependency_overrides.pop(get_platform_client, None)
