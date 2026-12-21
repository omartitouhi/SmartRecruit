from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, Field, StringConstraints

from app.services.skills_catalog import canonical_skills

router = APIRouter(prefix="/skills", tags=["Catalogue de compétences"])

SkillName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class SkillNames(BaseModel):
    skills: list[SkillName] = Field(max_length=100)


@router.post("/normalize", response_model=SkillNames)
async def normalize_skills(body: SkillNames):
    """Écrit chaque compétence comme dans le catalogue (« nodejs » → « Node.js »), sans doublon.

    Appelé par user-service pour les technologies d'une entreprise (BE-COMP-16) ; un nom absent du
    catalogue est rendu tel quel.
    """
    return SkillNames(skills=canonical_skills(body.skills))
