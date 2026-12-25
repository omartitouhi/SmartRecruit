"""Offres d'autres sites (AI-TRACK-01) et simulation d'entretien dessus (AI-TRACK-02)."""

import asyncio
import json
import time
import uuid
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.routers.external_jobs import page_transport
from app.schemas.enums import ContractType, WorkMode
from app.services import assistant_service, web_page
from app.services.cv_store import save_parsed_cv
from app.services.external_job_service import read_date, read_deadline, read_rules, site_name
from app.services.llm_client import LLMError
from app.services.matching_service import InsufficientDataError
from app.services.platform_client import PlatformClient, get_platform_client
from app.services.web_page import PageError, fetch_page, html_to_text, is_public, read_html
from tests.samples import CV

client = TestClient(app)
URL = "/api/v1/ai/external-jobs/read"
CANDIDATE = str(uuid.uuid4())
HEADERS = {"X-Auth-User-Id": CANDIDATE}
LINK = "https://www.linkedin.com/jobs/view/123"

LINKEDIN = """Développeur Full Stack Java / Angular
Vermeg · Tunis, Tunisie (Hybride)
il y a 3 jours · 45 candidats
CDI
À propos de l’offre
Vous développez des applications avec Java, Spring Boot et Angular.
Salaire : 3 000 - 4 000 DT par mois
Date limite : 31 janvier 2027
"""
KEEJOB = """Entreprise : Sofrecom Tunisie
Poste : Ingénieur DevOps
Lieu de travail : Ariana
Stage de fin d'études (PFE), 2 jours de télétravail par semaine.
Compétences : Docker, Kubernetes et Terraform."""


@pytest.fixture(autouse=True)
def rules(monkeypatch):
    monkeypatch.setattr(settings, "ai_engine", "rules")
    assistant_service._calls.clear()


@pytest.fixture
def web(monkeypatch):
    """Faux Internet : `pages` par adresse, `hosts` par nom."""
    class Web:
        pages: dict = {}
        hosts: dict = {}
        seen: list = []

    fake = Web()
    fake.pages, fake.hosts, fake.seen = {}, {}, []

    async def resolve(host, port):
        found = fake.hosts.get(host, ["93.184.216.34"])
        if isinstance(found, Exception):
            raise found
        return found

    def answer(request):
        fake.seen.append(request)
        page = fake.pages[f"{request.url.scheme}://{request.headers['host']}{request.url.raw_path.decode()}"]
        if isinstance(page, Exception):
            raise page
        return page if isinstance(page, httpx.Response) else httpx.Response(200, html=page)

    monkeypatch.setattr(web_page, "resolve", resolve)
    fake.transport = httpx.MockTransport(answer)
    app.dependency_overrides[page_transport] = lambda: fake.transport
    yield fake
    app.dependency_overrides.pop(page_transport, None)


def read(**body):
    return client.post(URL, json=body, headers=HEADERS)


# ───── Texte collé ─────


def test_a_text_copied_from_linkedin_is_sorted_into_fields():
    found = read(text=LINKEDIN, url=LINK).json()
    assert found["title"] == "Développeur Full Stack Java / Angular"
    assert (found["company"], found["location"], found["source"], found["url"]) == ("Vermeg", "Tunis, Tunisie", "LinkedIn", LINK)
    assert (found["contractType"], found["workMode"], found["deadline"]) == ("CDI", "HYBRID", "2027-01-31")
    assert found["salary"] == "3 000 - 4 000 DT par mois"
    assert {"Java", "Spring Boot", "Angular"} <= set(found["skills"]) and found["engine"] == "rules"
    assert "Vous développez" in found["description"]


def test_labelled_lines_are_read_first():
    found = read_rules(KEEJOB)
    assert (found.title, found.company, found.location) == ("Ingénieur DevOps", "Sofrecom Tunisie", "Ariana")
    assert (found.contract_type, found.work_mode) == (ContractType.STAGE, WorkMode.HYBRID)
    assert found.salary is None and found.deadline is None


def test_nothing_is_invented():
    found = read_rules("Bonjour, voici un message sans rapport avec un emploi, écrit pour essayer.")
    assert [found.company, found.location, found.contract_type, found.work_mode, found.salary, found.deadline] == [None] * 6
    assert found.skills == []


def test_the_company_that_hires_and_a_known_city():
    found = read_rules("Talan Tunisie recrute un consultant BI à Sousse.\nConsultant BI\n100% remote, 2500€ par mois")
    assert (found.title, found.company, found.location) == ("Consultant BI", "Talan Tunisie", "Sousse")
    assert found.work_mode == WorkMode.REMOTE and found.salary == "2500€ par mois"
    assert read_rules("Nous recherche un commercial motivé pour notre équipe").company is None


@pytest.mark.parametrize("text, expected", [
    ("Postulez avant le 05/02/2027", date(2027, 2, 5)), ("Deadline: 2027-03-01", date(2027, 3, 1)),
    ("Candidatures jusqu’au 3 janvier", date(2027, 1, 3)), ("au plus tard le 30 décembre", date(2026, 12, 30)),
    ("Date limite : 31/02/2027", None), ("Date limite : bientôt", None), ("Publié le 05/02/2027", None)])
def test_deadlines(text, expected):
    assert read_deadline(text, date(2026, 12, 25)) == expected


def test_dates_and_sites():
    assert read_date("01/02/27", date(2026, 1, 1)) == date(2027, 2, 1)
    assert read_date("12 foo 2027", date(2026, 1, 1)) is None
    assert site_name("https://tn.indeed.com/x") == "Indeed"
    assert site_name("https://www.acme.tn/jobs/1") == "acme.tn"
    assert site_name("https://www.acme.tn/jobs/1", "Acme Carrières") == "Acme Carrières"
    assert site_name(None) is None


def test_a_link_or_a_text_is_needed():
    assert read().status_code == 422
    assert read(url="ftp://acme.tn/offre").status_code == 422
    assert read(text="court").status_code == 422
    assert client.post(URL, json={"text": LINKEDIN}).status_code == 422


def test_rate_limit():
    assert [read(text=LINKEDIN).status_code for _ in range(21)] == [200] * 20 + [429]


# ───── LLM ─────


def test_the_llm_only_copies_what_the_offer_says(monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    stub_llm.api_key = "k"
    stub_llm.reply({"title": "Développeur Full Stack Java", "company": "Google", "location": "Tunis", "contractType": "CDI",
                    "workMode": None, "salary": "9 000 DT", "skills": ["Java", "Cobol"], "deadline": "2029-01-31"})
    found = read(text=LINKEDIN).json()
    assert found["title"] == "Développeur Full Stack Java" and found["location"] == "Tunis"
    # Inventés par le modèle : les règles reprennent la main.
    assert (found["company"], found["salary"], found["deadline"]) == ("Vermeg", "3 000 - 4 000 DT par mois", "2027-01-31")
    assert found["skills"] == ["Java"] and found["engine"] == "llm" and found["workMode"] == "HYBRID"


def test_rules_answer_when_the_llm_fails_or_has_no_key(monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", "llm")
    stub_llm.api_key = None
    assert read(text=LINKEDIN).json()["engine"] == "rules" and not stub_llm.calls
    stub_llm.api_key, stub_llm.error = "k", LLMError("panne")
    assert read(text=LINKEDIN).json()["company"] == "Vermeg" and stub_llm.calls


# ───── Lien ─────


def posting(**more):
    return {"@context": "https://schema.org", "@graph": [{"@type": "WebSite", "name": "Site"}, {
        "@type": "JobPosting", "title": "Data Engineer", "description": "&lt;p&gt;Pipelines &lt;b&gt;Python&lt;/b&gt; et Spark.&lt;/p&gt;",
        "hiringOrganization": {"@type": "Organization", "name": "InstaDeep"}, "employmentType": ["FULL_TIME", "INTERN"],
        "jobLocation": [{"@type": "Place", "address": {"addressLocality": "Tunis", "addressRegion": "Tunis", "addressCountry": {"name": "TN"}}}],
        "jobLocationType": "TELECOMMUTE", "validThrough": "2027-02-15T23:59:00Z",
        "baseSalary": {"currency": "TND", "value": {"minValue": 4000, "maxValue": 5000, "unitText": "MONTH"}}, **more}]}


def page(data, body="<p>Connectez-vous</p>"):
    return f"<html><head><title>Offre</title><script type='application/ld+json'>{json.dumps(data)}</script></head><body>{body}</body></html>"


def test_the_structured_data_of_a_page_is_used(web):
    web.pages[LINK] = page(posting())
    found = read(url=LINK).json()
    assert (found["title"], found["company"], found["location"]) == ("Data Engineer", "InstaDeep", "Tunis, TN")
    assert (found["contractType"], found["workMode"], found["deadline"]) == ("STAGE", "REMOTE", "2027-02-15")
    assert found["salary"] == "4000 à 5000 TND par mois" and found["source"] == "LinkedIn" and found["url"] == LINK
    assert found["description"] == "Pipelines Python et Spark." and set(found["skills"]) >= {"Python", "Spark"}
    # La connexion part vers l'adresse vérifiée, avec le nom demandé pour le certificat.
    assert web.seen[0].url.host == "93.184.216.34" and web.seen[0].extensions["sni_hostname"] == "www.linkedin.com"


def test_incomplete_structured_data_does_not_break_the_reading(web):
    web.pages[LINK] = page(posting(hiringOrganization="Acme", jobLocation={"address": "Sfax"}, jobLocationType=None, employmentType=None,
                                   baseSalary={"currency": "TND", "value": 3000}, validThrough="bientôt"))
    found = read(url=LINK).json()
    assert (found["company"], found["location"], found["salary"], found["deadline"]) == ("Acme", "Sfax", "3000 TND", None)
    web.pages[LINK] = page(posting(baseSalary={"value": {}}, jobLocation=[], hiringOrganization=[], description=None))
    assert read(url=LINK).json()["salary"] is None


def test_a_page_without_structured_data_is_read_as_text(web):
    text = "".join(f"<li>Mission {i} : développer des services Java avec Spring Boot pour nos clients.</li>" for i in range(8))
    web.pages["https://acme.tn/offre"] = httpx.Response(302, headers={"location": "/offre/1"})
    web.pages["https://acme.tn/offre/1"] = (
        "<title>Développeur Java</title><meta property='og:site_name' content='Acme'><nav>Menu Accueil</nav>"
        f"<script type='application/ld+json'>{{cassé</script><h1>Développeur Java</h1><p>CDI à Sfax</p><ul>{text}</ul>")
    found = read(url="https://acme.tn/offre").json()
    assert (found["title"], found["location"], found["contractType"], found["source"]) == ("Développeur Java", "Sfax", "CDI", "Acme")
    assert "Menu Accueil" not in found["description"] and "- Mission 3" in found["description"]


def test_a_login_page_asks_for_the_text(web):
    web.pages[LINK] = "<title>LinkedIn</title><p>Identifiez-vous pour voir cette offre.</p>"
    refused = read(url=LINK)
    assert refused.status_code == 422 and "collez-le ici" in refused.json()["message"]


@pytest.mark.parametrize("answer, message", [
    (httpx.Response(403), "refuse"), (httpx.Response(200, content=b"%PDF", headers={"content-type": "application/pdf"}), "page web"),
    (httpx.ConnectError("non"), "ne répond pas"), (httpx.Response(200, html="x" * 3_000_001), "trop lourde"),
    (httpx.Response(302, headers={"location": LINK}), "sans fin")])
def test_unreadable_pages(web, answer, message):
    web.pages[LINK] = answer
    refused = read(url=LINK)
    assert refused.status_code == 422 and message in refused.json()["message"]


@pytest.mark.parametrize("address", ["127.0.0.1", "10.0.0.5", "172.18.0.3", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1",
                                     "224.0.0.1", "::1", "::ffff:127.0.0.1", "fd00::1", "fe80::1%eth0", "64:ff9b::7f00:1", "2002:7f00:1::"])
def test_internal_addresses_are_never_called(web, address):
    assert not is_public(address)
    web.hosts["interne.test"] = ["93.184.216.34", address]
    assert read(url="https://interne.test/").status_code == 422 and web.seen == []


def test_a_redirection_to_the_internal_network_is_refused(web):
    web.hosts["localhost"] = ["127.0.0.1"]
    web.pages["https://acme.tn/"] = httpx.Response(302, headers={"location": "http://localhost/admin"})
    assert read(url="https://acme.tn/").status_code == 422 and len(web.seen) == 1


@pytest.mark.parametrize("url", ["https://user:pass@acme.tn/", "http://acme.tn:8080/", "https://acme.tn:99999/", "file:///etc/passwd"])
def test_only_plain_web_addresses(web, url):
    with pytest.raises(PageError):
        asyncio.run(fetch_page(url, web.transport))
    assert web.seen == []


def test_an_unknown_site(web):
    web.hosts["rien.test"] = OSError("inconnu")
    assert "introuvable" in read(url="https://rien.test/").json()["message"]
    assert is_public("2606:4700::1111")


def test_html_is_turned_into_lines():
    assert html_to_text("<p>A&nbsp;b</p><ul><li>c<li>d</ul><script>x</script>") == "A b\n\n- c\n- d"
    assert html_to_text("Un texte simple") == "Un texte simple"
    # Une balise ignorée mal fermée ne cache pas la suite.
    assert "visible" in read_html("<nav><button>menu</nav><p>visible</p>", LINK).text


# ───── Simulation d'entretien ─────

TRACKED = str(uuid.uuid4())
PRACTICE = "/api/v1/ai/interview/practice"
ANSWER = "Chez Acme, j'ai migré une API Java. " * 8 + "Délai réduit de 30 %."


@pytest.fixture
def platform(db_session):
    save_parsed_cv(db_session, uuid.UUID(CANDIDATE), "x", CV)
    seen = []

    def answer(request):
        seen.append(request)
        if request.url.path != f"/api/v1/applications/tracked/{TRACKED}":
            return httpx.Response(404, json={"message": "Cette candidature suivie n'existe pas ou a été supprimée."})
        return httpx.Response(200, json={"title": "Développeur Java", "description": "Senior, Java", "skills": ["Java", "Kafka", "java"]})

    app.dependency_overrides[get_platform_client] = lambda: PlatformClient(HEADERS, httpx.MockTransport(answer))
    yield seen
    app.dependency_overrides.pop(get_platform_client, None)


def post(path="", **body):
    return client.post(PRACTICE + path, headers=HEADERS, json={"jobId": TRACKED, "external": True, **body})


def test_an_interview_on_an_offer_of_another_site(platform):
    questions = post().json()["questions"]
    assert len(questions) == 5 and any("Kafka" in q["skills"] for q in questions)
    assert platform[0].headers["x-auth-user-id"] == CANDIDATE
    first = {"category": questions[0]["category"], "question": questions[0]["question"], "skills": questions[0]["skills"], "answer": ANSWER}
    assert post("/next", exchanges=[first]).json()["question"]["question"]
    item = {k: first[k] for k in ("question", "skills", "answer")}
    rated = post("/feedback", answers=[item]).json()["answers"][0]
    assert post("/video/answer", **item).status_code == 200
    report = post("/reports", mode="WRITTEN", save=True, exchanges=[{**first, "score": rated["score"]}]).json()
    assert report["external"] is True and report["jobTitle"] == "Développeur Java"
    assert client.get(f"{PRACTICE}/reports", headers=HEADERS).json()[0]["external"] is True


def test_the_offer_of_someone_else_or_a_stopped_service(platform):
    assert post(jobId=str(uuid.uuid4())).status_code == 404

    def stopped(_):
        raise httpx.ConnectError("arrêté")

    app.dependency_overrides[get_platform_client] = lambda: PlatformClient(HEADERS, httpx.MockTransport(stopped))
    assert post().status_code == 503


@pytest.mark.parametrize("piece", ["-\n+\n", "\n\n-\n\n+", "A · (", "lieu :\n", "date limite ", "100 000 "])
def test_repetitive_text_is_read_quickly(piece):
    started = time.perf_counter()
    read_rules("Développeur\n" + piece * (20_000 // len(piece)))
    assert time.perf_counter() - started < 1.5


@pytest.mark.parametrize("path", ["/tracked/../me", "/tracked/a?b=1", "/tracked/a#b", "/tracked/%2e%2e", "@evil.test"])
def test_an_identifier_never_reaches_another_endpoint(path):
    with pytest.raises(ValueError, match="Chemin refusé"):
        asyncio.run(PlatformClient({}).applications(path))


# ───── Score et lettre (AI-TRACK-03, AI-TRACK-04) ─────


def about(what, tracked=TRACKED):
    return client.post(f"/api/v1/ai/external-jobs/{tracked}/{what}", headers=HEADERS)


def test_the_cv_is_compared_with_an_offer_of_another_site(platform):
    found = about("match").json()
    assert 0 < found["match"]["score"] <= 100 and found["match"]["criteria"] and found["match"]["engine"] == "rules"
    assert found["missingSkills"] == ["Kafka"]
    letter = about("cover-letter").json()
    assert "Développeur Java" in letter["letter"] and letter["matchedSkills"] == ["Java"]


def test_score_and_letter_need_a_cv_and_ones_own_offer(platform, db_session, monkeypatch):
    assert about("match", uuid.uuid4()).status_code == 404
    monkeypatch.setattr("app.routers.external_jobs.find_parsed_cv", lambda *_: None)
    assert about("cover-letter", uuid.uuid4()).status_code == 404
    refused = about("cover-letter")
    assert refused.status_code == 422 and "CV" in refused.json()["message"]
    monkeypatch.setattr("app.routers.external_jobs.allow_message", lambda _: False)
    assert about("match").status_code == 429


def test_an_offer_that_says_nothing_has_no_score(platform, monkeypatch):
    async def nothing(*_):
        raise InsufficientDataError("Rien à comparer.")

    monkeypatch.setattr("app.routers.external_jobs.score_match", nothing)
    assert about("match").status_code == 422
