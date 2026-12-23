"""Assistant du recruteur pour ses offres : brouillon (AI-JOB-02), formulations à risque (AI-JOB-03),
attractivité (AI-JOB-04). Rien n'est stocké ni publié : le recruteur relit et décide.

Le brouillon a deux moteurs au même format ; une sortie du LLM qui cite une compétence du catalogue ou un nombre
absent de la demande est remplacée par celle des règles. Biais et attractivité sont toujours déterministes.
"""

from __future__ import annotations

import json
import logging
import re

from pydantic import BaseModel, ConfigDict, Field

from app.core.config import settings
from app.schemas.common import CamelModel
from app.schemas.enums import ContractType, ExperienceLevel, WorkMode
from app.services.llm_client import LLMError, OpenRouterClient
from app.services.preferences import CONTRACT_LABELS
from app.services.rules_job import years_expected
from app.services.skills_catalog import extract_skills, skill_key

log = logging.getLogger(__name__)

# ───── Brouillon (AI-JOB-02) ─────


class DraftRequest(CamelModel):
    title: str = Field(min_length=3, max_length=255, pattern=r"\S")
    skills: list[str] = Field(min_length=1, max_length=50)
    experience_level: ExperienceLevel
    contract_type: ContractType
    location: str | None = Field(None, max_length=255)


class JobDraft(CamelModel):
    """Mêmes sections que l'offre (BE-JOB-17) ; `skills` reprend les compétences demandées."""

    missions: str
    profile: str
    skills: list[str]
    engine: str


class _LLMDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    missions: str = Field(min_length=60, max_length=3000)
    profile: str = Field(min_length=30, max_length=2000)


_LEVEL_MISSIONS = {
    ExperienceLevel.JUNIOR: ["Monter en compétence avec l'appui de l'équipe"],
    ExperienceLevel.INTERMEDIATE: ["Prendre en charge des sujets de bout en bout, en autonomie"],
    ExperienceLevel.SENIOR: ["Contribuer aux choix techniques et partager votre expérience avec l'équipe"],
    ExperienceLevel.LEAD: ["Orienter les choix techniques et accompagner les membres de l'équipe"],
}

DRAFT_PROMPT = """Tu rédiges un brouillon d'offre d'emploi en français. Tu réponds UNIQUEMENT par un objet JSON :
{"missions": string, "profile": string}
- missions : une phrase d'introduction puis 4 à 6 missions, une par ligne, précédées de "- ".
- profile : les compétences et l'expérience attendues, une par ligne, précédées de "- ".
- N'utilise que les informations fournies : aucun salaire, avantage, chiffre, nom d'entreprise ou outil inventé.
- Formulation inclusive, sans critère d'âge, de genre, d'origine ou de situation familiale."""


def _bullets(items: list[str]) -> str:
    return "\n".join(f"- {item}" for item in items)


def draft_rules(request: DraftRequest) -> JobDraft:
    skills = list(dict.fromkeys(s.strip() for s in request.skills if s.strip()))
    place = f" à {request.location.strip()}" if request.location and request.location.strip() else ""
    intro = f"Nous recherchons une personne pour le poste de {request.title.strip()}{place}, en {CONTRACT_LABELS[request.contract_type]}."
    missions = [f"Réaliser les travaux du poste avec {skill}" for skill in skills[:3]]
    missions += ["Comprendre les besoins et proposer des solutions adaptées",
                 "Garantir la qualité de ce que vous livrez",
                 "Travailler avec les autres membres de l'équipe et rendre compte de l'avancement"]
    missions += _LEVEL_MISSIONS[request.experience_level]
    years = years_expected(request.experience_level)
    profile = [f"Pratique de {skill}" for skill in skills]
    profile.append(f"Environ {years} ans d'expérience sur un poste comparable" if years
                   else "Première expérience, stage ou projets personnels bienvenus")
    profile.append("Sens de l'organisation et du travail en équipe")
    return JobDraft(missions=f"{intro}\n\nVos missions :\n{_bullets(missions)}", profile=_bullets(profile),
                    skills=skills, engine="rules")


def _draft_grounded(output: _LLMDraft, source: str) -> bool:
    text = f"{output.missions}\n{output.profile}"
    known = {skill_key(s) for s in extract_skills(source)}
    numbers = set(re.findall(r"\d+", source))
    return (all(skill_key(s) in known for s in extract_skills(text))
            and all(n in numbers for n in re.findall(r"\d+", text)))


async def draft_job(request: DraftRequest, llm: OpenRouterClient) -> JobDraft:
    rules = draft_rules(request)
    if settings.ai_engine == "rules":
        return rules
    years = years_expected(request.experience_level)
    prompt = (f"Poste : {request.title}\nCompétences : {json.dumps(rules.skills, ensure_ascii=False)}\n"
              f"Niveau : {request.experience_level.value} (environ {years} ans d'expérience)\n"
              f"Contrat : {CONTRACT_LABELS[request.contract_type]}\nLieu : {request.location or 'non précisé'}")
    try:
        output = await llm.complete_json(DRAFT_PROMPT, prompt, _LLMDraft)
    except LLMError as exc:
        log.warning("Brouillon d'offre : sortie du LLM rejetée (%s), brouillon par règles", exc)
        return rules
    if not _draft_grounded(output, prompt):
        log.warning("Brouillon d'offre du LLM non fondé sur la demande, brouillon par règles")
        return rules
    return JobDraft(**output.model_dump(), skills=rules.skills, engine="llm")


# ───── Formulations à risque (AI-JOB-03) ─────


class BiasRequest(CamelModel):
    text: str = Field(min_length=1, max_length=60_000)


class BiasFinding(CamelModel):
    """`start`/`end` : position du passage dans le texte envoyé, en unités UTF-16 comme une chaîne JavaScript."""

    category: str  # AGE | GENDER | ORIGIN | FAMILY | HEALTH | APPEARANCE
    excerpt: str
    start: int
    end: int
    suggestion: str


class BiasResult(CamelModel):
    findings: list[BiasFinding]


# (catégorie, expression, reformulation) ; FR puis EN. Le contexte est exigé pour les mots ambigus
# (« équipe jeune », et non « jeune entreprise »).
_BIAS_RULES: list[tuple[str, re.Pattern, str]] = [(c, re.compile(p, re.IGNORECASE), s) for c, p, s in [
    ("AGE", r"\b(?:[ée]quipe|collaborateurs?|candidats?|profils?|personnes?)\s+(?:tr[èe]s\s+)?jeunes?\b(?:\s+et\s+dynamiques?)?",
     "Décrivez l'ambiance ou l'organisation sans parler d'âge : « équipe collaborative »."),
    ("AGE", r"\bjeunes?\s+(?:et\s+dynamiques?|dipl[ôo]m[ée]e?s?|candidats?|collaborateurs?|professionnels?|talents?|[ée]quipe)\b",
     "Indiquez l'expérience attendue plutôt que l'âge : « débutants acceptés »."),
    ("AGE", r"\b(?:[âa]g[ée]e?s?\s+de|entre)\s+\d{2}\s*(?:ans\s*)?(?:[àa]|et|-)\s*\d{2}\s*ans\b(?!\s+d.exp)",
     "Supprimez la limite d'âge : elle est discriminatoire. Indiquez l'expérience attendue."),
    ("AGE", r"\b(?:moins|plus)\s+de\s+\d{2}\s*ans\b(?!\s+d.exp)|\b[âa]ge\s+(?:maximum|maximal|minimum|limite)\b",
     "Supprimez la limite d'âge : elle est discriminatoire. Indiquez l'expérience attendue."),
    ("AGE", r"\bdigital\s+natives?\b", "Citez les outils à maîtriser plutôt qu'une génération."),
    ("AGE", r"\b(?:young|youthful)\s+(?:and\s+dynamic|team|professionals?|candidates?|talents?)\b|\brecent\s+graduates?\s+only\b",
     "Indiquez l'expérience attendue plutôt que l'âge."),
    ("GENDER", r"\b(?:homme|femme|gar[çc]on|(?:jeune\s+)?fille)s?\s+(?:de\s+terrain|souhait[ée]e?s?|uniquement|exclusivement|recherch[ée]e?s?)\b",
     "Utilisez une formulation neutre : « personne », ou l'intitulé suivi de H/F."),
    ("GENDER", r"\b(?:sexe|genre)\s*:?\s*(?:masculin|f[ée]minin|homme|femme)\b|\b(?:r[ée]serv[ée]e?s?\s+aux\s+(?:hommes|femmes))\b",
     "Le poste doit être ouvert à toutes et tous : supprimez cette condition."),
    ("GENDER", r"\bsecr[ée]taire\s+f[ée]minine\b|\bh[ôo]tesses?\b", "Utilisez un intitulé neutre : « chargé·e d'accueil »."),
    ("GENDER", r"\b(?:salesman|salesmen|chairman|rockstar|ninja|guys|manpower|he\s+will|his\s+duties)\b",
     "Utilisez un terme neutre : « salesperson », « chair », « expert », « they will »."),
    ("ORIGIN", r"\b(?:de\s+)?nationalit[ée]\s+(?!requise\s+par\s+la\s+loi)\w+|\bd.origine\s+\w+",
     "Demandez plutôt une autorisation de travail, si elle est nécessaire."),
    ("ORIGIN", r"\blangue\s+maternelle\b|\bnative\s+speakers?\b|\bmother\s+tongue\b",
     "Indiquez un niveau de langue : « anglais C1 »."),
    ("ORIGIN", r"\bsans\s+accent\b|\bwithout\s+(?:an\s+)?accent\b|\b(?:nationals|citizens)\s+only\b",
     "Indiquez un niveau de langue ou une autorisation de travail."),
    ("FAMILY", r"\bc[ée]libataires?\b|\bmari[ée]e?s?\b|\bsans\s+(?:enfants?|charges?\s+de\s+famille|attaches?)\b|\bsituation\s+familiale\b",
     "Décrivez la contrainte réelle du poste : horaires, déplacements."),
    ("FAMILY", r"\b(?:single|unmarried|married|no\s+children|without\s+children|childless)\b(?!\s+(?:page|point|source))",
     "Décrivez la contrainte réelle du poste : horaires, déplacements."),
    ("HEALTH", r"\b(?:bonne|excellente)\s+(?:sant[ée]|condition\s+physique)\b|\bable-bodied\b|\bsans\s+handicap\b",
     "Décrivez les gestes demandés (port de charges, station debout) et ouvrez le poste aux personnes handicapées."),
    ("APPEARANCE", r"\b(?:bonne|excellente)\s+pr[ée]sentation\b|\bphysique\s+(?:agr[ée]able|avantageux)\b|\bgood[- ]looking\b",
     "Décrivez la relation avec le public plutôt que l'apparence."),
]]


def _utf16(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


def find_bias(text: str) -> BiasResult:
    kept: list[tuple[int, int, str, str]] = []
    for category, pattern, suggestion in _BIAS_RULES:
        for match in pattern.finditer(text):
            if all(match.end() <= start or match.start() >= end for start, end, *_ in kept):
                kept.append((match.start(), match.end(), category, suggestion))
    return BiasResult(findings=[
        BiasFinding(category=category, excerpt=text[start:end], start=_utf16(text[:start]), end=_utf16(text[:end]),
                    suggestion=suggestion)
        for start, end, category, suggestion in sorted(kept)
    ])


# ───── Attractivité (AI-JOB-04) ─────


class AttractivenessRequest(CamelModel):
    title: str = Field(max_length=255)
    missions: str = Field(max_length=20_000)
    profile: str | None = Field(None, max_length=20_000)
    offer: str | None = Field(None, max_length=20_000)
    skills_count: int = Field(0, ge=0)
    mandatory_skills_count: int = Field(0, ge=0)
    salary_min: int | None = Field(None, ge=0)
    salary_max: int | None = Field(None, ge=0)
    work_mode: WorkMode | None = None
    benefits_count: int = Field(0, ge=0)
    recruitment_steps_count: int = Field(0, ge=0)


class Suggestion(CamelModel):
    """`field` : champ du formulaire à modifier ; `gain` : points gagnés une fois la suggestion suivie."""

    field: str
    message: str
    gain: int


class AttractivenessResult(CamelModel):
    score: int
    suggestions: list[Suggestion]


def score_attractiveness(offer: AttractivenessRequest) -> AttractivenessResult:
    """Score de 0 à 100 : 100 moins les points des critères non remplis (total des points : 100)."""
    words = len(offer.missions.split())
    title = offer.title.strip()
    checks = [
        (20, offer.salary_min is not None or offer.salary_max is not None, "salaryMin",
         "Indiquez une fourchette de salaire : c'est la première information recherchée."),
        (20, words >= 80, "missions", f"Détaillez les missions : {words} mots pour l'instant, visez-en 80 au moins."),
        (15, bool(offer.profile and offer.profile.strip()), "profile", "Décrivez le profil recherché."),
        (15, bool(offer.offer and offer.offer.strip()) or offer.benefits_count > 0, "offer",
         "Dites ce que vous offrez : avantages, formation, conditions de travail."),
        (10, 0 < offer.skills_count <= 10 and offer.mandatory_skills_count <= 6, "requiredSkills",
         "Trop de compétences découragent : gardez-en 10 au plus, dont 6 obligatoires." if offer.skills_count
         else "Ajoutez les compétences clés du poste."),
        (10, offer.recruitment_steps_count > 0, "recruitmentSteps", "Présentez les étapes du recrutement."),
        (5, 8 <= len(title) <= 80 and not title.isupper(), "title",
         "Choisissez un titre clair de 8 à 80 caractères, sans tout écrire en majuscules."),
        (5, words <= 600, "missions", "Raccourcissez les missions : au-delà de 600 mots, l'offre est peu lue."),
    ]
    missing = [Suggestion(field=field, message=message, gain=points) for points, ok, field, message in checks if not ok]
    return AttractivenessResult(score=100 - sum(s.gain for s in missing),
                                suggestions=sorted(missing, key=lambda s: -s.gain))
