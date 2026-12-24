"""CV en photo ou scannés (AI-CV-05)."""

import io
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest
import reportlab
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from app.core.config import settings
from app.main import app
from app.services import ocr_service, page_images
from app.services.cv_parsing_service import CVTextExtractionError, extract_text_from_image, extract_text_from_pdf
from app.services.ocr_service import OcrError, read_image, read_scanned_pdf

client = TestClient(app)
needs_tesseract = pytest.mark.skipif(shutil.which("tesseract") is None, reason="Tesseract n'est pas installé")

# Police accentuée livrée avec reportlab.
FONT = Path(reportlab.__file__).parent / "fonts" / "Vera.ttf"
CV = """Amira Trabelsi
Développeuse backend à Tunis
Expérience
Ingénieure logicielle chez Vermeg 2020 2024
Conception de services avec Java et PostgreSQL
Formation
Diplôme national en informatique INSAT 2020
Languages French English Arabic
"""


def photo(text: str = CV, fmt: str = "PNG", mode: str = "RGB", size=(1600, 1100), **options) -> bytes:
    image = Image.new(mode, size, (255, 255, 255, 0)[: len(mode)] if mode != "L" else 255)
    ImageDraw.Draw(image).multiline_text((80, 60), text, fill="black", font=ImageFont.truetype(FONT, 38), spacing=30)
    out = io.BytesIO()
    image.save(out, fmt, **options)
    return out.getvalue()


@pytest.fixture
def tesseract(monkeypatch):
    """Remplace le programme : renvoie les mots donnés, un couple (confiance, texte) par mot."""

    seen = []

    def answer(words, error=None):
        def run(command, input, timeout, **options):
            if "stdin" not in command:
                return subprocess.run(command, input=input, timeout=timeout, **options)
            assert input[:3] in (b"P5 ", b"\x89PN")
            seen.append(Image.open(io.BytesIO(input)).size)
            if error:
                raise error
            rows = [f"5\t1\t1\t1\t{1 + i // 3}\t{i}\t0\t0\t9\t9\t{conf}\t{text}" for i, (conf, text) in enumerate(words)]
            return subprocess.CompletedProcess(command, 0, "\n".join(["level\t...", *rows]).encode())

        monkeypatch.setattr(ocr_service, "which", lambda _: "/usr/bin/tesseract")
        monkeypatch.setattr(ocr_service, "run", run)
        return seen

    return answer


SURE = [(95, "Java")] * 9


def test_words_become_lines_and_doubtful_ones_are_dropped(tesseract):
    tesseract([*SURE, (12, "@#"), (45, "Tunis")])
    assert read_image(photo()) == "Java Java Java\nJava Java Java\nJava Java Java\nTunis"


@pytest.mark.parametrize("data", [
    photo(fmt="JPEG"), photo(mode="RGBA"), photo(mode="L", size=(4200, 900)), photo(fmt="JPEG", mode="L", size=(30, 4000)),
])
def test_every_kind_of_image_is_prepared(tesseract, data):
    tesseract(SURE)
    assert "Java" in read_image(data)


@pytest.mark.parametrize("orientation, size", [(None, (2000, 1375)), (1, (2000, 1375)), (3, (2000, 1375)), (6, (1375, 2000)), (8, (1375, 2000))])
def test_a_phone_photo_is_put_upright(tesseract, orientation, size):
    seen = tesseract(SURE)
    exif = Image.Exif()
    if orientation:
        exif[0x0112] = orientation
    read_image(photo(fmt="JPEG", exif=exif))
    assert seen == [size]


def test_a_damaged_exif_is_ignored():
    assert page_images.rotation(b"\xff\xd8\xffExif\x00\x00II*\x00\xff\xff\xff\x00") == 0


def test_a_photo_with_few_sure_words_is_unreadable(tesseract):
    tesseract([(41, "Jxva")] * 40 + [(95, "Tunis")])
    with pytest.raises(OcrError, match="illisible"):
        read_image(photo())


@pytest.mark.parametrize("error, message", [
    (subprocess.TimeoutExpired("tesseract", 1), "trop de temps"),
    (subprocess.CalledProcessError(1, "tesseract"), "illisible"),
])
def test_a_failure_of_the_program_is_explained(tesseract, error, message):
    tesseract([], error)
    with pytest.raises(OcrError, match=message):
        read_image(photo())


def test_without_the_program_another_format_is_suggested(monkeypatch):
    monkeypatch.setattr(ocr_service, "which", lambda _: None)
    with pytest.raises(OcrError, match="pas disponible"):
        read_image(photo())


def test_damaged_images_are_refused():
    for data in (b"\x89PNG\r\n\x1a\nrien", photo(fmt="JPEG")[:300], b"GIF89a"):
        with pytest.raises(OcrError, match="illisible"):
            read_image(data)


def test_huge_images_are_refused(monkeypatch):
    monkeypatch.setattr(page_images, "MAX_PIXELS", 1000)
    with pytest.raises(OcrError, match="trop grande"):
        read_image(photo())
    with pytest.raises(page_images.TooLargeError):
        page_images.images(photo(fmt="JPEG"))
    for code, message in ((page_images.TOO_LARGE, "trop grande"), (-11, "illisible")):
        def stop(command, returncode=code, **_):
            raise subprocess.CalledProcessError(returncode, command)

        monkeypatch.setattr(ocr_service, "run", stop)
        with pytest.raises(OcrError, match=message):
            read_image(photo(fmt="JPEG"))


def test_a_scanned_pdf_is_read_up_to_five_pages(tesseract):
    tesseract(SURE)
    pages = [Image.new("RGB", (800, 1100), "white")] * 7
    out = io.BytesIO()
    pages[0].save(out, "PDF", save_all=True, append_images=pages[1:])
    assert extract_text_from_pdf(out.getvalue()).count("Java") == 5 * len(SURE)
    with pytest.raises(OcrError):
        read_scanned_pdf(b"%PDF-1.4 rien")


def test_the_page_program_writes_each_image_after_its_size(monkeypatch):
    out = io.BytesIO()
    monkeypatch.setattr("sys.stdin", SimpleNamespace(buffer=io.BytesIO(photo(fmt="PDF"))))
    monkeypatch.setattr("sys.stdout", SimpleNamespace(buffer=out))
    assert page_images.main() == 0
    assert int.from_bytes(out.getvalue()[:4], "big") == len(out.getvalue()) - 4
    monkeypatch.setattr(page_images, "MAX_PIXELS", 1000)
    monkeypatch.setattr("sys.stdin", SimpleNamespace(buffer=io.BytesIO(photo(fmt="JPEG"))))
    assert page_images.main() == page_images.TOO_LARGE


def test_the_reason_reaches_the_caller(tesseract):
    tesseract([])
    response = client.post("/api/v1/ai/cv-parsing/parse", files={"file": ("cv.png", photo(), "image/png")})
    assert response.status_code == 422
    assert response.json()["message"] == ocr_service.UNREADABLE
    # Le type déclaré doit correspondre au contenu.
    response = client.post("/api/v1/ai/cv-parsing/parse", files={"file": ("cv.jpg", photo(), "image/jpeg")})
    assert response.status_code == 422


@needs_tesseract
@pytest.mark.parametrize("fmt", ["PNG", "JPEG", "PDF"])
def test_a_real_cv_is_read_in_french_and_english(fmt, monkeypatch):
    data = photo(fmt=fmt)
    text = extract_text_from_pdf(data) if fmt == "PDF" else extract_text_from_image(data)
    for expected in ("Amira Trabelsi", "Développeuse", "PostgreSQL", "Ingénieure", "Languages French English"):
        assert expected in text

    monkeypatch.setattr(settings, "ai_engine", "rules")
    media_type = {"PNG": "image/png", "JPEG": "image/jpeg", "PDF": "application/pdf"}[fmt]
    response = client.post("/api/v1/ai/cv-parsing/parse", files={"file": ("cv", data, media_type)})
    assert response.status_code == 200
    assert {"Java", "PostgreSQL"} <= set(response.json()["skills"])


@needs_tesseract
def test_a_real_photo_taken_sideways_is_read():
    upright = Image.open(io.BytesIO(photo()))
    exif = Image.Exif()
    exif[0x0112] = 6
    out = io.BytesIO()
    # Le capteur a enregistré l'image couchée ; l'orientation 6 demande un quart de tour à droite.
    upright.rotate(90, expand=True).save(out, "JPEG", exif=exif)
    assert "Amira Trabelsi" in extract_text_from_image(out.getvalue())


@needs_tesseract
def test_a_real_photo_without_text_is_refused():
    noise = Image.effect_noise((900, 900), 90)
    out = io.BytesIO()
    noise.save(out, "PNG")
    with pytest.raises(CVTextExtractionError, match="illisible"):
        extract_text_from_image(out.getvalue())
