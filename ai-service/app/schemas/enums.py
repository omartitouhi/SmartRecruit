from enum import Enum


class Role(str, Enum):
    CANDIDATE = "CANDIDATE"
    RECRUITER = "RECRUITER"
    ADMIN = "ADMIN"


class AccountStatus(str, Enum):
    ACTIVE = "ACTIVE"
    DISABLED = "DISABLED"
    DELETED = "DELETED"


class JobStatus(str, Enum):
    DRAFT = "DRAFT"
    PUBLISHED = "PUBLISHED"
    CLOSED = "CLOSED"
    MODERATED = "MODERATED"


class ContractType(str, Enum):
    CDI = "CDI"
    CDD = "CDD"
    STAGE = "STAGE"
    ALTERNANCE = "ALTERNANCE"
    FREELANCE = "FREELANCE"


class ExperienceLevel(str, Enum):
    JUNIOR = "JUNIOR"
    INTERMEDIATE = "INTERMEDIATE"
    SENIOR = "SENIOR"
    LEAD = "LEAD"


class ApplicationStatus(str, Enum):
    RECEIVED = "RECEIVED"
    IN_REVIEW = "IN_REVIEW"
    INTERVIEW = "INTERVIEW"
    ACCEPTED = "ACCEPTED"
    REJECTED = "REJECTED"
    WITHDRAWN = "WITHDRAWN"


class WorkMode(str, Enum):
    ON_SITE = "ON_SITE"
    HYBRID = "HYBRID"
    REMOTE = "REMOTE"


class SkillLevel(str, Enum):
    """Niveau déclaré d'une compétence du candidat (BE-USER-10)."""

    BEGINNER = "BEGINNER"
    INTERMEDIATE = "INTERMEDIATE"
    ADVANCED = "ADVANCED"
    EXPERT = "EXPERT"


class LanguageLevel(str, Enum):
    """Niveau CECRL d'une langue, du plus faible au plus élevé (BE-USER-11) ; NATIVE = langue maternelle."""

    A1 = "A1"
    A2 = "A2"
    B1 = "B1"
    B2 = "B2"
    C1 = "C1"
    C2 = "C2"
    NATIVE = "NATIVE"


class EducationLevel(str, Enum):
    """Diplôme minimum demandé par une offre (AI-MATCH-06)."""

    BAC = "BAC"
    BAC_2 = "BAC_2"
    BAC_3 = "BAC_3"
    BAC_5 = "BAC_5"
    BAC_8 = "BAC_8"
