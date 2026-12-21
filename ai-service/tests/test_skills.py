from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
URL = "/api/v1/ai/skills/normalize"


def test_known_skills_take_the_catalogue_name_without_duplicates():
    response = client.post(URL, json={"skills": ["nodejs", " Node ", "postgres", "React", "Outil Maison"]})
    assert response.status_code == 200
    assert response.json() == {"skills": ["Node.js", "PostgreSQL", "React", "Outil Maison"]}


def test_empty_list_and_symbols():
    assert client.post(URL, json={"skills": []}).json() == {"skills": []}
    assert client.post(URL, json={"skills": ["c#", "C++", "cpp"]}).json() == {"skills": ["C#", "C++"]}


def test_invalid_names_are_rejected():
    assert client.post(URL, json={"skills": ["  "]}).status_code in (400, 422)
    assert client.post(URL, json={}).status_code in (400, 422)
