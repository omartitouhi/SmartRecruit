"""Matching, écart de compétences et recommandation par règles, sans LLM.

Les explications citent les éléments constatés dans le CV et l'offre ; le score global reste
calculé par `scoring.compute_global_score`, comme avec le LLM.
"""

from __future__ import annotations

import re
from datetime import date
from typing import TYPE_CHECKING

from dataclasses import dataclass

from app.schemas.common import (
    CandidateLanguage, CandidateRecommendation, CandidateRecommendationResult, CandidateSkill, CVParsingResult,
    Recommendation, RecommendationResult,
)
from app.schemas.enums import EducationLevel, ExperienceLevel, SkillLevel
from app.services.languages import languages_criterion
from app.services.rules_job import years_expected
from app.services.scoring import CRITERIA_WEIGHTS, compute_global_score, criteria_weights
from app.services.skills_catalog import extract_skills, skill_key

if TYPE_CHECKING:
    from app.services.job_analysis_service import AnalyzedJob
    from app.services.preferences import PreferenceFilter

MAX_RECOMMENDATIONS = 10
MAX_CANDIDATE_RECOMMENDATIONS = 20

_DEGREE_RANKS = [
    (8, r"doctorat|phd"),
    (5, r"master|mast[eè]re|ing[ée]nieur|mba|bac\s*\+\s*5"),
    (3, r"licence|license|bachelor|bac\s*\+\s*3|ma[iî]trise"),
    (2, r"bts|dut|deug|bac\s*\+\s*2|technicien\s+sup[ée]rieur"),
    (1, r"baccalaur[ée]at|\bbac\b"),
]
_DEGREE_NEEDED = {
    ExperienceLevel.JUNIOR: 2, ExperienceLevel.INTERMEDIATE: 3, ExperienceLevel.SENIOR: 5, ExperienceLevel.LEAD: 5,
}
# AI-MATCH-06 : diplôme minimum de l'offre, sur la même échelle que degree_rank ; il remplace _DEGREE_NEEDED.
MIN_EDUCATION_RANKS: dict[EducationLevel, int] = {
    EducationLevel.BAC: 1, EducationLevel.BAC_2: 2, EducationLevel.BAC_3: 3, EducationLevel.BAC_5: 5,
    EducationLevel.BAC_8: 8,
}
_MIN_EDUCATION_LABELS = {
    EducationLevel.BAC: "bac", EducationLevel.BAC_2: "bac +2", EducationLevel.BAC_3: "bac +3",
    EducationLevel.BAC_5: "bac +5", EducationLevel.BAC_8: "bac +8",
}
_EXPLICIT_YEARS = re.compile(r"\bbac(?:calaur[ée]at)?\s*\+\s*(\d)", re.IGNORECASE)


def degree_rank(degree: str) -> int | None:
    return next((rank for rank, pattern in _DEGREE_RANKS if re.search(pattern, degree, re.IGNORECASE)), None)


def _precise_degree_rank(degree: str) -> int | None:
    """degree_rank, mais « bac +N » écrit en toutes lettres l'emporte : degree_rank lit « Bac +4 » et « Bac +8 »
    comme un simple bac, ce qui les donnerait à tort sous le minimum. Réservé aux offres avec diplôme minimum,
    pour ne pas changer les scores des autres."""
    explicit = _EXPLICIT_YEARS.search(degree)
    return max(1, int(explicit[1])) if explicit else degree_rank(degree)


def experience_years(cv: CVParsingResult, today: date | None = None) -> float:
    """Durée cumulée des expériences, périodes qui se chevauchent comptées une seule fois."""
    today = today or date.today()
    periods = sorted((e.start_date, e.end_date or today) for e in cv.experiences)
    months, current_end = 0, None
    for start, end in periods:
        if current_end is None or start > current_end:
            months += (end.year - start.year) * 12 + end.month - start.month
            current_end = end
        elif end > current_end:
            months += (end.year - current_end.year) * 12 + end.month - current_end.month
            current_end = end
    return max(months, 0) / 12


def cv_skill_keys(cv: CVParsingResult) -> set[str]:
    """Compétences du CV, y compris celles citées dans les intitulés et descriptions d'expérience."""
    keys = {skill_key(s) for s in cv.skills}
    for experience in cv.experiences:
        keys.update(skill_key(s) for s in extract_skills(f"{experience.title} {experience.description}"))
    return keys


# ───── AI-MATCH-05 : compétences pondérées, niveaux et compétences obligatoires ─────

# Niveau déclaré par le candidat -> échelle 1..5 du niveau minimum des offres
# (1 notions, 2 débutant, 3 intermédiaire, 4 avancé, 5 expert). Reporté dans DATA_MODEL.md §4.1.
LEVEL_SCALE: dict[SkillLevel, int] = {
    SkillLevel.BEGINNER: 2, SkillLevel.INTERMEDIATE: 3, SkillLevel.ADVANCED: 4, SkillLevel.EXPERT: 5,
}
SCALE_LABELS = {1: "notions", 2: "débutant", 3: "intermédiaire", 4: "avancé", 5: "expert"}
# Plafond du score global quand une compétence obligatoire manque : jamais « compatible » (≥ 50).
MANDATORY_CAP = 49.0


@dataclass(frozen=True)
class SkillAssessment:
    name: str
    mandatory: bool
    weight: int
    min_level: int | None
    owned: bool
    level: int | None  # niveau du candidat sur l'échelle 1..5, None si non renseigné ("à confirmer")

    @property
    def credit(self) -> float:
        """1 si possédée au niveau attendu (ou niveau inconnu), au prorata si en dessous, 0 si absente."""
        if not self.owned:
            return 0.0
        if self.min_level is None or self.level is None or self.level >= self.min_level:
            return 1.0
        return self.level / self.min_level


def leveled_skills(candidate_skills: list[CandidateSkill] | None) -> dict[str, int]:
    """Compétences du profil dont le niveau est renseigné, par clé de comparaison."""
    return {skill_key(s.name): LEVEL_SCALE[s.level] for s in candidate_skills or [] if s.level is not None}


def owned_skill_keys(cv: CVParsingResult, candidate_skills: list[CandidateSkill] | None = None) -> set[str]:
    """Compétences du CV ; une compétence du profil compte aussi dès que son niveau est renseigné.

    Sans niveau (« à confirmer »), le profil n'ajoute rien : résultat identique à celui d'avant AI-MATCH-05.
    """
    return cv_skill_keys(cv) | set(leveled_skills(candidate_skills))


def assess_skills(
    cv: CVParsingResult, job: AnalyzedJob, candidate_skills: list[CandidateSkill] | None = None
) -> list[SkillAssessment]:
    """Une évaluation par compétence structurée de l'offre ; liste vide pour une offre sans poids."""
    owned = owned_skill_keys(cv, candidate_skills)
    levels = leveled_skills(candidate_skills)
    return [
        SkillAssessment(
            name=spec.name, mandatory=spec.mandatory, weight=spec.weight, min_level=spec.min_level,
            owned=skill_key(spec.name) in owned, level=levels.get(skill_key(spec.name)),
        )
        for spec in job.declared_skills
    ]


def weighted_skills_score(assessments: list[SkillAssessment]) -> float:
    """Somme des poids × crédit / somme des poids, sur 100 (poids égaux et niveaux atteints : la couverture)."""
    total = sum(a.weight for a in assessments)
    return round(100 * sum(a.weight * a.credit for a in assessments) / total, 1)


def missing_mandatory_skills(
    cv: CVParsingResult, job: AnalyzedJob, candidate_skills: list[CandidateSkill] | None = None
) -> list[str]:
    """Compétences obligatoires de l'offre absentes du profil (un niveau insuffisant n'en fait pas partie)."""
    return [a.name for a in assess_skills(cv, job, candidate_skills) if a.mandatory and not a.owned]


def _weighted_explanation(assessments: list[SkillAssessment]) -> str:
    covered = [a for a in assessments if a.owned]
    plural = "s" if len(covered) > 1 else ""
    total = len(assessments)
    if covered:
        explanation = (f"{len(covered)} compétence{plural} requise{plural} sur {total} présente{plural} "
                       f"({_list([a.name for a in covered])}), pondérées selon leur importance")
    else:
        explanation = (f"Aucune des {total} compétences requises n'est présente" if total > 1
                       else "La compétence requise n'est pas présente")
    mandatory = [a.name for a in assessments if a.mandatory and not a.owned]
    optional = [a.name for a in assessments if not a.mandatory and not a.owned]
    if mandatory:
        explanation += f" ; obligatoire{'s' if len(mandatory) > 1 else ''} manquante{'s' if len(mandatory) > 1 else ''} : {_list(mandatory)}"
    if optional:
        explanation += f" ; souhaitée{'s' if len(optional) > 1 else ''} manquante{'s' if len(optional) > 1 else ''} : {_list(optional)}"
    below = [f"{a.name} ({SCALE_LABELS[a.level]}, attendu {SCALE_LABELS[a.min_level]})"
             for a in assessments if a.owned and a.credit < 1]
    if below:
        explanation += f" ; niveau inférieur au minimum : {_list(below)}"
    return explanation + "."


def skill_gap_rules(cv: CVParsingResult, job: AnalyzedJob) -> list[str]:
    owned = cv_skill_keys(cv)
    missing: list[str] = []
    for skill in job.analysis.required_skills:
        if skill_key(skill) not in owned and skill not in missing:
            missing.append(skill)
    return missing


def _fmt_years(years: float) -> str:
    return f"{years:.1f}".replace(".", ",").removesuffix(",0")


def _list(items: list[str]) -> str:
    return ", ".join(items)


LEVEL_LABELS = {
    ExperienceLevel.JUNIOR: "junior", ExperienceLevel.INTERMEDIATE: "confirmé",
    ExperienceLevel.SENIOR: "senior", ExperienceLevel.LEAD: "lead",
}


def _years_phrase(years: float) -> str:
    return f"{_fmt_years(years)} an{'s' if years >= 2 else ''}"


def skills_criterion_rules(
    cv: CVParsingResult, job: AnalyzedJob, candidate_skills: list[CandidateSkill] | None = None
) -> tuple[float | None, str]:
    """Critère compétences. Offre avec compétences structurées : couverture pondérée et niveaux
    (AI-MATCH-05) ; sinon la couverture simple historique, inchangée."""
    if job.declared_skills:
        owned = owned_skill_keys(cv, candidate_skills)
        if not (cv.skills or owned):
            return None, "compétences non comparables."
        assessments = assess_skills(cv, job, candidate_skills)
        return weighted_skills_score(assessments), _weighted_explanation(assessments)
    required = job.analysis.required_skills
    owned = cv_skill_keys(cv)
    covered = [s for s in required if skill_key(s) in owned]
    missing = [s for s in required if s not in covered]
    if required and (cv.skills or owned):
        plural = "s" if len(covered) > 1 else ""
        if covered:
            explanation = f"{len(covered)} compétence{plural} requise{plural} sur {len(required)} présente{plural} dans le CV"
            explanation += f" ({_list(covered)})"
        else:
            explanation = (f"Aucune des {len(required)} compétences requises n'est présente dans le CV"
                           if len(required) > 1 else "La compétence requise n'est pas présente dans le CV")
        explanation += f" ; manque : {_list(missing)}." if missing else "."
        return round(100 * len(covered) / len(required), 1), explanation
    return None, "compétences non comparables."


def _minimum_education_criterion(cv: CVParsingResult, minimum: EducationLevel) -> tuple[float | None, str]:
    """AI-MATCH-06 : diplôme le plus élevé du candidat face au minimum de l'offre, au prorata en dessous.

    Un diplôme non reconnu n'est jamais annoncé comme inférieur : seul, il rend le critère non évaluable ;
    à côté d'un diplôme reconnu sous le minimum, il est signalé « à confirmer ».
    """
    label = _MIN_EDUCATION_LABELS[minimum]
    ranks = [(e.degree, _precise_degree_rank(e.degree)) for e in cv.education]
    known = [(degree, rank) for degree, rank in ranks if rank is not None]
    if not known:
        return None, f"niveau de diplôme non identifiable dans le CV, à confirmer (minimum demandé : {label})."
    top, best = max(known, key=lambda item: item[1])
    needed = MIN_EDUCATION_RANKS[minimum]
    if best >= needed:
        return 100.0, f"Diplôme le plus élevé : {top}, conforme au minimum demandé ({label})."
    explanation = f"Diplôme le plus élevé identifié : {top}, inférieur au minimum demandé ({label})"
    unknown = [degree for degree, rank in ranks if rank is None]
    if unknown:
        explanation += f" ; niveau non identifié, à confirmer : {_list(unknown)}"
    return round(100 * best / needed, 1), explanation + "."


def education_criterion_rules(cv: CVParsingResult, job: AnalyzedJob) -> tuple[float | None, str]:
    """Critère formation : diplôme minimum de l'offre s'il est fixé, sinon déduit du niveau d'expérience."""
    if job.min_education is not None:
        return _minimum_education_criterion(cv, job.min_education)
    level = job.analysis.experience_level
    ranks = [r for r in (degree_rank(e.degree) for e in cv.education) if r is not None]
    if not ranks:
        return None, "niveau de diplôme non identifiable dans le CV."
    best = max(ranks)
    top = next(e.degree for e in cv.education if degree_rank(e.degree) == best)
    return (min(100.0, round(100 * best / _DEGREE_NEEDED[level], 1)),
            f"Diplôme le plus élevé : {top}, pour un poste de niveau {LEVEL_LABELS[level]}.")


def match_criteria_rules(
    cv: CVParsingResult, job: AnalyzedJob, candidate_skills: list[CandidateSkill] | None = None,
    candidate_languages: list[CandidateLanguage] | None = None,
) -> dict[str, tuple[float | None, str]]:
    """Sous-score (0-100, None si non évaluable) et explication de chaque critère.

    Le critère `languages` n'est présent que pour une offre avec langues requises (AI-MATCH-06).
    """
    skills = skills_criterion_rules(cv, job, candidate_skills)

    level = job.analysis.experience_level
    expected = years_expected(level)
    if cv.experiences:
        years = experience_years(cv)
        score = 100.0 if years >= expected else round(100 * years / expected, 1)
        wanted = f"{_years_phrase(expected)} attendus" if expected else "aucune expérience exigée"
        experience = (score, f"{_years_phrase(years)} d'expérience cumulée pour un poste de niveau "
                             f"{LEVEL_LABELS[level]} ({wanted}).")
    else:
        experience = (None, "aucune expérience extraite du CV.")

    criteria = {"skills": skills, "experience": experience, "education": education_criterion_rules(cv, job)}
    if job.required_languages:
        criteria["languages"] = languages_criterion(cv, job, candidate_languages)
    return criteria


def rules_scores(
    cv: CVParsingResult, job: AnalyzedJob, candidate_skills: list[CandidateSkill] | None = None,
    criteria: dict[str, tuple[float | None, str]] | None = None,
) -> tuple[float, float] | None:
    """Score global par règles et le même avant plafonnement à MANDATORY_CAP (compétence obligatoire manquante).

    Mêmes poids que le matching ; None si seul le critère des langues est évaluable, ou aucun."""
    criteria = criteria or match_criteria_rules(cv, job, candidate_skills)
    sub_scores = {c: s for c, (s, _) in criteria.items() if s is not None}
    if not sub_scores.keys() & CRITERIA_WEIGHTS.keys():
        return None
    uncapped = compute_global_score(sub_scores, criteria_weights(with_languages="languages" in criteria))
    if criteria["skills"][0] is not None and missing_mandatory_skills(cv, job, candidate_skills):
        return min(uncapped, MANDATORY_CAP), uncapped
    return uncapped, uncapped


def recommend_rules(
    cv: CVParsingResult, jobs: list[AnalyzedJob], preferences: PreferenceFilter | None = None
) -> RecommendationResult:
    """Offres ayant au moins une compétence requise en commun, classées par le même score que le matching.

    AI-REC-05 : `preferences` ajuste chaque score (pénalités) et ajoute ses raisons avant le classement.
    À score égal (souvent MANDATORY_CAP), le score avant plafonnement départage.
    """
    owned = cv_skill_keys(cv)
    ranked = []
    for job in jobs:
        if not any(skill_key(s) in owned for s in job.analysis.required_skills):
            continue
        score, uncapped = rules_scores(cv, job)
        recommendation = Recommendation(job_id=job.job_id, score=score)
        ranked.append((preferences.adjust(recommendation, job) if preferences else recommendation, uncapped))
    ranked.sort(key=lambda item: (item[0].score, item[1]), reverse=True)
    return RecommendationResult(recommendations=[r for r, _ in ranked[:MAX_RECOMMENDATIONS]])


def recommend_candidates_rules(job: AnalyzedJob, cvs: dict) -> CandidateRecommendationResult:
    """Candidats classés pour une offre (AI-REC-04) avec le même score que le matching par règles.

    `cvs` associe l'identifiant du candidat à son CV analysé ; les candidats sans CV analysé n'y
    figurent pas et sont donc ignorés. 20 candidats au plus, score décroissant. À score égal (souvent
    MANDATORY_CAP), le score avant plafonnement départage : sinon les 20 seraient pris au hasard des identifiants.
    """
    ranked = []
    for candidate_id, cv in cvs.items():
        criteria = match_criteria_rules(cv, job)
        scores = rules_scores(cv, job, criteria=criteria)
        if scores is None:
            continue
        score, uncapped = scores
        owned = cv_skill_keys(cv)
        matched = [s for s in job.analysis.required_skills if skill_key(s) in owned]
        explanation = " ".join(text[0].upper() + text[1:] for _, text in criteria.values())
        ranked.append((CandidateRecommendation(
            candidate_id=candidate_id, score=score, matched_skills=matched, explanation=explanation,
        ), uncapped))
    ranked.sort(key=lambda item: (-item[0].score, -item[1], str(item[0].candidate_id)))
    return CandidateRecommendationResult(recommendations=[r for r, _ in ranked[:MAX_CANDIDATE_RECOMMENDATIONS]])
