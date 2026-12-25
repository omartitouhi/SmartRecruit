"""Signes d'une offre douteuse (AI-TRACK-07) : demande d'argent, de papiers ou de coordonnées bancaires, gains promis, contact opaque.

Des règles seulement, phrase par phrase : chaque alerte montre le passage qui l'explique. Une alerte invite à vérifier, elle n'accuse pas :
une offre honnête peut en avoir une, et une offre sans alerte n'est pas garantie.
"""

from __future__ import annotations

import re

from app.schemas.common import CamelModel
from app.services.grounding import fold

MAX_QUOTE = 200
_NO_EXPERIENCE = re.compile(r"\b(?:sans|aucune) experience\b|\bpas d'experience\b|\bno experience\b|\bdebutants? accepte")
# Au-delà, par mois, en dinars ou en euros : improbable sans expérience, ou dans tous les cas.
_HIGH_FOR_A_BEGINNER = 8_000
_HIGH_FOR_ANYONE = 30_000


class OfferWarning(CamelModel):
    code: str
    title: str
    advice: str
    quote: str


_PAID_BY_EMPLOYER = re.compile(r"pris(?:e|es)? en charge|rembours|\boffert|a notre charge|\bcouvert|\b(?:aucun|sans|pas de|jamais|no|never)\b")
_RULES: list[tuple[str, str, str, str]] = [
    ("PAYMENT", "On vous demande de l'argent",
     "Un employeur ne fait jamais payer une candidature. N'envoyez rien.",
     r"\bfrais (?:de |d')?(?:dossier|inscription|formation|traitement|visa|adhesion|candidature|recrutement)\b"
     r"|(?:vous dev(?:ez|rez)|merci de|veuillez|il faut|pour (?:valider|confirmer|reserver))[^.]{0,60}\b(?:payer|verser|regler|virer|acheter)\b"
     r"|\bwestern union\b|\bmoneygram\b|\bcartes? cadeaux?\b|\bgift cards?\b|\bmandat (?:minute|postal)\b"
     r"|\b(?:registration|application|processing|training) fees?\b|\bpay a (?:fee|deposit)\b"),
    ("PERSONAL_DATA", "On vous demande des données sensibles",
     "Pièce d'identité et coordonnées bancaires ne se donnent qu'après la signature du contrat.",
     r"\b(?:envoye[rz]|envoi|transmett|communiqu|fourni|joindre|send|provide)[^.]{0,60}(?:\brib\b|\bcin\b|carte (?:bancaire|d'identite)"
     r"|coordonnees bancaires|passeport|mot de passe|\bbank (?:details|account)|\bpassport\b|\bid card\b)"),
    ("EASY_MONEY", "Des gains promis d'avance",
     "Demandez le salaire fixe, le type de contrat et le nom de l'employeur par écrit.",
     r"\bgagnez\b[^.]{0,40}\d|\brevenus? (?:garantis?|illimites?|passifs?)\b|\bargent facile\b|\bindependance financiere\b"
     r"|\bearn up to\b|\beasy money\b|\bunlimited (?:income|earnings)\b"),
    ("PYRAMID", "Une rémunération qui dépend de personnes à recruter",
     "Vérifiez que le salaire vient d'un vrai travail, pas de l'inscription d'autres personnes.",
     r"\bmarketing (?:de reseau|relationnel)\b|\bmlm\b|\bmulti-?niveau"
     r"|\brecrut\w{1,5} (?:de nouveaux|d'autres|vos) (?:membres|vendeurs|distributeurs|amis|proches)\b|\bnetwork marketing\b"),
    ("CONTACT", "Un contact qui ne permet pas d'identifier l'entreprise",
     "Cherchez le site et le numéro de l'entreprise vous-même, puis demandez-lui si l'offre existe.",
     r"@(?:gmail|yahoo|hotmail|outlook|live)\.|\b(?:contact\w{0,5}|ecri\w{0,5}|envoye\w{0,3}|postule\w{0,3}|apply|message)\b[^.]{0,60}\b(?:whatsapp|telegram)\b"
     r"|\b(?:bit\.ly|tinyurl\.com|cutt\.ly|t\.me|wa\.me)/"),
]
_COMPILED = [(code, title, advice, re.compile(pattern)) for code, title, advice, pattern in _RULES]


def _monthly(salary: str) -> float:
    """Plus haut montant mensuel annoncé, en dinars ou en euros ; 0 s'il ne se lit pas."""
    text = fold(salary)
    if not re.search(r"\bdt\b|\btnd\b|dinar|€|\beur", text):
        return 0
    compact = re.sub(r"(?<=\d)[ .,\u00a0\u202f](?=\d{3}(?!\d))", "", text)
    amounts = [float(n) * (1000 if k else 1) for n, k in re.findall(r"(\d{1,9})(?:[.,]\d{1,2})?\s?(k\b)?", compact)]
    highest = max(amounts, default=0)
    return highest / 12 if re.search(r"\ban(?:s|nee|nuel)?\b|\byear", text) else highest


def warnings_of(text: str, salary: str | None = None) -> list[OfferWarning]:
    found: dict[str, OfferWarning] = {}
    for sentence in re.split(r"\n+|(?<=[.!?])\s+", text):
        plain = fold(sentence).replace("’", "'")
        for code, title, advice, pattern in _COMPILED:
            if code not in found and pattern.search(plain) and not (code == "PAYMENT" and _PAID_BY_EMPLOYER.search(plain)):
                found[code] = OfferWarning(code=code, title=title, advice=advice, quote=sentence.strip()[:MAX_QUOTE])
    monthly = _monthly(salary or "")
    if monthly > _HIGH_FOR_ANYONE or (monthly > _HIGH_FOR_A_BEGINNER and _NO_EXPERIENCE.search(fold(text).replace("’", "'"))):
        found["SALARY"] = OfferWarning(code="SALARY", title="Un salaire très élevé pour ce poste", quote=(salary or "")[:MAX_QUOTE],
                                       advice="Comparez-le à d'autres offres et demandez comment il est calculé.")
    return list(found.values())
