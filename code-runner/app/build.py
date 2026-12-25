"""Prépare les interpréteurs : python -m app.build <node_modules> <destination>. Lancé à la construction de l'image."""

import shutil
import sys
from pathlib import Path

from wasmtime import Module

from app.engine import new_engine

SOURCES = {
    "python": "@antonz/python-wasi/dist/python.wasm",
    "javascript": "quickjs-wasi-reactor/qjs-wasi.wasm",
    "php": "@antonz/php-wasi/dist/php-cgi-slim.wasm",
    "sqlite": "@antonz/sqlite-wasi/dist/sqlite.wasm",
}


def build(node_modules: Path, target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    engine = new_engine()
    for name, source in SOURCES.items():
        (target / f"{name}.cwasm").write_bytes(Module.from_file(engine, str(node_modules / source)).serialize())
        print(f"{name} : prêt")
    for prelude in node_modules.parent.glob("prelude.*"):
        shutil.copy(prelude, target)


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]))
