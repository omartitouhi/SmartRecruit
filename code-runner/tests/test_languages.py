"""Ce que chaque langage offre au candidat : lire l'entrée, écrire le résultat, voir ses erreurs."""

import asyncio

import pytest

from app.sandbox import Sandbox


def run(language: str, code: str, given: str = "") -> dict:
    return asyncio.run(Sandbox().run(language, code, [given]))[0]


@pytest.mark.parametrize(("language", "code", "given", "expected"), [
    ("PYTHON", "a, b = map(int, input().split())\nprint(a + b, 'é')", "2 3", "5 é\n"),
    ("PYTHON", "import sys, math, collections\nprint(len(sys.stdin.read().split()))", "a b\nc", "3\n"),
    ("JAVASCRIPT", "const [a, b] = readLine().split(' ').map(Number); console.log(a + b, readLine(), readLine())", "2 3\r\nfin", "5 fin null\n"),
    ("JAVASCRIPT", "console.log(require('fs').readFileSync(0, 'utf8').split('\\n').length)", "1\n2", "2\n"),
    ("JAVASCRIPT", "console.log([1, 'a', { b: null }], {}, new Set([1]), new Map([['k', 2n]]))", "",
     "[ 1, 'a', { b: null } ] {} Set(1) { 1 } Map(1) { 'k' => 2n }\n"),
    ("JAVASCRIPT", "setTimeout(() => console.log('b'), 5); Promise.resolve().then(() => console.log('a'))", "", "a\nb\n"),
    ("PHP", "<?php $n = (int) fgets(STDIN); echo $n * 2, PHP_EOL, stream_get_contents(STDIN);", "4\nreste", "8\nreste"),
    ("PHP", "<?php echo strrev(trim(file_get_contents('php://stdin')));", "abc\n", "cba"),
    ("SQL", "-- par ville\nSELECT ville, COUNT(*) FROM clients GROUP BY ville ORDER BY ville;",
     "CREATE TABLE clients(ville TEXT); INSERT INTO clients VALUES ('Tunis'), ('Sfax'), ('Tunis')", "Sfax|1\nTunis|2\n"),
])
def test_reads_the_input_and_prints(language, code, given, expected):
    result = run(language, code, given)
    assert (result["status"], result["stdout"]) == ("OK", expected), result


@pytest.mark.parametrize(("language", "code", "message"), [
    ("PYTHON", "print(1/0)", "ZeroDivisionError"),
    ("PYTHON", "def f(:", "SyntaxError"),
    ("JAVASCRIPT", "let x = ;", "SyntaxError"),
    ("JAVASCRIPT", "setTimeout(() => { throw new Error('boum') }, 1)", "boum"),
    ("PHP", "<?php foo();", "undefined function foo"),
    ("SQL", "SELECT nope", "no such column: nope"),
])
def test_shows_the_error(language, code, message):
    result = run(language, code)
    assert result["status"] == "ERROR"
    assert message in result["stderr"]
