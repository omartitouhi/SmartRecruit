"""Critère « Langues » du matching (AI-MATCH-06), calculé par le code quel que soit le moteur.

Règles (reportées dans DATA_MODEL.md §4.1) : crédit de 1 si la langue est connue au niveau demandé ou
sans niveau connu (« à confirmer »), au prorata des rangs CECRL en dessous, 0 si elle est absente.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from app.schemas.common import CandidateLanguage, CVParsingResult
from app.schemas.enums import LanguageLevel
from app.services.grounding import fold, normalize

if TYPE_CHECKING:
    from app.services.job_analysis_service import AnalyzedJob

# A1 = 1 ... C2 = 6, NATIVE = 7.
LEVEL_RANKS: dict[LanguageLevel, int] = {level: rank for rank, level in enumerate(LanguageLevel, start=1)}

# Formes françaises et anglaises, sans accents ni majuscules. La langue des signes passe en premier :
# « Langue des signes française » n'est pas du français.
_ALIASES = [
    (key, re.compile(rf"\b(?:{pattern})\b")) for key, pattern in {
        "signes": r"langues? des signes|sign language|lsf",
        "francais": r"francais|french",
        "anglais": r"anglais|english",
        "arabe": r"arabe|arabic",
        "espagnol": r"espagnol|spanish|castillan|espanol",
        "allemand": r"allemand|german|deutsch",
        "italien": r"italien|italian|italiano",
        "portugais": r"portugais|portuguese",
        "neerlandais": r"neerlandais|hollandais|dutch",
        "chinois": r"chinois|chinese|mandarin",
        "japonais": r"japonais|japanese",
        "coreen": r"coreen|korean",
        "russe": r"russe|russian",
        "turc": r"turc|turkish",
        "polonais": r"polonais|polish",
        "roumain": r"roumain|romanian",
        "ukrainien": r"ukrainien|ukrainian",
        "grec": r"grec|greek",
        "suedois": r"suedois|swedish",
        "norvegien": r"norvegien|norwegian",
        "danois": r"danois|danish",
        "finnois": r"finnois|finlandais|finnish",
        "tcheque": r"tcheque|czech",
        "hongrois": r"hongrois|hungarian",
        "hebreu": r"hebreu|hebrew",
        "persan": r"persan|persian|farsi",
        "berbere": r"berbere|amazigh|berber|tamazight",
        "vietnamien": r"vietnamien|vietnamese",
    }.items()
]
_CEFR = re.compile(r"\b(a1|a2|b1|b2|c1|c2)\b")
_NATIVE = re.compile(r"\b(?:natif|native|maternelle|mother tongue)\b")


def language_key(name: str) -> str:
    """Clé de comparaison : « Anglais », « ENGLISH » et « Anglais (B2) » donnent la même."""
    folded = fold(name)
    known = next((key for key, pattern in _ALIASES if pattern.search(folded)), None)
    if known:
        return known
    base = _CEFR.sub("", re.split(r"[(:,–—]|\s-\s", folded)[0])
    return normalize(base) or base.strip()


def _stated_level(text: str) -> LanguageLevel | None:
    """Niveau écrit à côté de la langue dans le CV (« Anglais C1 »), None sinon."""
    folded = fold(text)
    if match := _CEFR.search(folded):
        return LanguageLevel(match[1].upper())
    return LanguageLevel.NATIVE if _NATIVE.search(folded) else None


def _best_levels(entries: Iterable[tuple[str, LanguageLevel | None]]) -> dict[str, LanguageLevel | None]:
    """Langue citée deux fois (« Anglais », « English ») : le niveau le plus élevé est gardé."""
    levels: dict[str, LanguageLevel | None] = {}
    for name, level in entries:
        key = language_key(name)
        if not key:
            continue
        current = levels.get(key)
        if current is None or (level is not None and LEVEL_RANKS[level] > LEVEL_RANKS[current]):
            levels[key] = level
    return levels


def known_languages(
    cv: CVParsingResult, candidate_languages: list[CandidateLanguage] | None = None
) -> dict[str, LanguageLevel | None]:
    """Langues du CV et du profil ; le niveau déclaré sur le profil l'emporte sur celui du CV."""
    known = _best_levels((text, _stated_level(text)) for text in cv.languages)
    for key, level in _best_levels((item.language, item.level) for item in candidate_languages or []).items():
        known[key] = level or known.get(key)
    return known


@dataclass(frozen=True)
class LanguageAssessment:
    name: str
    min_level: LanguageLevel
    known: bool
    level: LanguageLevel | None  # None si la langue est connue sans niveau (« à confirmer ») ou absente

    @property
    def credit(self) -> float:
        if not self.known:
            return 0.0
        if self.level is None:
            return 1.0
        return min(1.0, LEVEL_RANKS[self.level] / LEVEL_RANKS[self.min_level])


def assess_languages(job: AnalyzedJob, known: dict[str, LanguageLevel | None]) -> list[LanguageAssessment]:
    """Une évaluation par langue requise ; une langue demandée deux fois compte une fois, au niveau le plus élevé."""
    required: dict[str, tuple[str, LanguageLevel]] = {}
    for spec in job.required_languages:
        key = language_key(spec.language)
        name, level = required.get(key, (spec.language.strip(), spec.min_level))
        required[key] = (name, max(level, spec.min_level, key=LEVEL_RANKS.__getitem__))
    return [
        LanguageAssessment(name=name, min_level=min_level, known=key in known, level=known.get(key))
        for key, (name, min_level) in required.items()
    ]


def _level_label(level: LanguageLevel) -> str:
    return "langue maternelle" if level is LanguageLevel.NATIVE else level.value


def _names(assessments: list[LanguageAssessment]) -> str:
    return ", ".join(a.name for a in assessments)


def _explanation(assessments: list[LanguageAssessment]) -> str:
    found = [a for a in assessments if a.known]
    absent = [a for a in assessments if not a.known]
    total = len(assessments)
    if found:
        plural = "s" if len(found) > 1 else ""
        text = f"{len(found)} langue{plural} requise{plural} sur {total} connue{plural} ({_names(found)})"
    else:
        text = (f"Aucune des {total} langues requises n'est mentionnée" if total > 1
                else "La langue requise n'est pas mentionnée")
    below = [a for a in found if a.credit < 1]
    if below:
        details = ", ".join(f"{a.name} ({_level_label(a.level)}, attendu {_level_label(a.min_level)})" for a in below)
        text += f" ; niveau inférieur au minimum : {details}"
    unconfirmed = [a for a in found if a.level is None]
    if unconfirmed:
        details = ", ".join(f"{a.name} (attendu {_level_label(a.min_level)})" for a in unconfirmed)
        text += f" ; niveau à confirmer : {details}"
    if absent:
        text += f" ; manquante{'s' if len(absent) > 1 else ''} : {_names(absent)}"
    return text + "."


def languages_criterion(
    cv: CVParsingResult, job: AnalyzedJob, candidate_languages: list[CandidateLanguage] | None = None
) -> tuple[float | None, str]:
    """Sous-score (moyenne des crédits, sur 100) et explication, pour une offre avec langues requises.

    Aucune langue ni dans le profil ni dans le CV : donnée manquante, critère non évaluable (AI-MATCH-03).
    """
    known = known_languages(cv, candidate_languages)
    if not known:
        return None, "aucune langue n'est renseignée dans le profil ni dans le CV."
    assessments = assess_languages(job, known)
    return round(100 * sum(a.credit for a in assessments) / len(assessments), 1), _explanation(assessments)
