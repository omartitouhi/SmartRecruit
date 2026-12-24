"""Lecture d'un CV en photo ou scanné (AI-CV-05) : Tesseract, exécuté sur place, en français et en anglais."""

import struct
import sys
import threading
import time
from collections.abc import Iterable
from shutil import which
from subprocess import CalledProcessError, TimeoutExpired, run  # nosec B404

from app.core.config import settings
from app.services import page_images

# Un texte lu au hasard dans une photo floue a peu de mots sûrs : il ne doit pas remplir un profil.
MIN_CONFIDENCE, SURE_CONFIDENCE, MIN_SURE_WORDS = 30, 60, 8

UNREADABLE = "Image illisible : reprenez la photo bien à plat, nette et éclairée, ou déposez un PDF."
TOO_SLOW = "La lecture de l'image a pris trop de temps : déposez un PDF ou une photo plus simple."
TOO_LARGE = "L'image est trop grande : 40 millions de pixels au plus."

# Un document à la fois : la mémoire du service est comptée.
_lock = threading.Lock()


class OcrError(Exception):
    """Aucun texte fiable n'a pu être lu ; le message s'adresse au candidat."""


def _images(data: bytes) -> list[bytes]:
    """Pages du PDF ou photo JPEG, prêtes pour Tesseract."""
    try:
        done = run(  # nosec B603 : notre propre module, le fichier passe par l'entrée standard
            [sys.executable, "-I", page_images.__file__], input=data, capture_output=True,
            timeout=settings.ocr_timeout_seconds, check=True,
        )
    except TimeoutExpired as exc:
        raise OcrError(TOO_SLOW) from exc
    except CalledProcessError as exc:
        # Un arrêt brutal de pdfium arrive aussi ici.
        raise OcrError(TOO_LARGE if exc.returncode == page_images.TOO_LARGE else UNREADABLE) from exc
    images, position = [], 0
    while position < len(done.stdout):
        size = struct.unpack_from(">I", done.stdout, position)[0]
        images.append(done.stdout[position + 4:position + 4 + size])
        position += 4 + size
    return images


def _recognize(image: bytes, timeout: float) -> tuple[str, int]:
    """(texte ligne à ligne, nombre de mots sûrs) d'une page."""
    tesseract = which("tesseract")
    if not tesseract:
        raise OcrError("La lecture des images n'est pas disponible : déposez un PDF avec du texte ou un fichier Word.")
    try:
        done = run(  # nosec B603 : arguments fixes, l'image passe par l'entrée standard
            [tesseract, "stdin", "stdout", "-l", settings.ocr_languages, "tsv"],
            input=image, capture_output=True, timeout=timeout, check=True,
        )
    except TimeoutExpired as exc:
        raise OcrError(TOO_SLOW) from exc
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


def _read(pages: Iterable[bytes]) -> str:
    deadline = time.monotonic() + settings.ocr_timeout_seconds
    texts, sure = [], 0
    for page in pages:
        text, words = _recognize(page, max(1.0, deadline - time.monotonic()))
        texts.append(text)
        sure += words
    if sure < MIN_SURE_WORDS:
        raise OcrError(UNREADABLE)
    return "\n".join(texts).strip()


def read_image(data: bytes) -> str:
    """Texte d'une photo PNG ou JPEG ; `OcrError` si elle est illisible."""
    if not data.startswith(b"\x89PNG"):
        return read_scanned_pdf(data)
    # Tesseract lit le PNG lui-même ; la taille est au début du fichier.
    if len(data) < 24:
        raise OcrError(UNREADABLE)
    width, height = struct.unpack_from(">II", data, 16)
    if width * height > page_images.MAX_PIXELS:
        raise OcrError(TOO_LARGE)
    with _lock:
        return _read([data])


def read_scanned_pdf(data: bytes) -> str:
    """Texte d'une photo JPEG ou des premières pages d'un PDF sans couche de texte ; `OcrError` si c'est illisible."""
    with _lock:
        return _read(_images(data))
