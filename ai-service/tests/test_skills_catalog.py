from app.services.grounding import normalize
from app.services.skills_catalog import CATALOG, extract_skills, skill_key


def test_aliases_resolve_to_the_canonical_name_in_order_of_appearance():
    assert extract_skills("Stack : Postgres, k8s et Docker Compose") == ["PostgreSQL", "Kubernetes", "Docker"]


def test_a_skill_contained_in_another_is_not_counted_twice():
    assert extract_skills("Spring Boot") == ["Spring Boot"]
    assert extract_skills("Spring MVC et Spring Boot") == ["Spring", "Spring Boot"]


def test_symbols_are_kept_and_short_names_need_their_exact_spelling():
    assert extract_skills("C++, C# et Node.js") == ["C++", "C#", "Node.js"]
    assert extract_skills("on va go vers le rest du monde") == []
    assert extract_skills("Go et REST") == ["Go", "REST"]


def test_a_word_inside_another_is_not_a_skill():
    assert extract_skills("Javascript, pas de javanais ni de reactions") == ["JavaScript"]


def test_skill_key_makes_variants_comparable():
    assert skill_key("Postgres") == skill_key("PostgreSQL")
    assert skill_key("K8s") == skill_key("Kubernetes")
    assert skill_key("Cucumber") == "cucumber"


def test_trades_outside_it_are_known_with_or_without_accents():
    assert extract_skills("Comptable : trésorerie, Sage et Excel") == ["Comptabilité", "Trésorerie", "Sage", "Excel"]
    assert extract_skills("GESTION DES STOCKS, NEGOCIATION, gestion d’entrepôt") == [
        "Gestion des stocks", "Négociation", "Gestion d'entrepôt"]
    assert skill_key("Comptabilité générale") == skill_key("comptabilite")


def test_ordinary_words_of_an_offer_are_not_skills():
    assert extract_skills(
        "We excel at teamwork. Processus de recrutement : un sage conseil, une formation excellente, une vente en ligne."
    ) == []


def test_a_spelling_belongs_to_one_skill_only():
    owners: dict[str, set[str]] = {}
    for canonical, aliases in CATALOG.items():
        for alias in (canonical, *aliases):
            owners.setdefault(normalize(alias), set()).add(canonical)
    assert {key: names for key, names in owners.items() if len(names) > 1} == {}
