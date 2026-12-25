from fastapi.testclient import TestClient

from app import main
from app.sandbox import Sandbox

client = TestClient(main.app)


def test_one_result_per_input():
    response = client.post("/run", json={"language": "PYTHON", "code": "print(int(input()) * 2)", "inputs": ["1", "x"]})
    assert response.status_code == 200
    first, second = response.json()
    assert (first["status"], first["stdout"]) == ("OK", "2\n")
    assert second["status"] == "ERROR"
    assert client.get("/health").json() == {"status": "UP"}


def test_refuses_what_it_cannot_run(monkeypatch):
    body = {"language": "PYTHON", "code": "", "inputs": [""]}
    for change in ({"language": "BASH"}, {"inputs": []}, {"inputs": [""] * 21}, {"code": "x" * 50_001}):
        assert client.post("/run", json=body | change).status_code == 422
    monkeypatch.setattr(main, "sandbox", Sandbox(max_waiting=0))
    assert client.post("/run", json=body).status_code == 503
