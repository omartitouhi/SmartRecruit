"""Lecture d'un CV en photo ou scanné (AI-CV-05) : Tesseract, exécuté sur place, en français et en anglais."""

import io
import threading
import time
from shutil import which
from subprocess import CalledProcessError, TimeoutExpired, run  # nosec B404

import pypdfium2 as pdfium
from PIL import Image, ImageOps

from app.core.config import settings

MAX_PAGES = 5
MAX_PIXELS = 40_000_000
# Côté le plus long de l'image lue : en dessous Tesseract manque de détails, au-dessus il ralentit sans mieux lire.
MIN_SIDE, MAX_SIDE = 2000, 3500
# Un texte lu au hasard dans une photo floue a peu de mots sûrs : il ne doit pas remplir un profil.
MIN_CONFIDENCE, SURE_CONFIDENCE, MIN_SURE_WORDS = 30, 60, 8

UNREADABLE = "Image illisible : reprenez la photo bien à plat, nette et éclairée, ou déposez un PDF."

# Un document à la fois : pdfium n'accepte qu'un fil d'exécution, et la mémoire du service est comptée.
_lock = threading.Lock()


class OcrError(Exception):
    """Aucun texte fiable n'a pu être lu ; le message s'adresse au candidat."""


def _prepare(image: Image.Image) -> bytes:
    """Image droite, sur fond blanc, en gris contrasté, à une taille que Tesseract lit bien."""
    image = ImageOps.exif_transpose(image)
    if image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info:
        image = image.convert("RGBA")
        image = Image.alpha_composite(Image.new("RGBA", image.size, "white"), image)
    image = ImageOps.autocontrast(image.convert("L"))
    longest = max(image.size)
    ratio = min(max(longest, MIN_SIDE), MAX_SIDE) / longest
    if ratio != 1:
        image = image.resize((max(1, round(image.width * ratio)), max(1, round(image.height * ratio))))
    out = io.BytesIO()
    image.save(out, "PNG", compress_level=1)
    return out.getvalue()


def _recognize(png: bytes, timeout: float) -> tuple[str, int]:
    """(texte ligne à ligne, nombre de mots sûrs) d'une page."""
    tesseract = which("tesseract")
    if not tesseract:
        raise OcrError("La lecture des images n'est pas disponible : déposez un PDF avec du texte ou un fichier Word.")
    try:
        done = run(  # nosec B603 : arguments fixes, l'image passe par l'entrée standard
            [tesseract, "stdin", "stdout", "-l", settings.ocr_languages, "tsv"],
            input=png, capture_output=True, timeout=timeout, check=True,
        )
    except TimeoutExpired as exc:
        raise OcrError("La lecture de l'image a pris trop de temps : déposez un PDF ou une photo plus simple.") from exc
    except CalledProcessError as exc:
        raise OcrError(UNREADABLE) from exc

    lines: dict[tuple[str, ...], list[str]] = {}
    sure = 0
    for row in done.stdout.decode("utf-8", "replace").splitlines()[1:]:
        # level, page, block, paragraph, line, word, left, top, width, height, conf, text
        cells = row.split("\t")
        if len(cells) != 12 or not cells[11].strip() or float(cells[10]) < MIN_CONFIDENCE:
            continue
        lines.setdefault(tuple(cells[1:5]), []).append(cells[11].strip())
        if float(cells[10]) >= SURE_CONFIDENCE and sum(c.isalpha() for c in cells[11]) >= 3:
            sure += 1
    return "\n".join(" ".join(words) for words in lines.values()), sure


def _read(pages) -> str:
    deadline = time.monotonic() + settings.ocr_timeout_seconds
    texts, sure = [], 0
    for page in pages:
        text, words = _recognize(_prepare(page), max(1.0, deadline - time.monotonic()))
        texts.append(text)
        sure += words
    if sure < MIN_SURE_WORDS:
        raise OcrError(UNREADABLE)
    return "\n".join(texts).strip()


def read_image(data: bytes) -> str:
    """Texte d'une photo PNG ou JPEG ; `OcrError` si elle est illisible."""
    try:
        with _lock, Image.open(io.BytesIO(data), formats=("PNG", "JPEG")) as image:
            if image.width * image.height > MAX_PIXELS:
                raise OcrError("L'image est trop grande : 40 millions de pixels au plus.")
            # JPEG : décodé directement à taille réduite, sans charger toute la photo.
            image.draft("L", (MAX_SIDE, MAX_SIDE))
            return _read([image])
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError) as exc:
        raise OcrError(UNREADABLE) from exc


def read_scanned_pdf(data: bytes) -> str:
    """Texte des premières pages d'un PDF sans couche de texte ; `OcrError` si elles sont illisibles."""
    try:
        with _lock, pdfium.PdfDocument(data) as document:
            pages = (document[i] for i in range(min(len(document), MAX_PAGES)))
            return _read(page.render(scale=min(300 / 72, 3000 / max(page.get_size())), grayscale=True).to_pil() for page in pages)
    except (pdfium.PdfiumError, OSError, ValueError, ZeroDivisionError) as exc:
        raise OcrError(UNREADABLE) from exc
