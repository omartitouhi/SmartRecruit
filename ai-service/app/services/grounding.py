import re
import unicodedata


def fold(value: str) -> str:
    """Minuscules sans accents, ponctuation et espaces conservés."""
    decomposed = unicodedata.normalize("NFKD", value.lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def normalize(value: str) -> str:
    """Forme de comparaison : minuscules, sans accents ni ponctuation (garde + et #, ex. C++, C#)."""
    return re.sub(r"[^0-9a-z+#]", "", fold(value))


def appears_in(value: str, text: str) -> bool:
    """Vrai si `value` figure (à la casse/ponctuation près) dans `text`.

    Garde-fou anti-hallucination : une valeur produite par le LLM qui n'apparaît
    pas dans la source n'est pas conservée. Les valeurs très courtes (Go, R, C#)
    doivent apparaître comme un mot entier pour ne pas matcher « Google » ou « React ».
    """
    needle = normalize(value)
    if not needle:
        return False
    if len(needle) <= 3:
        return re.search(rf"(?<![0-9a-z]){re.escape(needle)}(?![0-9a-z+#])", fold(text)) is not None
    return needle in normalize(text)


def dedupe(values: list[str]) -> list[str]:
    """Supprime les doublons (comparaison normalisée) en gardant l'ordre et la 1re graphie."""
    seen: set[str] = set()
    result = []
    for value in values:
        key = normalize(value)
        if key and key not in seen:
            seen.add(key)
            result.append(value.strip())
    return result


_EMPLOYER = re.compile(r"\bchez\s+((?:l['’])?[A-ZÀ-Ý0-9][\w&'’+-]*(?:\.\w+)*(?:\s+[A-ZÀ-Ý0-9][\w&'’+-]*(?:\.\w+)*)*)")
_DEGREES = re.compile(r"\b(master|licence|doctorat|ingenieur diplome|diplome d'ingenieur|bachelor|mba|bts|dut|phd|bac ?\+ ?\d)\b")
_YEARS = re.compile(r"(\d+)\s*(?:ans?|annees?)\b")


def invents_a_career(text: str, source: str) -> bool:
    """Vrai si le texte cite un employeur (« chez X ») ou un diplôme absents de la source."""
    if any(not appears_in(name, source) for name in _EMPLOYER.findall(text)):
        return True
    known = fold(source)
    return any(degree not in known for degree in _DEGREES.findall(fold(text)))


def years_claimed(text: str) -> set[int]:
    return {int(n) for n in _YEARS.findall(fold(text))}
