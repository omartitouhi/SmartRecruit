"""Exécute UN programme de candidat puis s'arrête : python -m app.worker <langage> <dossier de travail>.

Le code tourne dans WebAssembly : il ne voit que le dossier de travail, en lecture seule, et trois flux. Il n'a ni
réseau, ni processus, ni variables d'environnement de la machine, parce que rien de tout cela n'est branché. Ce processus
ajoute une deuxième barrière : temps processeur, taille des fichiers et nombre de descripteurs limités par le noyau.
"""

import json
import resource
import struct
import sys
import threading
import time
from pathlib import Path

from wasmtime import ExitTrap, Func, Instance, Linker, Module, Store, Trap, TrapCode, WasiConfig, WasmtimeError

from app import config
from app.engine import new_engine
from app.languages import LANGUAGES, Language

OUT_OF_MEMORY = ("MemoryError", "out of memory", "Out of memory", "Allowed memory size")
LOOP_IDLE = -1
WASI, OLD_WASI = "wasi_snapshot_preview1", "wasi_unstable"


class Output:
    """Sorties du programme, coupées à la même limite pour les deux."""

    def __init__(self, limit: int):
        self.limit = limit
        self.streams = {"stdout": bytearray(), "stderr": bytearray()}
        self.exceeded = False

    def writer(self, name: str):
        stream = self.streams[name]

        def write(data: bytes) -> int:
            room = self.limit - len(stream)
            stream.extend(data[:room])
            if len(data) > room:
                self.exceeded = True
            return len(data)

        return write

    def text(self, name: str) -> str:
        return self.streams[name].decode("utf-8", errors="replace")


def _limit_process() -> None:
    cpu = int(config.CPU_SECONDS) + 2
    resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu + 1))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def _define_old_wasi(store: Store, linker: Linker, module: Module) -> None:
    """SQLite est compilé pour la version 0 de WASI : mêmes fonctions, sauf l'ordre des origines de fd_seek."""
    needed = [i.name for i in module.imports if i.module == OLD_WASI]
    for name in needed:
        function = linker.get(store, WASI, name)
        if name == "fd_seek":
            seek = function
            function = Func(store, seek.type(store), lambda fd, offset, whence, out: seek(store, fd, offset, (whence + 1) % 3, out))
        linker.define(store, OLD_WASI, name, function)


def _start(store: Store, instance: Instance, argv: list[str]) -> int:
    exports = instance.exports(store)
    command = exports.get("_start")
    if command:
        command(store)
        return 0
    # QuickJS n'est publié qu'en « réacteur » : on lui passe ses arguments, puis on déroule ses promesses et minuteries.
    exports["_initialize"](store)
    if exports["qjs_init_argv"](store, len(argv), _strings(store, exports, argv)) != 0:
        return 1
    context = exports["qjs_get_context"](store)
    while (wait := exports["js_std_loop_once"](store, context)) >= 0:
        time.sleep(wait / 1000)
    if wait != LOOP_IDLE:
        exports["js_std_dump_error"](store, context)
    # Un réacteur ne se termine pas : sans cela, ce qui reste dans le tampon de sortie serait perdu.
    flush = b"flushOutput()"
    exports["JS_Eval"](store, context, _string(store, exports, flush), len(flush), _string(store, exports, b"end"), 0)
    return 0 if wait == LOOP_IDLE else 1


def _string(store: Store, exports, data: bytes) -> int:
    pointer = exports["malloc"](store, len(data) + 1)
    exports["memory"].write(store, data + b"\0", pointer)
    return pointer


def _strings(store: Store, exports, values: list[str]) -> int:
    pointers = [_string(store, exports, value.encode()) for value in values]
    return _string(store, exports, struct.pack(f"<{len(pointers)}I", *pointers))


def run(language: Language, work: Path) -> dict:
    engine = new_engine()
    module = Module.deserialize_file(engine, str(config.RUNTIMES_DIR / f"{language.runtime}.cwasm"))
    output = Output(config.OUTPUT_BYTES)
    argv = language.arguments(work / "files")

    wasi = WasiConfig()
    wasi.argv = argv
    wasi.env = list(language.env)
    wasi.stdin_file = str(work / "files" / "input")
    wasi.stdout_custom = output.writer("stdout")
    wasi.stderr_custom = output.writer("stderr")
    if not language.inline:
        wasi.preopen_dir(str(work / "files"), "/work", False)

    store = Store(engine)
    memory_limit = config.MEMORY_MB * 1024 * 1024
    store.set_wasi(wasi)
    store.set_limits(memory_size=memory_limit, instances=1, memories=1)
    store.set_epoch_deadline(1)
    linker = Linker(engine)
    linker.define_wasi()
    _define_old_wasi(store, linker, module)
    instance = linker.instantiate(store, module)

    started = time.process_time()
    done = threading.Event()

    def watch() -> None:
        while not done.wait(0.02):
            if output.exceeded or time.process_time() - started > config.CPU_SECONDS:
                engine.increment_epoch()
                return

    threading.Thread(target=watch, daemon=True).start()
    try:
        code = _start(store, instance, argv)
        status = "OK" if code == 0 else "ERROR"
    except ExitTrap as exit_:
        status = "OK" if exit_.code == 0 else "ERROR"
    except Trap as trap:
        status = "TIMEOUT" if trap.trap_code == TrapCode.INTERRUPT else "ERROR"
    except WasmtimeError:
        status = "ERROR"
    finally:
        done.set()
    if output.exceeded:
        status = "OUTPUT_LIMIT"
    elif status == "ERROR" and (
        any(sign in output.text("stderr") for sign in OUT_OF_MEMORY)
        # PHP n'a parfois plus la place d'écrire son message.
        or instance.exports(store)["memory"].data_len(store) > 0.9 * memory_limit
    ):
        status = "MEMORY_LIMIT"
    return {
        "status": status,
        "stdout": output.text("stdout"),
        "stderr": output.text("stderr"),
        "durationMs": round((time.process_time() - started) * 1000),
    }


if __name__ == "__main__":
    _limit_process()
    json.dump(run(LANGUAGES[sys.argv[1]], Path(sys.argv[2])), sys.stdout)
