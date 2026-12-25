"""AI-MATCH-06 : sans langue requise ni diplôme minimum, résultats identiques à ceux d'avant le ticket.

Seul l'ordre des candidats à égalité au plafond a changé depuis (départage par le score avant plafonnement)."""

import json
from pathlib import Path

import pytest

from app.core.config import settings
from tests.legacy_cases import run_cases
from tests.samples import EVALUATION

BEFORE = json.loads((Path(__file__).parent / "data" / "scores_before_ai_match_06.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("engine", ["rules", "llm"])
def test_scores_and_recommendations_are_identical_to_those_before_ai_match_06(engine, monkeypatch, stub_llm):
    monkeypatch.setattr(settings, "ai_engine", engine)
    stub_llm.reply(*[EVALUATION] * len(BEFORE))

    current = {f"{engine}/{name}": result for name, result in run_cases(stub_llm).items()}

    expected = {name: result for name, result in BEFORE.items() if name.startswith(f"{engine}/")}
    assert len(expected) == 8 * 5 * 2 + 8 + 5
    assert current == expected
