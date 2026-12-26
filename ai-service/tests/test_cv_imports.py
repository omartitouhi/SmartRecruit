"""AI-IMPORT-01 — import de CV en masse."""

import io
import uuid
import zipfile
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.models import ImportedCv
from app.services import cv_import_service
from app.services.cv_import_service import read_contact
from app.services.job_analysis_service import save_job_analysis
from app.services.platform_client import PlatformClient, get_platform_client
from tests.samples import job

URL = "/api/v1/ai/cv-imports"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
client = TestClient(app)

AMIRA = """AMIRA BEN SALAH
Ingénieure logiciel
amira@mail.tn | +216 22 345 678
Compétences
Java, Spring Boot, Docker
Expériences
Développeuse backend, Acme, 2019 - 2023"""
KARIM = """Curriculum Vitae
Karim Trabelsi
karim@mail.tn
Compétences
Comptabilité, Sage"""


def docx(text: str) -> bytes:
    body = "".join(f"<w:p><w:r><w:t>{line}</w:t></w:r></w:p>" for line in text.splitlines())
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        # A fixed date (1980): otherwise the same text gives other bytes two seconds later.
        archive.writestr(zipfile.ZipInfo("word/document.xml"),
                         f'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>')
    return data.getvalue()


def send(text: str, name="cv.docx"):
    return client.post(URL, files={"file": (name, docx(text), DOCX)})


class Platform:
    def __init__(self):
        self.company = str(uuid.uuid4())
        self.jobs: dict[str, str] = {}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/companies/me"):
            return httpx.Response(200, json={"id": self.company}) if self.company else httpx.Response(404, json={"message": "Aucune entreprise"})
        return httpx.Response(200, json={"companyId": self.jobs[request.url.path.rsplit("/", 1)[1]]})


@pytest.fixture
def platform(monkeypatch, db_session):
    monkeypatch.setattr(settings, "ai_engine", "rules")
    fake = Platform()

    async def override():
        one = PlatformClient({}, httpx.MockTransport(fake))
        yield one
        await one.close()

    app.dependency_overrides[get_platform_client] = override
    yield fake
    app.dependency_overrides.pop(get_platform_client, None)


@pytest.mark.parametrize(("text", "file_name", "expected"), [
    (AMIRA, "x.pdf", ("Amira Ben Salah", "amira@mail.tn", "+216 22 345 678")),
    (KARIM, "x.pdf", ("Karim Trabelsi", "karim@mail.tn", None)),
    ("Développeur Java\n2019 - 2021 : Acme", "CV_sonia-gharbi_2024.pdf", ("Sonia Gharbi", None, None)),
    ("", "cv.pdf", ("Nom à compléter", None, None)),
])
def test_contact_details_come_from_the_cv_or_the_file_name(text, file_name, expected):
    contact = read_contact(text, file_name)
    assert (contact.full_name, contact.email, contact.phone) == expected


def test_import_spots_duplicates_and_keeps_the_newest_cv(platform):
    first = send(AMIRA).json()
    assert first["outcome"] == "CREATED"
    assert first["profile"]["fullName"] == "Amira Ben Salah"
    assert "Java" in first["profile"]["cv"]["skills"]
    assert send(AMIRA, "copie.docx").json()["outcome"] == "DUPLICATE"
    newer = send(AMIRA + "\nPython").json()
    assert (newer["outcome"], newer["profile"]["id"]) == ("UPDATED", first["profile"]["id"])
    send(AMIRA.replace("amira@", "a.bensalah@"))
    assert [p["sameName"] for p in client.get(URL).json()] == [True, True]


def test_profiles_are_ranked_for_an_offer_of_the_company(platform, db_session):
    send(AMIRA)
    send(KARIM)
    assert [p["score"] for p in client.get(URL).json()] == [None, None]
    offer = job(("Java", "Docker", "Kafka"))
    params = {"jobId": str(offer.job_id)}
    platform.jobs[str(offer.job_id)] = platform.company
    assert client.get(URL, params=params).status_code == 409
    save_job_analysis(db_session, offer.job_id, offer.title, offer.description, offer.analysis)
    best, last = client.get(URL, params=params).json()
    assert best["fullName"] == "Amira Ben Salah" and best["score"] > (last["score"] or 0)
    assert (best["matchedSkills"], best["missingSkills"]) == (["Java", "Docker"], ["Kafka"])
    platform.jobs[str(offer.job_id)] = str(uuid.uuid4())
    assert client.get(URL, params=params).status_code == 403


def test_contact_can_be_corrected_and_the_profile_deleted(platform):
    one = f"{URL}/{send(KARIM).json()['profile']['id']}"
    fixed = client.put(one, json={"fullName": " Karim T. ", "email": "", "phone": "71 000 000"}).json()
    assert (fixed["fullName"], fixed["email"], fixed["phone"]) == ("Karim T.", None, "71 000 000")
    assert client.put(one, json={"fullName": " "}).status_code == 422
    assert client.put(one, json={"fullName": "K", "email": "non"}).status_code == 422
    mine, platform.company = platform.company, str(uuid.uuid4())
    assert client.get(URL).json() == []
    assert client.put(one, json={"fullName": "Autre"}).status_code == 404
    client.delete(one)
    platform.company = mine
    assert len(client.get(URL).json()) == 1
    deleted = client.delete(one)
    assert deleted.status_code == 204
    assert client.get(URL).json() == []


def test_unreadable_file_full_company_and_no_company(platform, monkeypatch):
    assert client.post(URL, files={"file": ("a.txt", b"abc", "text/plain")}).status_code == 422
    assert client.post(URL, files={"file": ("a.docx", b"PK\x03\x04abc", DOCX)}).status_code == 422
    monkeypatch.setattr(cv_import_service, "MAX_PER_COMPANY", 0)
    assert send(KARIM).status_code == 409
    platform.company = None
    assert client.get(URL).status_code == 404


def test_old_imports_are_forgotten(platform, db_session):
    send(KARIM)
    db_session.query(ImportedCv).update({"imported_at": datetime.now(timezone.utc) - timedelta(days=731)})
    db_session.commit()
    assert client.get(URL).json() == []
    send(AMIRA)
    assert db_session.query(ImportedCv).count() == 1
