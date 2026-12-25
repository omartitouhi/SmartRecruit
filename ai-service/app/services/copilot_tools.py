"""Outils du copilote des recruteurs (AI-COPILOT-01) : lire les données de l'entreprise et préparer des actions.

Aucun outil ne modifie ni n'envoie quoi que ce soit : une action préparée n'est qu'une proposition, que le recruteur relit puis
confirme dans l'application, par les mêmes API que ses pages. Les personnes et les offres portent une référence
(« C-1a2b3c4d ») : le modèle ne reçoit ni nom, ni photo, ni coordonnées, et l'interface remplace la référence par le nom.
"""

from __future__ import annotations

import asyncio
import re
import uuid
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any

from fastapi.concurrency import run_in_threadpool
from pydantic import Field
from sqlalchemy.orm import Session

from app.schemas.common import CamelModel, CVParsingResult
from app.services.cv_store import find_parsed_cvs
from app.services.grounding import fold
from app.services.job_analysis_service import find_job
from app.services.llm_client import OpenRouterClient
from app.services.platform_client import PlatformClient, PlatformError
from app.services.rules_match import experience_years, recommend_candidates_rules
from app.services.talent_search import search_talents

OFFERS_PAGE = 50
MAX_OFFER_PAGES = 10
MAX_SHOWN = 10
MAX_RECIPIENTS = 100
# Chaque nom lu est une consultation de profil inscrite au journal d'audit, comme sur la page des candidatures.
MAX_NAME_LOOKUPS = 60
MESSAGE_MAX = 2000

OPEN_STATUSES = ("RECEIVED", "IN_REVIEW", "INTERVIEW")
STATUS_LABELS = {"RECEIVED": "reçue", "IN_REVIEW": "en cours d'examen", "INTERVIEW": "en entretien", "ACCEPTED": "acceptée",
                 "REJECTED": "refusée", "WITHDRAWN": "retirée"}
OFFER_STATUS_LABELS = {"DRAFT": "brouillon", "PUBLISHED": "publiée", "CLOSED": "clôturée", "MODERATED": "retirée par la modération"}

REF = re.compile(r"\b[OCT]-[0-9a-f]{8}\b")


class SourceKind(StrEnum):
    OFFER = "OFFER"
    APPLICATION = "APPLICATION"
    TALENT = "TALENT"


class Source(CamelModel):
    """Donnée de l'application sur laquelle s'appuie une réponse ; l'interface l'ouvre d'un clic."""

    ref: str = Field(pattern=r"^[OCT]-[0-9a-f]{8}$")
    kind: SourceKind
    label: str = Field(max_length=300)
    detail: str = Field("", max_length=500)
    evidence: list[str] = Field([], max_length=12)
    job_id: uuid.UUID | None = None
    application_id: uuid.UUID | None = None
    candidate_id: uuid.UUID | None = None
    # Prénom pour personnaliser un message ; absent tant que l'identité est masquée.
    first_name: str | None = Field(None, max_length=100)
    anonymous: bool = False


class ActionType(StrEnum):
    REJECT = "REJECT"
    MESSAGE = "MESSAGE"
    MOVE = "MOVE"
    INVITE = "INVITE"


class RejectionReason(StrEnum):
    SKILLS = "SKILLS"
    EXPERIENCE = "EXPERIENCE"
    POSITION_FILLED = "POSITION_FILLED"
    OTHER = "OTHER"


class ProposedAction(CamelModel):
    """Action prête à être relue : rien n'est fait tant que le recruteur ne confirme pas."""

    type: ActionType
    job_id: uuid.UUID
    job_title: str
    recipients: list[Source]
    message: str = ""
    rejection_reason: RejectionReason | None = None
    status: str | None = None
    stage_id: uuid.UUID | None = None
    stage_name: str | None = None


class ToolError(Exception):
    """Demande impossible ; le message dit pourquoi, au modèle comme au recruteur."""


def make_ref(prefix: str, identifier: str | uuid.UUID) -> str:
    return f"{prefix}-{str(identifier).replace('-', '')[:8].lower()}"


@dataclass
class Applicant:
    """Une candidature et ce que l'application en montre au recruteur."""

    data: dict
    number: int
    test: dict | None = None
    score_set_aside: bool = False

    @property
    def ref(self) -> str:
        return make_ref("C", self.data["id"])

    @property
    def candidate_id(self) -> uuid.UUID:
        return uuid.UUID(self.data["candidateId"])

    @property
    def anonymous(self) -> bool:
        return bool(self.data.get("anonymous"))

    @property
    def status(self) -> str:
        return self.data["status"]

    @property
    def score(self) -> float | None:
        """Score de compatibilité ; un score écarté par une revue humaine ne compte plus."""
        match = self.data.get("matchScore")
        return match["score"] if match and not self.score_set_aside else None

    @property
    def failed_test(self) -> bool:
        return bool(self.test and self.test.get("state") == "SUBMITTED" and not self.test.get("passed"))


@dataclass
class Toolbox:
    platform: PlatformClient
    session: Session
    llm: OpenRouterClient
    # Références des tours précédents, renvoyées par l'interface.
    sources: dict[str, Source] = field(default_factory=dict)
    actions: list[ProposedAction] = field(default_factory=list)
    _offers: list[dict] | None = None
    _applicants: dict[str, list[Applicant]] = field(default_factory=dict)
    _profiles: dict[str, dict | None] = field(default_factory=dict)

    # ───── Offres ─────

    async def offers(self) -> list[dict]:
        if self._offers is None:
            found: list[dict] = []
            for page in range(MAX_OFFER_PAGES):
                body = await self.platform.jobs(companyId="me", size=OFFERS_PAGE, page=page)
                found += body["content"]
                if page + 1 >= body["totalPages"]:
                    break
            self._offers = found
        return self._offers

    async def offer(self, ref: str) -> dict:
        offer = next((o for o in await self.offers() if make_ref("O", o["id"]) == ref), None)
        if offer is None:
            raise ToolError("Offre inconnue : utilise une référence O-… renvoyée par list_offers.")
        self.cite_offer(offer)
        return offer

    def cite_offer(self, offer: dict) -> Source:
        parts = [OFFER_STATUS_LABELS.get(offer["status"], offer["status"]), offer.get("location")]
        if offer.get("applicationsCount") is not None:
            parts.append(f"{offer['applicationsCount']} candidature{'s' if offer['applicationsCount'] > 1 else ''}")
        skills = [s["name"] for s in offer.get("requiredSkills") or []]
        source = Source(ref=make_ref("O", offer["id"]), kind=SourceKind.OFFER, label=offer["title"][:300], job_id=offer["id"],
                        detail=" · ".join(p for p in parts if p),
                        evidence=[f"Compétences demandées : {', '.join(skills)}"] if skills else [])
        self.sources[source.ref] = source
        return source

    async def list_offers(self, text: str = "", status: str | None = None) -> dict:
        offers = [o for o in await self.offers() if not status or o["status"] == status]
        words = [w for w in re.findall(r"\w+", fold(text)) if len(w) > 2]
        if words:
            offers = sorted((o for o in offers if any(w in fold(o["title"]) for w in words)),
                            key=lambda o: -sum(w in fold(o["title"]) for w in words))
        return {"total": len(offers), "offers": [
            {"ref": self.cite_offer(o).ref, "title": o["title"], "status": OFFER_STATUS_LABELS.get(o["status"], o["status"]),
             "location": o.get("location"), "applications": o.get("applicationsCount"), "deadline": o.get("applicationDeadline"),
             "anonymousHiring": bool(o.get("anonymous")), "requiredSkills": [s["name"] for s in o.get("requiredSkills") or []]}
            for o in offers[:20]
        ]}

    # ───── Candidatures ─────

    async def applicants(self, offer: dict) -> list[Applicant]:
        """Candidatures de l'offre, meilleur score d'abord, avec la note du test et les scores écartés."""
        job_id = offer["id"]
        if job_id not in self._applicants:
            received, tests, reviews = await asyncio.gather(
                self.platform.applications(jobId=job_id),
                self._optional(self.platform.jobs(f"/{job_id}/test/results")),
                self._optional(self.platform.applications("/human-reviews", jobId=job_id)),
            )
            by_candidate = {t["candidateId"]: t for t in tests}
            set_aside = {r["applicationId"] for r in reviews if r.get("outcome") == "SCORE_SET_ASIDE"}
            # Même numéro que sur la page des candidatures, pour les identités masquées.
            self._applicants[job_id] = [
                Applicant(data, number, by_candidate.get(data["candidateId"]), data["id"] in set_aside)
                for number, data in enumerate(received, 1)
            ]
        return self._applicants[job_id]

    @staticmethod
    async def _optional(reading) -> list:
        """Lecture qui complète une réponse sans la conditionner : pas de test sur l'offre, par exemple."""
        try:
            return await reading
        except PlatformError:
            return []

    async def profile(self, candidate_id: uuid.UUID) -> dict | None:
        key = str(candidate_id)
        if key not in self._profiles:
            try:
                self._profiles[key] = await self.platform.users(f"/candidates/{key}")
            except PlatformError:
                self._profiles[key] = None
        return self._profiles[key]

    async def cite_applicants(self, applicants: list[Applicant], offer_title: str) -> None:
        profiles = await asyncio.gather(*(self.profile(a.candidate_id) for a in applicants))
        for applicant, profile in zip(applicants, profiles, strict=True):
            label, first_name, hidden = f"Candidat n°{applicant.number}", None, applicant.anonymous
            if profile and profile.get("deleted"):
                label = "Compte supprimé"
            elif profile and not hidden and not profile.get("anonymous"):
                first_name = profile.get("firstName")
                label = f"{first_name or ''} {profile.get('lastName') or ''}".strip() or label
            elif profile and profile.get("anonymous"):
                hidden = True
            self.sources[applicant.ref] = Source(
                ref=applicant.ref, kind=SourceKind.APPLICATION, label=label, first_name=first_name, anonymous=hidden,
                job_id=applicant.data["jobId"], application_id=applicant.data["id"], candidate_id=applicant.candidate_id,
                detail=" · ".join([offer_title[:200], *_facts(applicant)]),
                evidence=_evidence(applicant),
            )

    async def rank_candidates(self, offer_ref: str, limit: int = 5, include_decided: bool = False) -> dict:
        offer = await self.offer(offer_ref)
        everyone = await self.applicants(offer)
        eligible = [a for a in everyone if include_decided or a.status in OPEN_STATUSES]
        # À score égal (une compétence obligatoire absente plafonne le score), le test départage.
        ranked = sorted(eligible, key=lambda a: (a.score is None, -(a.score or 0), -((a.test or {}).get("score") or 0)))[:_clamp(limit)]
        await self.cite_applicants(ranked, offer["title"])
        return {"offer": offer_ref, "applications": len(everyone), "stillOpen": sum(a.status in OPEN_STATUSES for a in everyone),
                "candidates": [_applicant_facts(a) for a in ranked]}

    async def test_results(self, offer_ref: str) -> dict:
        offer = await self.offer(offer_ref)
        tested = [a for a in await self.applicants(offer) if a.test]
        if not tested:
            return {"offer": offer_ref, "tested": 0, "note": "Aucun candidat n'a passé de test pour cette offre."}
        failed = [a for a in tested if a.failed_test]
        await self.cite_applicants(failed[:MAX_NAME_LOOKUPS], offer["title"])
        return {
            "offer": offer_ref, "tested": len(tested), "passed": sum(bool(a.test["passed"]) for a in tested),
            "notHandedIn": sum(a.test["state"] == "EXPIRED" for a in tested),
            "failed": [{"ref": a.ref, "testScore": a.test["score"], "status": STATUS_LABELS[a.status],
                        "canBeRefused": a.status in OPEN_STATUSES} for a in failed[:MAX_NAME_LOOKUPS]],
        }

    async def find_applicant(self, offer_ref: str, name: str) -> dict:
        """Candidatures dont le nom contient `name` ; une identité masquée n'est jamais retrouvée par son nom."""
        offer = await self.offer(offer_ref)
        visible = [a for a in await self.applicants(offer) if not a.anonymous]
        await self.cite_applicants(visible[:MAX_NAME_LOOKUPS], offer["title"])
        wanted = fold(name).split()
        found = [a for a in visible[:MAX_NAME_LOOKUPS] if wanted and all(w in fold(self.sources[a.ref].label) for w in wanted)]
        return {"offer": offer_ref, "candidates": [_applicant_facts(a) for a in found[:5]],
                "note": None if found else "Personne de ce nom parmi les candidatures dont l'identité est visible."}

    async def candidate_details(self, offer_ref: str, candidate_ref: str) -> dict:
        offer = await self.offer(offer_ref)
        [applicant] = await self._applicants_of(offer, [candidate_ref])
        await self.cite_applicants([applicant], offer["title"])
        cvs = await run_in_threadpool(find_parsed_cvs, self.session, [applicant.candidate_id])
        cv = cvs.get(applicant.candidate_id)
        hidden = self.sources[applicant.ref].anonymous
        return {**_applicant_facts(applicant), "cv": _cv_facts(cv, hidden) if cv else None,
                "history": [{"status": STATUS_LABELS.get(h["status"], h["status"]), "date": str(h["changedAt"])[:10],
                             "stage": h.get("stageName")} for h in applicant.data.get("statusHistory") or []]}

    async def _applicants_of(self, offer: dict, refs: list[str]) -> list[Applicant]:
        by_ref = {a.ref: a for a in await self.applicants(offer)}
        unknown = [ref for ref in refs if ref not in by_ref]
        if unknown:
            raise ToolError(f"Ces références ne sont pas des candidatures de l'offre : {', '.join(unknown[:10])}.")
        return [by_ref[ref] for ref in dict.fromkeys(refs)]

    # ───── Anciens finalistes et CVthèque ─────

    async def past_finalists(self, offer_ref: str, limit: int = 5) -> dict:
        """Candidats arrivés en entretien puis refusés sur une autre offre, classés pour celle-ci."""
        offer = await self.offer(offer_ref)
        job = await run_in_threadpool(find_job, self.session, uuid.UUID(offer["id"]))
        if job is None:
            raise ToolError("L'analyse de cette offre n'est pas terminée : réessayez dans un instant.")
        past = await self.platform.applications("/past-finalists", jobId=offer["id"])
        latest: dict[uuid.UUID, dict] = {}
        for data in past:
            latest.setdefault(uuid.UUID(data["candidateId"]), data)
        cvs = await run_in_threadpool(find_parsed_cvs, self.session, list(latest))
        ranked = recommend_candidates_rules(job, cvs).recommendations[:_clamp(limit)]
        titles = {o["id"]: o["title"] for o in await self.offers()}
        found = []
        for match in ranked:
            applicant = Applicant(latest[match.candidate_id], number=0)
            earlier = titles.get(applicant.data["jobId"], "une ancienne offre")
            await self.cite_applicants([applicant], earlier)
            source = self.sources[applicant.ref]
            if source.label == "Compte supprimé":
                del self.sources[applicant.ref]
                continue
            source.detail = f"Finaliste pour « {earlier[:200]} » · {match.score:g} % pour « {offer['title'][:200]} »"
            source.evidence = [match.explanation]
            found.append({"ref": applicant.ref, "scoreForThisOffer": match.score, "matchedSkills": match.matched_skills,
                          "explanation": match.explanation, "earlierOffer": earlier,
                          "decidedOn": str((applicant.data.get("statusHistory") or [{}])[-1].get("changedAt", ""))[:10]})
        return {"offer": offer_ref, "finalists": len(latest), "candidates": found}

    async def search_talents(self, query: str, limit: int = 5) -> dict:
        """CVthèque : seulement les candidats qui ont accepté d'être trouvés, jamais ceux qu'une offre anonyme masque."""
        page = await self.platform.users("/candidates/search", q=query[:300], size=_clamp(limit))
        found = []
        for person in page["content"]:
            match = person.get("match") or {}
            source = Source(
                ref=make_ref("T", person["id"]), kind=SourceKind.TALENT, candidate_id=person["id"],
                label=f"{person.get('firstName') or ''} {person.get('lastName') or ''}".strip() or "Candidat",
                first_name=person.get("firstName"),
                detail=" · ".join(p for p in (person.get("headline"), person.get("location")) if p)[:500],
                evidence=[match["reason"]] if match.get("reason") else [],
            )
            self.sources[source.ref] = source
            found.append({"ref": source.ref, "headline": person.get("headline"), "location": person.get("location"),
                          "skills": [s["name"] for s in person.get("skills") or []][:15], "why": match.get("reason"),
                          "availability": person.get("availability")})
        return {"total": page["totalElements"], "talents": found}

    async def search_applicants(self, offer_ref: str, query: str, limit: int = 5) -> dict:
        """Candidatures d'une offre dont le CV ressemble à une description libre."""
        offer = await self.offer(offer_ref)
        applicants = {a.candidate_id: a for a in await self.applicants(offer) if a.status in OPEN_STATUSES}
        cvs = await run_in_threadpool(find_parsed_cvs, self.session, list(applicants))
        result = await search_talents(self.session, self.llm, query, cvs, _clamp(limit))
        found = [applicants[r.candidate_id] for r in result.results]
        await self.cite_applicants(found, offer["title"])
        for match, applicant in zip(result.results, found, strict=True):
            self.sources[applicant.ref].evidence.insert(0, match.reason)
        return {"offer": offer_ref, "candidates": [{**_applicant_facts(a), "why": r.reason}
                                                   for a, r in zip(found, result.results, strict=True)]}

    # ───── Actions proposées ─────

    async def _open_applicants(self, offer: dict, refs: list[str]) -> list[Applicant]:
        if not refs:
            raise ToolError("Aucun candidat choisi.")
        applicants = [a for a in await self._applicants_of(offer, refs) if a.status in OPEN_STATUSES]
        if not applicants:
            raise ToolError("Ces candidatures sont déjà terminées.")
        if len(applicants) > MAX_RECIPIENTS:
            raise ToolError(f"{MAX_RECIPIENTS} candidats au plus à la fois.")
        await self.cite_applicants(applicants, offer["title"])
        return applicants

    async def _propose(self, kind: ActionType, offer_ref: str, refs: list[str], message: str, **more) -> dict:
        offer = await self.offer(offer_ref)
        applicants = await self._open_applicants(offer, refs)
        self._add(ProposedAction(type=kind, job_id=offer["id"], job_title=offer["title"], message=clean_message(message),
                                 recipients=[self.sources[a.ref] for a in applicants], **more))
        return {"prepared": kind.value, "recipients": len(applicants), "ignoredAlreadyDecided": len(set(refs)) - len(applicants),
                "note": "Rien n'est fait ni envoyé : le recruteur relit et confirme la carte affichée sous ta réponse."}

    def _add(self, action: ProposedAction) -> None:
        # Une proposition refaite remplace la précédente au lieu de s'y ajouter.
        self.actions = [a for a in self.actions if (a.type, a.job_id) != (action.type, action.job_id)] + [action]

    async def propose_refusal(self, offer_ref: str, candidates: list[str], message: str, reason: RejectionReason | None = None) -> dict:
        return await self._propose(ActionType.REJECT, offer_ref, candidates, message, rejection_reason=reason, status="REJECTED")

    async def propose_message(self, offer_ref: str, candidates: list[str], message: str) -> dict:
        if not message.strip():
            raise ToolError("Le message est vide.")
        return await self._propose(ActionType.MESSAGE, offer_ref, candidates, message)

    async def propose_move(self, offer_ref: str, candidates: list[str], stage: str, message: str = "") -> dict:
        offer = await self.offer(offer_ref)
        stages = (await self.platform.applications(f"/pipelines/jobs/{offer['id']}"))["stages"]
        found = next((s for s in stages if fold(s["name"]) == fold(stage)), None)
        if found is None:
            raise ToolError(f"Étape inconnue. Étapes de cette offre : {', '.join(s['name'] for s in stages)}.")
        return await self._propose(ActionType.MOVE, offer_ref, candidates, message, status=found["phase"],
                                   stage_id=found["id"], stage_name=found["name"])

    async def propose_invitation(self, offer_ref: str, candidates: list[str]) -> dict:
        """Invitation à postuler, pour des profils de la CVthèque ou d'anciens finalistes."""
        offer = await self.offer(offer_ref)
        if offer["status"] != "PUBLISHED":
            raise ToolError("Publiez l'offre avant d'inviter des candidats.")
        refs = list(dict.fromkeys(candidates))[:MAX_RECIPIENTS]
        unknown = [r for r in refs if r not in self.sources or self.sources[r].candidate_id is None]
        if not refs or unknown:
            raise ToolError(f"Profils inconnus : {', '.join(unknown[:10]) or 'aucun choisi'}. Cherche-les d'abord.")
        people = [self.sources[r] for r in refs]
        if any(p.anonymous for p in people):
            raise ToolError("Une identité masquée par le recrutement anonyme ne peut pas être invitée ailleurs.")
        self._add(ProposedAction(type=ActionType.INVITE, job_id=offer["id"], job_title=offer["title"], recipients=people))
        return {"prepared": "INVITE", "recipients": len(people),
                "note": "Rien n'est envoyé : le recruteur confirme. Seuls les candidats présents dans la CVthèque recevront l'invitation."}


def _clamp(limit: int) -> int:
    return max(1, min(limit, MAX_SHOWN))


def clean_message(message: str) -> str:
    """Un message part chez le candidat : aucune référence interne n'y reste."""
    return re.sub(r"\s*\[?\b[OCT]-[0-9a-f]{8}\b\]?", "", message).strip()[:MESSAGE_MAX]


def _facts(applicant: Applicant) -> list[str]:
    facts = [f"candidature {STATUS_LABELS[applicant.status]}"]
    if applicant.score_set_aside:
        facts.append("score écarté par une revue humaine")
    elif applicant.score is not None:
        facts.append(f"score {applicant.score:g} %")
    if applicant.test and applicant.test.get("score") is not None:
        facts.append(f"test {applicant.test['score']} % ({'réussi' if applicant.test['passed'] else 'échoué'})")
    if applicant.data.get("averageRating") is not None:
        facts.append(f"équipe {applicant.data['averageRating']:g}/5")
    return facts


def _evidence(applicant: Applicant) -> list[str]:
    if applicant.score is None:
        return []
    return [f"{c['label']} : {c['explanation']}" for c in applicant.data["matchScore"]["criteria"]]


def _applicant_facts(applicant: Applicant) -> dict:
    match = applicant.data.get("matchScore") or {}
    facts: dict[str, Any] = {"ref": applicant.ref, "status": STATUS_LABELS[applicant.status], "score": applicant.score,
                             "why": _evidence(applicant), "identityHidden": applicant.anonymous}
    if applicant.score_set_aside:
        facts["scoreNote"] = "Score écarté par une revue humaine : ne pas s'y fier."
    elif match.get("missingMandatorySkills"):
        facts["missingMandatorySkills"] = match["missingMandatorySkills"]
    if applicant.test:
        facts["test"] = {k: applicant.test.get(k) for k in ("state", "score", "passed")}
    if applicant.data.get("averageRating") is not None:
        facts["teamRating"] = applicant.data["averageRating"]
    if applicant.data.get("outOfCriteria"):
        facts["outOfScreeningCriteria"] = True
    return facts


def _cv_facts(cv: CVParsingResult, hidden: bool) -> dict:
    """Identité masquée : comme la fiche du candidat, ni description, ni formation ; employeurs retirés en plus."""
    facts: dict[str, Any] = {"skills": cv.skills, "languages": cv.languages, "yearsOfExperience": round(experience_years(cv), 1)}
    if hidden:
        return {**facts, "experiences": [{"title": e.title} for e in cv.experiences]}
    return {
        **facts,
        "experiences": [{"title": e.title, "company": e.company, "from": e.start_date.isoformat()[:7],
                         "to": e.end_date.isoformat()[:7] if e.end_date else None, "description": e.description[:400]}
                        for e in cv.experiences[:8]],
        "education": [{"degree": e.degree, "institution": e.institution, "year": e.year} for e in cv.education],
    }
