import os
from pathlib import Path


def _number(name: str, default: float) -> float:
    return float(os.environ.get(name) or default)


# Interpréteurs .wasm et leur version précompilée (.cwasm), voir app/build.py.
RUNTIMES_DIR = Path(os.environ.get("RUNTIMES_DIR") or Path(__file__).resolve().parent.parent / "runtimes" / "dist")

# Temps processeur d'un lancement : une machine chargée ne pénalise pas le candidat.
CPU_SECONDS = _number("RUN_CPU_SECONDS", 8)
# Au-delà, le lancement est tué même s'il ne consomme rien (sleep, machine saturée).
WALL_SECONDS = _number("RUN_WALL_SECONDS", 20)
MEMORY_MB = int(_number("RUN_MEMORY_MB", 256))
OUTPUT_BYTES = int(_number("RUN_OUTPUT_KB", 64)) * 1024

# Programmes exécutés en même temps, et demandes qui attendent leur tour avant de répondre 503.
WORKERS = int(_number("RUN_WORKERS", min(4, os.cpu_count() or 1)))
MAX_WAITING = int(_number("RUN_MAX_WAITING", 200))
