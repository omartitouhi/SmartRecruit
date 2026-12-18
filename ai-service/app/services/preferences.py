"""Préférences du candidat appliquées aux recommandations d'offres (AI-REC-05).

Règles (reportées dans DATA_MODEL.md §4.7) :
- contrat ou mode de travail hors des choix du candidat -> offre exclue ;
- ville hors de ses villes (offre non 100 % télétravail) -> exclue, ou score × 0,85 s'il accepte de déménager ;
- salaire proposé (maximum, sinon minimum) sous 80 % du salaire attendu -> score × 0,6 ;
- une préférence non renseignée, ou une caractéristique inconnue de l'offre, ne pénalise rien.
Sans préférence, les recommandations sont strictement inchangées.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from app.schemas.common import CandidatePreferences, Recommendation
from app.schemas.enums import ContractType, WorkMode
from app.services.grounding import normalize

if TYPE_CHECKING:
    from app.services.job_analysis_service import AnalyzedJob

SALARY_THRESHOLD = 0.8
SALARY_PENALTY = 0.6
RELOCATION_PENALTY = 0.85

CONTRACT_LABELS = {
    ContractType.CDI: "CDI", ContractType.CDD: "CDD", ContractType.STAGE: "stage",
    ContractType.ALTERNANCE: "alternance", ContractType.FREELANCE: "freelance",
}
WORK_MODE_LABELS = {WorkMode.ON_SITE: "sur site", WorkMode.HYBRID: "hybride", WorkMode.REMOTE: "télétravail"}


def _thousands(value: int) -> str:
    return f"{value:,}".replace(",", " ")


class PreferenceFilter:
    """Exclusions et pénalités dérivées des préférences d'un candidat."""

    def __init__(self, preferences: CandidatePreferences):
        self.preferences = preferences
        self._cities = [normalize(city) for city in preferences.locations if normalize(city)]

    @classmethod
    def of(cls, preferences: CandidatePreferences | None) -> PreferenceFilter | None:
        """None quand le candidat n'a exprimé aucune préférence : comportement historique."""
        return cls(preferences) if preferences is not None and not preferences.is_empty() else None

    def _city_matches(self, location: str) -> bool:
        place = normalize(location)
        return any(city in place or place in city for city in self._cities)

    def excludes(self, job: AnalyzedJob) -> bool:
        facts, prefs = job.facts, self.preferences
        if facts is None:
            return False
        if prefs.contract_types and facts.contract_type and facts.contract_type not in prefs.contract_types:
            return True
        if prefs.remote and facts.work_mode and facts.work_mode not in prefs.remote:
            return True
        return self._outside_cities(job) and not prefs.willing_to_relocate

    def _outside_cities(self, job: AnalyzedJob) -> bool:
        facts = job.facts
        return bool(self._cities and facts and facts.location and facts.work_mode != WorkMode.REMOTE
                    and not self._city_matches(facts.location))

    def adjust(self, recommendation: Recommendation, job: AnalyzedJob) -> Recommendation:
        """Score pénalisé et raisons lisibles par le candidat."""
        facts, prefs = job.facts, self.preferences
        if facts is None:
            return recommendation
        factor, notes = 1.0, []
        offered = facts.salary_max if facts.salary_max is not None else facts.salary_min
        if prefs.expected_salary and offered is not None and offered < SALARY_THRESHOLD * prefs.expected_salary:
            factor *= SALARY_PENALTY
            notes.append(f"Salaire proposé (jusqu'à {_thousands(offered)} TND) inférieur de plus de 20 % "
                         f"à vos attentes ({_thousands(prefs.expected_salary)} TND)")
        if self._outside_cities(job):
            factor *= RELOCATION_PENALTY
            notes.append(f"Poste à {facts.location}, hors de vos villes (mobilité acceptée)")
        if not notes:
            matched = []
            if prefs.contract_types and facts.contract_type:
                matched.append(CONTRACT_LABELS[facts.contract_type])
            if prefs.remote and facts.work_mode:
                matched.append(WORK_MODE_LABELS[facts.work_mode])
            if self._cities and facts.location and self._city_matches(facts.location):
                matched.append(facts.location)
            if prefs.expected_salary and offered is not None:
                matched.append("salaire attendu")
            if matched:
                notes.append(f"Correspond à vos critères : {', '.join(matched)}")
        return recommendation.model_copy(update={
            "score": round(recommendation.score * factor, 1), "preference_notes": notes,
        })

    def apply(self, recommendations: list[Recommendation], jobs: list[AnalyzedJob]) -> list[Recommendation]:
        """Ajuste des recommandations déjà classées (moteur LLM) puis les reclasse."""
        by_id = {job.job_id: job for job in jobs}
        adjusted = [self.adjust(r, by_id[r.job_id]) if r.job_id in by_id else r for r in recommendations]
        return sorted(adjusted, key=lambda r: r.score, reverse=True)
