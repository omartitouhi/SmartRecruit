"""Le code d'un candidat ne sort pas de son bac à sable, et ne peut pas épuiser la machine."""

import asyncio
import os
import tempfile
import time
from pathlib import Path

import pytest

from app import config
from app.sandbox import Busy, Sandbox


@pytest.fixture(autouse=True)
def short_limits(monkeypatch):
    # Lus par le processus d'exécution dans son environnement, et ici par sandbox.py.
    monkeypatch.setenv("RUN_CPU_SECONDS", "1")
    monkeypatch.setattr(config, "WALL_SECONDS", 4)


def run(language: str, code: str, given: str = "") -> dict:
    return asyncio.run(Sandbox().run(language, code, [given]))[0]


@pytest.mark.parametrize("code", [
    "print(open('/etc/passwd').read())",
    "print(open('/work/../../../../etc/passwd').read())",
    "import os; os.symlink('/etc', '/work/etc')",
    "open('/work/main.py', 'w')",
    "import socket; socket.create_connection(('1.1.1.1', 80), 1)",
    "import subprocess; subprocess.run(['id'])",
    "import os; os.fork()",
    "import ctypes",
])
def test_no_files_network_or_processes(code):
    result = run("PYTHON", code)
    assert (result["status"], result["stdout"]) == ("ERROR", ""), result


def test_sees_nothing_of_the_machine(monkeypatch):
    monkeypatch.setenv("RUN_SECRET", "sesame")
    assert "sesame" not in run("PYTHON", "import os; print(dict(os.environ))")["stdout"]
    assert run("PHP", "<?php var_dump(shell_exec('id'), @scandir('/etc'));")["stdout"] == "bool(false)\nbool(false)\n"
    assert run("JAVASCRIPT", "console.log(typeof std.popen, typeof os.exec, os.readdir('/etc')[1] !== 0)")["stdout"] == "undefined undefined true\n"
    assert run("SQL", ".shell id")["status"] == "ERROR"
    assert run("SQL", "ATTACH '/etc/passwd' AS x; SELECT * FROM x.sqlite_master")["status"] == "ERROR"


@pytest.mark.parametrize(("language", "code", "status"), [
    ("PYTHON", "while True: pass", "TIMEOUT"),
    ("PYTHON", "import time; time.sleep(30)", "TIMEOUT"),
    ("JAVASCRIPT", "while (true);", "TIMEOUT"),
    ("SQL", "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT COUNT(*) FROM c", "TIMEOUT"),
    ("PYTHON", "a = []\nwhile True: a.append('x' * 10**6)", "MEMORY_LIMIT"),
    ("JAVASCRIPT", "const a = []; while (true) a.push(new Array(1e5).fill(1))", "MEMORY_LIMIT"),
    ("PHP", "<?php $a = []; while (true) $a[] = str_repeat('x', 1000000);", "MEMORY_LIMIT"),
    ("PYTHON", "while True: print('x' * 1000)", "OUTPUT_LIMIT"),
])
def test_limits(language, code, status):
    result = run(language, code)
    assert result["status"] == status, result
    assert len(result["stdout"]) <= config.OUTPUT_BYTES


def test_runs_share_nothing_and_leave_nothing(monkeypatch, tmp_path):
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    results = asyncio.run(Sandbox().run("PYTHON", "print(input())", ["a", "b", "c"]))
    assert [r["stdout"] for r in results] == ["a\n", "b\n", "c\n"]
    assert list(tmp_path.iterdir()) == []


def test_an_abandoned_request_stops_its_program(monkeypatch, tmp_path):
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))

    async def abandon():
        task = asyncio.create_task(Sandbox().run("PYTHON", "import time; time.sleep(30)", [""]))
        await asyncio.sleep(0.5)
        task.cancel()
        started = time.monotonic()
        await asyncio.gather(task, return_exceptions=True)
        return time.monotonic() - started

    assert asyncio.run(abandon()) < 2
    assert list(tmp_path.iterdir()) == []
    assert not [p for p in Path("/proc").glob("[0-9]*/cmdline") if str(tmp_path).encode() in _read(p)]


def _read(path: Path) -> bytes:
    try:
        return path.read_bytes()
    except OSError:
        return b""


def test_refuses_when_too_many_wait():
    async def flood():
        sandbox = Sandbox(workers=1, max_waiting=2)
        with pytest.raises(Busy):
            await sandbox.run("PYTHON", "", ["", "", ""])
        assert sandbox.waiting == 0
        return await sandbox.run("PYTHON", "print(1)", ["", ""])

    assert len(asyncio.run(flood())) == 2


def test_a_failure_of_the_platform_is_not_a_wrong_answer(monkeypatch):
    monkeypatch.setenv("RUNTIMES_DIR", os.devnull)
    with pytest.raises(RuntimeError):
        run("SQL", "SELECT 1")
