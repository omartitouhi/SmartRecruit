import io
import zipfile
import zlib
from collections.abc import Callable
from xml.etree import ElementTree  # nosec B405

from pypdf import PdfReader
from pypdf.errors import PdfReadError

from app.services.ocr_service import OcrError, read_image, read_scanned_pdf

MAX_CV_SIZE_BYTES = 5 * 1024 * 1024  # DATA_MODEL.md §1 : taille max CV = 5 Mo

# En dessous de ce seuil de caractères extraits, on considère qu'il n'y a pas de
# couche de texte exploitable (cas typique d'un CV scanné).
MIN_EXTRACTED_CHARS = 20


class CVTextExtractionError(Exception):
    """Le texte n'a pas pu être extrait du CV (fichier corrompu, protégé, ou
    sans texte lisible — ex. une photo floue)."""


def extract_text_from_pdf(data: bytes) -> str:
    """Extrait le texte brut d'un CV PDF (AI-CV-01).

    Sert de base à l'extraction structurée (compétences, expériences, diplômes)
    réalisée par AI-CV-02. Ne renvoie jamais de résultat partiel silencieux :
    tout PDF illisible lève `CVTextExtractionError`.
    """
    try:
        reader = PdfReader(io.BytesIO(data))
    except PdfReadError as exc:
        raise CVTextExtractionError("Fichier PDF invalide ou corrompu.") from exc

    if reader.is_encrypted:
        raise CVTextExtractionError("Le PDF est protégé par mot de passe.")

    pages_text: list[str] = []
    for page in reader.pages:
        try:
            pages_text.append(page.extract_text() or "")
        except Exception as exc:
            raise CVTextExtractionError("Échec de l'extraction du texte du PDF.") from exc

    text = "\n".join(pages_text).strip()
    # Sans couche de texte, c'est un scan : ses pages sont lues comme des images (AI-CV-05).
    return text if len(text) >= MIN_EXTRACTED_CHARS else _by_ocr(read_scanned_pdf, data)


def extract_text_from_image(data: bytes) -> str:
    """Texte d'un CV en photo, PNG ou JPEG (AI-CV-05)."""
    return _by_ocr(read_image, data)


def _by_ocr(read: Callable[[bytes], str], data: bytes) -> str:
    try:
        return read(data)
    except OcrError as exc:
        raise CVTextExtractionError(str(exc)) from exc


_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
# Une archive de 5 Mo peut en contenir des gigaoctets : au-delà, le document est refusé.
MAX_DOCX_XML_BYTES = 20 * 1024 * 1024


def extract_text_from_docx(data: bytes) -> str:
    """Texte d'un CV Word (AI-CV-05), un paragraphe par ligne, tableaux compris."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive, archive.open("word/document.xml") as document:
            xml = document.read(MAX_DOCX_XML_BYTES + 1)
    except (zipfile.BadZipFile, zlib.error, KeyError, RuntimeError, EOFError, OSError, ValueError) as exc:
        raise CVTextExtractionError("Fichier Word invalide, corrompu ou protégé.") from exc
    if len(xml) > MAX_DOCX_XML_BYTES:
        raise CVTextExtractionError("Fichier Word trop volumineux.")
    try:
        # Word écrit de l'UTF-8 et jamais de DTD : en refuser une écarte les attaques par entités. Le texte est décodé
        # avant ce contrôle, sinon un autre encodage (UTF-16) le contournerait.
        content = xml.decode("utf-8-sig")
        if "<!DOCTYPE" in content:
            raise CVTextExtractionError("Fichier Word invalide.")
        root = ElementTree.fromstring(content)  # nosec B314
    except (ElementTree.ParseError, ValueError, LookupError) as exc:
        raise CVTextExtractionError("Fichier Word invalide ou corrompu.") from exc

    lines: list[str] = []
    for paragraph in root.iter(f"{_W}p"):
        parts: list[str] = []
        for node in paragraph.iter():
            if node.tag == f"{_W}t":
                parts.append(node.text or "")
            elif node.tag == f"{_W}tab":
                parts.append(" ")
            elif node.tag in (f"{_W}br", f"{_W}cr"):
                parts.append("\n")
        lines.append("".join(parts))
    text = "\n".join(lines).strip()
    if len(text) < MIN_EXTRACTED_CHARS:
        raise CVTextExtractionError("Aucun texte exploitable trouvé dans le document Word.")
    return text
