"""Langages proposés : quel interpréteur, et comment lui donner le code et l'entrée."""

from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Language:
    # Interpréteur WebAssembly, sans extension.
    runtime: str
    # Fichier du candidat dans /work.
    source: str
    argv: tuple[str, ...]
    # Fichier fourni par la plateforme, lu avant celui du candidat.
    prelude: str = ""
    env: tuple[tuple[str, str], ...] = ()
    # Fichiers de /work passés en argument plutôt qu'ouverts par le programme.
    inline: tuple[str, ...] = ()

    def arguments(self, work: Path) -> list[str]:
        # Le retour à la ligne : un commentaire SQL (--) en tête ne doit pas passer pour une option.
        return [*self.argv, *("\n" + (work / name).read_text(encoding="utf-8").replace("\0", "") for name in self.inline)]

LANGUAGES = {
    "PYTHON": Language(
        "python", "main.py", ("python", "-B", "/work/main.py"), env=(("PYTHONHASHSEED", "0"), ("PYTHONUTF8", "1"))),
    "JAVASCRIPT": Language(
        "javascript", "main.js", ("qjs", "--std", "-I", "/work/prelude.js", "/work/main.js"), prelude="prelude.js"),
    "PHP": Language(
        "php", "main.php",
        ("php", "-q", "-d", "auto_prepend_file=/work/prelude.php", "-d", "display_errors=0", "-d", "log_errors=1",
         "-d", "memory_limit=-1", "/work/main.php"),
        prelude="prelude.php"),
    # L'entrée du cas crée les tables, le code du candidat les interroge.
    "SQL": Language(
        "sqlite", "main.sql", ("sqlite3", "-batch", "-bail", "-list", "-noheader", ":memory:"), inline=("input", "main.sql")),
}
