"""AI-JOB-02 à 05, AI-APP-01 — assistant d'offre et lettre de motivation (moteur à règles)."""

from app.schemas.common import JobFacts
from app.schemas.enums import ContractType, ExperienceLevel
from app.services.cover_letter_service import cover_letter_rules, is_grounded, matched_skills
from app.services.job_assistant_service import (
    AttractivenessRequest, DraftRequest, draft_rules, find_bias, score_attractiveness,
)
from app.services.salary_service import SalaryRequest, estimate_salary
from tests.samples import CV, job


def test_draft_uses_only_the_given_skills():
    draft = draft_rules(DraftRequest(title="Développeur Java", skills=["Java"], experience_level=ExperienceLevel.JUNIOR,
                                     contract_type=ContractType.CDI))
    assert "Java" in draft.missions and "Java" in draft.profile


def test_bias_positions_and_no_false_positive():
    text = "🎉 Rejoignez une équipe jeune et dynamique."
    found = find_bias(text).findings
    assert [f.category for f in found] == ["AGE"]
    assert text.encode("utf-16-le")[found[0].start * 2:found[0].end * 2].decode("utf-16-le") == found[0].excerpt
    assert find_bias("Jeune entreprise en croissance, plus de 10 ans d'expérience demandés.").findings == []


def test_attractiveness_gains_reach_100():
    result = score_attractiveness(AttractivenessRequest(title="Dev", missions="Coder"))
    assert result.score + sum(s.gain for s in result.suggestions) == 100
    gains = [s.gain for s in result.suggestions]
    assert gains == sorted(gains, reverse=True)


def test_salary_needs_five_comparable_offers():
    def offer(salary):
        item = job(("Java",))
        item.facts = JobFacts(contract_type=ContractType.CDI, location="Tunis", salary_min=salary, salary_max=salary)
        return item

    offers = [offer(s) for s in (2000, 2500, 3000, 3500, 4000)]
    request = SalaryRequest(skills=["java"], city="Tunis", experience_level=offers[0].analysis.experience_level)
    assert not estimate_salary(request, offers[:4]).sufficient
    estimate = estimate_salary(request, offers)
    assert (estimate.low, estimate.median, estimate.high, estimate.same_city) == (2500, 3000, 3500, True)


def test_cover_letter_cites_cv_skills_only():
    offer = job(("Java", "Kubernetes"))
    letter = cover_letter_rules(CV, offer, matched_skills(CV, offer))
    assert "Java" in letter and "Kubernetes" not in letter
    assert not is_grounded("Je maîtrise Kubernetes.", "Java", "Kubernetes", CV)
