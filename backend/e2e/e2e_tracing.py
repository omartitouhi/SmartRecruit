# -*- coding: utf-8 -*-
"""BE-OPS-16 : une candidature envoyée se suit dans Jaeger, de la passerelle au service IA.

Usage : python backend/e2e/e2e_tracing.py, après backend/seed/seed_demo.py, sur la stack docker compose.
"""
import os, sys, time, uuid
import httpx

GW = os.environ.get("E2E_GATEWAY", "http://localhost:8080") + "/api/v1"
JAEGER = os.environ.get("E2E_JAEGER", "http://localhost:16686")
EXPECTED = {"api-gateway", "application-service", "job-service", "user-service", "ai-service"}
c = httpx.Client(timeout=30)


def login(email):
    r = c.post(f"{GW}/auth/login", json={"email": email, "password": "Motdepasse123"})
    r.raise_for_status()
    return {"Authorization": "Bearer " + r.json()["accessToken"]}


recruiter, candidate = login("recruteur@smartrecruit.test"), login("candidat@smartrecruit.test")
job = c.post(f"{GW}/jobs", headers=recruiter, json={
    "title": f"Trace {uuid.uuid4().hex[:6]}", "description": "Offre créée pour vérifier le suivi d'une requête entre les services.",
    "requiredSkills": [{"name": "Java", "mandatory": True, "weight": 3, "minLevel": 3}],
    "experienceLevel": "INTERMEDIATE", "contractType": "CDI", "location": "Tunis"})
assert job.status_code == 201, job.text
job_id = job.json()["id"]
try:
    time.sleep(5)
    sent = c.post(f"{GW}/applications", headers=candidate, json={"jobId": job_id})
    assert sent.status_code == 201, sent.text

    best = set()
    for _ in range(30):
        time.sleep(2)
        r = c.get(f"{JAEGER}/api/traces", params={"service": "api-gateway", "operation": "POST /api/v1/applications/**", "lookback": "1h", "limit": 5})
        for trace in r.json().get("data") or []:
            names = {trace["processes"][s["processID"]]["serviceName"] for s in trace["spans"]}
            text = str(trace["spans"])
            assert job_id not in text and "Bearer" not in text, "une trace contient un identifiant ou un jeton"
            best = max(best, names, key=len)
        if EXPECTED <= best:
            break
    if not best:
        print("opérations connues :", c.get(f"{JAEGER}/api/services/api-gateway/operations").text[:1500])
    print("Services dans la trace de la candidature :", ", ".join(sorted(best)))
finally:
    c.patch(f"{GW}/jobs/{job_id}/status", headers=recruiter, json={"status": "CLOSED"})
sys.exit(0 if EXPECTED <= best else 1)
