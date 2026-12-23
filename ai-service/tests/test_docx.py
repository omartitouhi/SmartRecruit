"""AI-CV-05 : texte des CV Word."""

import io
import zipfile

import pytest

from app.services.cv_parsing_service import CVTextExtractionError, extract_text_from_docx

NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def docx(body: str | bytes, name: str = "word/document.xml") -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr(name, body)
    return out.getvalue()


def test_paragraphs_become_lines():
    xml = (
        f"<w:document {NS}><w:body><w:p><w:r><w:t>Développeuse </w:t></w:r><w:r><w:t>Java</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>Tunis</w:t><w:tab/><w:t>2020</w:t></w:r></w:p></w:body></w:document>"
    )
    assert extract_text_from_docx(docx(xml)) == "Développeuse Java\nTunis 2020"


@pytest.mark.parametrize(
    "data",
    [
        b"PK\x03\x04 pas un zip",
        docx("<a/>", "autre.xml"),
        docx("<w:document"),
        docx(f'<!DOCTYPE x [<!ENTITY a "b">]><w:document {NS}/>'),
        docx(f"<w:document {NS}/>"),
    ],
)
def test_unreadable_documents_are_refused(data):
    with pytest.raises(CVTextExtractionError):
        extract_text_from_docx(data)


@pytest.mark.parametrize("encoding", ["utf-16", "cp037"])
def test_another_encoding_cannot_hide_a_dtd(encoding):
    xml = (f'<?xml version="1.0" encoding="{encoding}"?><!DOCTYPE x [<!ENTITY a "Un texte assez long pour un CV">]>'
           f"<w:document {NS}><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>")
    with pytest.raises(CVTextExtractionError):
        extract_text_from_docx(docx(xml.encode(encoding)))
