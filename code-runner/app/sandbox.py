"""Lance chaque programme dans son propre processus, quelques-uns à la fois."""

import asyncio
import json
import os
import shutil
import signal
import sys
import tempfile
from pathlib import Path

from app import config
from app.languages import LANGUAGES

ROOT = Path(__file__).resolve().parent.parent
# Tué par le noyau : limite de temps processeur, ou mémoire du conteneur.
KILLED = {-signal.SIGXCPU: "TIMEOUT", -signal.SIGKILL: "MEMORY_LIMIT"}
FAILED = {"stdout": "", "stderr": "", "durationMs": 0}


class Busy(Exception):
    """Trop de programmes attendent déjà leur tour."""


class Sandbox:
    def __init__(self, workers: int = config.WORKERS, max_waiting: int = config.MAX_WAITING):
        self._slots = asyncio.Semaphore(workers)
        self._max_waiting = max_waiting
        self.waiting = 0

    async def run(self, language: str, code: str, inputs: list[str]) -> list[dict]:
        if self.waiting + len(inputs) > self._max_waiting:
            raise Busy
        self.waiting += len(inputs)
        return await asyncio.gather(*(self._one(language, code, given) for given in inputs))

    async def _one(self, language: str, code: str, given: str) -> dict:
        try:
            await self._slots.acquire()
        finally:
            self.waiting -= 1
        work = None
        try:
            work = Path(tempfile.mkdtemp(prefix="run-"))
            _prepare(work, language, code, given)
            return await _execute(language, work)
        finally:
            self._slots.release()
            if work:
                shutil.rmtree(work, ignore_errors=True)


def _prepare(work: Path, name: str, code: str, given: str) -> None:
    language = LANGUAGES[name]
    files = work / "files"
    files.mkdir()
    (files / language.source).write_text(code, encoding="utf-8")
    if language.prelude:
        shutil.copy(config.RUNTIMES_DIR / language.prelude, files)
    # PHP ne sait pas rouvrir l'entrée standard sous WebAssembly : il la lit dans le dossier de travail.
    (files / "input").write_text(given, encoding="utf-8")


async def _execute(language: str, work: Path) -> dict:
    process = await asyncio.create_subprocess_exec(
        sys.executable, "-m", "app.worker", language, str(work),
        cwd=ROOT, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
        env={k: v for k, v in os.environ.items() if k in ("PATH", "PYTHONPATH", "RUNTIMES_DIR") or k.startswith("RUN_")},
    )
    try:
        written, _ = await asyncio.wait_for(process.communicate(), config.WALL_SECONDS)
    except TimeoutError:
        return {**FAILED, "status": "TIMEOUT"}
    finally:
        # Aussi quand la demande est abandonnée : aucun programme ne survit à celui qui l'a demandé.
        if process.returncode is None:
            process.kill()
            await process.wait()
    try:
        return json.loads(written)
    except ValueError:
        if process.returncode in KILLED:
            return {**FAILED, "status": KILLED[process.returncode]}
        # Une panne d'ici, pas une erreur du candidat : elle ne doit pas lui coûter de points.
        raise RuntimeError(f"L'exécution {language} s'est arrêtée avec le code {process.returncode}") from None
