"""Recherche de profils décrits avec des mots libres (AI-SEARCH-01) : « quelqu'un qui a déjà géré la paie d'une PME ».

Avec le LLM : le sens de la phrase est comparé à celui de chaque CV (vecteurs). Sans lui : mots, synonymes du catalogue de
compétences et métiers voisins, sans rien envoyer hors de la plateforme.
"""

from __future__ import annotations

import hashlib
import logging
import math
import re
import uuid
from array import array
from collections.abc import Iterable

from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import CvEmbedding
from app.schemas.common import CamelModel, CVParsingResult
from app.services.grounding import fold
from app.services.llm_client import LLMError, LLMNotConfiguredError, OpenRouterClient
from app.services.rules_match import cv_skill_keys
from app.services.skills_catalog import extract_skills, skill_key

log = logging.getLogger(__name__)

MAX_CV_CHARS = 3000
EMBEDDING_BATCH = 64
# ponytail: au-delà, les nouveaux CV attendent la recherche suivante et sont classés par leurs mots ; une tâche de fond
# les calculerait d'avance si la CVthèque reçoit des centaines de CV entre deux recherches.
MAX_NEW_EMBEDDINGS = 512
EMBEDDING_TIMEOUT = 20.0
# Part du sens dans le classement ; le reste vient des mots, qui départagent les noms d'outils.
SEMANTIC_WEIGHT = 0.7
# En dessous de cette part de la meilleure ressemblance, un profil n'a plus de rapport avec la recherche.
RELATIVE_FLOOR = 0.8
MIN_WORDS_SCORE = 0.2

_STOPWORDS = frozenset(fold(
    "a à au aux avec avoir ayant bien ce ces cette chez dans de déjà des deux du elle en est et être expérience fait il ils je "
    "la le les leur lui mais mes mon ne nos notre nous on ou où par pas personne plus pour profil profils candidat candidats "
    "candidate quelqu quelque qui que quoi sa sans se ses si son sont sur ta tes un une vos votre vous an ans année années "
    "cherche cherchons chercher trouve trouver trouvez montre moi bon bonne solide the and with for who has have someone find "
    "experience years people an of in to is are looking search show me cv cvtheque talents talent vivier"
).split())

# Métiers et domaines : les compétences qui les montrent, même quand le CV n'écrit pas le mot cherché.
_FIELDS: list[tuple[str, tuple[str, ...]]] = [
    (r"back ?-?end|serveur|api|web services?", ("Java", "Spring Boot", "Node.js", "Python", "Django", "FastAPI", "PHP", "Laravel",
                                               "Symfony", ".NET", "C#", "Go", "REST", "Microservices", "PostgreSQL")),
    (r"front ?-?end|interfaces? web|integrat(?:eur|rice)", ("React", "Angular", "Vue.js", "TypeScript", "JavaScript", "HTML", "CSS")),
    (r"mobiles?|smartphone|ios", ("Android", "Kotlin", "Swift", "Flutter", "React Native")),
    (r"data|donnees|bi|decisionnel|analyste", ("SQL", "Power BI", "Python", "Pandas", "Talend", "Spark", "Airflow")),
    (r"intelligence artificielle|ia|apprentissage", ("Machine Learning", "Deep Learning", "TensorFlow", "PyTorch")),
    (r"devops|cloud|infrastructure|sysadmin|administrat(?:eur|rice) systeme", (
        "Docker", "Kubernetes", "CI/CD", "Terraform", "Ansible", "Linux", "AWS", "Azure", "GCP", "Jenkins")),
    (r"test(?:eur|euse|s)?|qa|qualite logicielle", ("Selenium", "Cypress", "JUnit", "Jest", "Postman")),
    (r"finances?|financier|financiere|comptables?|compta", (
        "Comptabilité", "Contrôle de gestion", "Analyse financière", "Audit financier", "Fiscalité", "Trésorerie", "IFRS", "Sage")),
    (r"rh|ressources humaines|hr", ("Paie", "Droit du travail", "Administration du personnel", "Gestion des recrutements", "GPEC")),
    (r"vente|ventes|commercial|commerciale|commerciaux|sales", (
        "Négociation", "Prospection", "Techniques de vente", "Relation client", "Gestion de portefeuille clients", "CRM")),
    (r"marketing|communication", ("Marketing digital", "SEO", "SEA", "Google Ads", "Réseaux sociaux", "E-mailing", "Rédaction web")),
    (r"design|designers?|graphistes?|graphisme|ux|ui", ("Figma", "Photoshop", "Illustrator", "InDesign", "Adobe XD", "Motion design")),
    (r"logistique|entrepot|magasinier", ("Gestion des stocks", "Gestion d'entrepôt", "Supply chain", "Approvisionnement", "CACES")),
    (r"industrie|industriel|industrielle|usine|mecanique", (
        "Maintenance industrielle", "Automatisme", "GMAO", "Lean", "SolidWorks", "AutoCAD", "Électrotechnique")),
    (r"batiment|btp|construction", ("AutoCAD", "Revit", "Électricité")),
    (r"gestion d'equipe|encadre\w*|manage\w*|chef|cheffe|lead", ("Management d'équipe", "Gestion de projet")),
]


class TalentMatch(CamelModel):
    candidate_id: uuid.UUID
    # 0 à 100, comparable à l'intérieur d'une recherche seulement : ce n'est pas un score de compatibilité avec une offre.
    score: float
    reason: str


class TalentSearchResult(CamelModel):
    # « semantic » : par le sens ; « words » : par les mots et leurs synonymes.
    engine: str
    results: list[TalentMatch]


def cv_text(cv: CVParsingResult) -> str:
    """Ce que le CV dit du métier : ni nom ni coordonnées, le CV analysé n'en contient pas."""
    lines = [f"Compétences : {', '.join(cv.skills)}"]
    lines += [f"{e.title} chez {e.company} : {e.description}" for e in cv.experiences]
    lines += [f"Formation : {e.degree}, {e.institution}" for e in cv.education]
    lines.append(f"Langues : {', '.join(cv.languages)}")
    return "\n".join(lines)[:MAX_CV_CHARS]


def _stems(text: str) -> list[str]:
    """Début des mots porteurs de sens : « comptable » et « comptabilité » se retrouvent."""
    words = re.findall(r"[0-9a-z+#]{2,}", fold(text).replace("’", "'"))
    return list(dict.fromkeys(word.rstrip("sx")[:6] or word for word in words if word not in _STOPWORDS))


class _Query:
    """La recherche découpée en attentes : une compétence, un domaine ou un mot."""

    def __init__(self, text: str):
        folded = fold(text).replace("’", "'")
        self.skills = extract_skills(text)
        self.fields = [(match.group(0), names) for pattern, names in _FIELDS if (match := re.search(rf"\b(?:{pattern})\b", folded))]
        covered = set(_stems(" ".join([*self.skills, *(word for word, _ in self.fields)])))
        self.stems = [stem for stem in _stems(text) if stem not in covered]


def _word_match(query: _Query, cv: CVParsingResult, weights: dict[str, float], stems: set[str]) -> tuple[float, list[str]]:
    """Part de la recherche que le CV couvre (0 à 1) et ce qui le montre."""
    owned = cv_skill_keys(cv)
    total = found = 0.0
    shown: list[str] = []
    for skill in query.skills:
        total += 3
        if skill_key(skill) in owned:
            found += 3
            shown.append(skill)
    for word, names in query.fields:
        total += 3
        held = [name for name in names if skill_key(name) in owned]
        if _stems(word) and set(_stems(word)) <= stems:
            found += 3
        else:
            found += 3 * min(1.0, len(held) / 3) * 0.8
        shown += held[:3]
    for stem in query.stems:
        total += weights[stem]
        if stem in stems:
            found += weights[stem]
            shown.append(stem)
    return (found / total if total else 0.0), shown


def _reason(query: _Query, cv: CVParsingResult, shown: list[str]) -> str:
    """Ce que le CV contient vraiment : compétences retrouvées, puis l'expérience la plus proche."""
    names = [s for s in dict.fromkeys(shown) if s not in query.stems]
    parts = [f"Compétences : {', '.join(names[:5])}"] if names else []
    wanted = {*query.stems, *_stems(" ".join(word for word, _ in query.fields))}
    if cv.experiences:
        closest = max(cv.experiences, key=lambda e: (len(wanted & set(_stems(f"{e.title} {e.description}"))), e.start_date))
        parts.append(f"Expérience : {closest.title}")
    return " · ".join(parts) or "Aucun détail dans le CV"


def _rank_by_words(query: _Query, cvs: dict[uuid.UUID, CVParsingResult]) -> dict[uuid.UUID, tuple[float, list[str]]]:
    documents = {candidate: set(_stems(cv_text(cv))) for candidate, cv in cvs.items()}
    # Un mot rare dans la CVthèque distingue mieux qu'un mot présent partout.
    weights = {stem: 1 + math.log((1 + len(cvs)) / (1 + sum(stem in d for d in documents.values()))) / 4 for stem in query.stems}
    return {candidate: _word_match(query, cv, weights, documents[candidate]) for candidate, cv in cvs.items()}


def _unit(vector: Iterable[float]) -> array:
    values = array("f", vector)
    length = math.sqrt(math.sumprod(values, values)) or 1.0
    return array("f", (value / length for value in values))


def _known_vectors(session: Session, texts: dict[uuid.UUID, str], model: str) -> dict[uuid.UUID, array]:
    vectors = {}
    for row in session.query(CvEmbedding).filter(CvEmbedding.candidate_id.in_(texts), CvEmbedding.model == model):
        if row.text_sha256 == _sha(texts[row.candidate_id]):
            vectors[row.candidate_id] = array("f")
            vectors[row.candidate_id].frombytes(row.vector)
    return vectors


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _save_vectors(session: Session, vectors: dict[uuid.UUID, array], texts: dict[uuid.UUID, str], model: str) -> None:
    for candidate, vector in vectors.items():
        session.merge(CvEmbedding(candidate_id=candidate, model=model, text_sha256=_sha(texts[candidate]), vector=vector.tobytes()))
    session.commit()


async def _similarities(
    session: Session, llm: OpenRouterClient, query: str, cvs: dict[uuid.UUID, CVParsingResult]
) -> dict[uuid.UUID, float]:
    """Ressemblance de sens (-1 à 1) entre la recherche et chaque CV ; les CV nouveaux ou modifiés sont calculés d'abord."""
    model = settings.openrouter_embedding_model
    texts = {candidate: cv_text(cv) for candidate, cv in cvs.items()}
    vectors = await run_in_threadpool(_known_vectors, session, texts, model)
    missing = [candidate for candidate in texts if candidate not in vectors][:MAX_NEW_EMBEDDINGS]
    for start in range(0, len(missing), EMBEDDING_BATCH):
        batch = missing[start:start + EMBEDDING_BATCH]
        found = await llm.embed([texts[candidate] for candidate in batch], model, EMBEDDING_TIMEOUT)
        fresh = {candidate: _unit(vector) for candidate, vector in zip(batch, found, strict=True)}
        await run_in_threadpool(_save_vectors, session, fresh, texts, model)
        vectors |= fresh
    asked = _unit((await llm.embed([query], model, EMBEDDING_TIMEOUT))[0])
    return {candidate: math.sumprod(asked, vector) for candidate, vector in vectors.items() if len(vector) == len(asked)}


async def search_talents(
    session: Session, llm: OpenRouterClient, text: str, cvs: dict[uuid.UUID, CVParsingResult], limit: int
) -> TalentSearchResult:
    """Profils les plus proches de `text` parmi `cvs`, avec ce qui les rapproche ; les profils sans rapport sont écartés."""
    query = _Query(text)
    if not cvs:
        return TalentSearchResult(engine="semantic" if settings.llm_ready else "words", results=[])
    by_words = _rank_by_words(query, cvs)
    scores = {candidate: score for candidate, (score, _) in by_words.items() if score >= MIN_WORDS_SCORE}
    engine = "words"
    if settings.llm_ready:
        try:
            similar = await _similarities(session, llm, text, cvs)
        except (LLMError, LLMNotConfiguredError) as exc:
            log.warning("Recherche par le sens indisponible (%s), recherche par les mots", exc)
        else:
            engine = "semantic"
            best = max(similar.values(), default=0.0)
            for candidate, similarity in similar.items():
                words = by_words[candidate][0]
                if best > 0 and (similarity >= RELATIVE_FLOOR * best or words >= 0.5):
                    scores[candidate] = SEMANTIC_WEIGHT * max(0.0, similarity / best) + (1 - SEMANTIC_WEIGHT) * words
                else:
                    scores.pop(candidate, None)
    ranked = sorted(scores.items(), key=lambda item: (-item[1], str(item[0])))[:limit]
    return TalentSearchResult(engine=engine, results=[
        TalentMatch(candidate_id=candidate, score=round(100 * score, 1), reason=_reason(query, cvs[candidate], by_words[candidate][1]))
        for candidate, score in ranked
    ])
