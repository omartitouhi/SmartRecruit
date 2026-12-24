# -*- coding: utf-8 -*-
"""BE-OPS-13 : aucun événement perdu quand un service, ou RabbitMQ lui-même, est arrêté.

Usage : python backend/e2e/e2e_messaging.py, après backend/seed/seed_demo.py, sur la stack docker compose (il arrête et
relance des conteneurs). Autre projet compose : variables COMPOSE_PROJECT_NAME, COMPOSE_FILE et COMPOSE_ENV_FILES.
"""
import datetime, json, os, subprocess, sys, time, uuid
import httpx

GW = os.environ.get("E2E_GATEWAY", "http://localhost:8080") + "/api/v1"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PASSWORD = "Motdepasse123"
c = httpx.Client(timeout=30)
failures = 0


def check(label, cond, detail=""):
    global failures
    failures += not cond
    print(f"  {'OK  ' if cond else 'FAIL'} {label}" + ("" if cond else f"  {str(detail)[:300]}"), flush=True)


def compose(*args):
    r = subprocess.run(["docker", "compose", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, (args, r.stderr[-500:])
    return r.stdout


def queues():
    out = compose("exec", "-T", "-e", "HOME=/tmp", "rabbitmq", "rabbitmqctl", "-q", "list_queues", "name", "messages", "--formatter=json")
    return {q["name"]: q["messages"] for q in json.loads(out)}


def publish(event, body):
    """Avec le client de ai-service : le port de RabbitMQ n'est pas publié."""
    compose("exec", "-T", "ai-service", "python", "-c",
            "import sys, pika; from app.messaging import _connect; channel = _connect().channel(); channel.confirm_delivery(); "
            "channel.basic_publish('smartrecruit', sys.argv[1], sys.argv[2].encode(), mandatory=True)", event, json.dumps(body))


def wait(condition, seconds=120):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if condition():
                return True
        except (httpx.HTTPError, AssertionError, KeyError, ValueError):  # conteneur en cours de démarrage
            pass
        time.sleep(1)
    return False


def login(email, password=PASSWORD):
    r = c.post(f"{GW}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, (email, r.status_code, r.text)
    return {"Authorization": "Bearer " + r.json()["accessToken"]}


admin = login(os.environ.get("ADMIN_EMAIL", "admin@smartrecruit.local"), os.environ.get("ADMIN_PASSWORD", "Admin-Dev-2026!"))
recruiter, candidate = login("recruteur@smartrecruit.test"), login("candidat@smartrecruit.test")
candidate_id = c.get(f"{GW}/users/candidates/me", headers=candidate).json()["id"]


def cv_views():
    r = c.get(f"{GW}/dashboard/admin/audit-log", headers=admin, params={"action": "CV_VIEWED", "size": 100})
    return [e for e in r.json()["content"] if e["resourceId"] == candidate_id]


def open_cv():
    assert c.get(f"{GW}/users/candidates/{candidate_id}/cv", headers=recruiter).status_code == 200


def offer():
    r = c.post(f"{GW}/jobs", headers=recruiter, json={
        "title": f"Développeur Java {uuid.uuid4().hex[:6]}", "description": "Développeur Java confirmé, Spring Boot et PostgreSQL au quotidien.",
        "requiredSkills": ["Java", "Spring Boot"], "experienceLevel": "INTERMEDIATE", "contractType": "CDI", "location": "Tunis"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def apply(job_id):
    r = c.post(f"{GW}/applications", headers=candidate, json={"jobId": job_id})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def score(application_id):
    return next(a for a in c.get(f"{GW}/applications/me", headers=candidate).json() if a["id"] == application_id).get("matchScore")


assert wait(lambda: cv_views() is not None), "dashboard-service ne répond pas"
offers = []
try:
    print("== dashboard-service arrêté")
    before = len(cv_views())
    compose("stop", "dashboard-service")
    opened_at = datetime.datetime.now(datetime.timezone.utc)
    open_cv()
    check("la consultation d'un CV attend dans la file", wait(lambda: queues()["dashboard-service.audit"] == 1, 20), queues())
    print("== RabbitMQ redémarré, puis dashboard-service")
    compose("restart", "rabbitmq")
    check("la file survit au redémarrage de RabbitMQ", wait(lambda: queues()["dashboard-service.audit"] == 1, 60))
    time.sleep(3)
    compose("start", "dashboard-service")
    check("elle est journalisée au retour du service", wait(lambda: len(cv_views()) == before + 1))
    logged = datetime.datetime.fromisoformat(cv_views()[0]["timestamp"].replace("Z", "+00:00"))
    check("à l'heure de la consultation, pas du redémarrage", abs((logged - opened_at).total_seconds()) < 5, (logged, opened_at))

    print("== ai-service arrêté")
    compose("stop", "ai-service")
    offers.append(offer())
    application = apply(offers[-1])
    check("analyse de l'offre et score demandés, en attente", wait(lambda: queues()["ai-service.jobs"] == 2, 20), queues())
    check("candidature valide, sans score", score(application) is None)
    compose("start", "ai-service")
    check("score calculé au retour du service", wait(lambda: score(application) is not None))

    print("== message impossible à traiter")
    dead = queues()["ai-service.jobs.dead"]
    publish("match.score-requested", {"applicationId": str(uuid.uuid4()), "cvId": str(uuid.uuid4()), "jobId": offers[-1]})
    offers.append(offer())
    application = apply(offers[-1])
    check("mis de côté après trois échecs", wait(lambda: queues()["ai-service.jobs.dead"] == dead + 1, 60), queues())
    check("il ne bloque pas les suivants", wait(lambda: score(application) is not None, 60))

    print("== RabbitMQ arrêté")
    compose("stop", "rabbitmq")
    before = len(cv_views())
    open_cv()
    check("consultation journalisée par l'appel direct", wait(lambda: len(cv_views()) == before + 1, 40))
    offers.append(offer())
    # Sans file, rien n'ordonne les deux appels : comme avant, la candidature doit suivre l'analyse.
    check("offre analysée par l'appel direct", wait(lambda: "score" in c.get(
        f"{GW}/applications/match-preview", headers=candidate, params={"jobId": offers[-1]}).json(), 60))
    application = apply(offers[-1])
    check("score calculé par l'appel direct", wait(lambda: score(application) is not None, 60))
    compose("start", "rabbitmq")
    check("RabbitMQ de retour", wait(lambda: queues() is not None, 60))
    before = len(cv_views())
    check("les services s'y reconnectent seuls", wait(lambda: "dashboard-service.audit" in compose(
        "exec", "-T", "-e", "HOME=/tmp", "rabbitmq", "rabbitmqctl", "-q", "list_consumers"), 60))
    open_cv()
    check("et les événements repassent par la file", wait(lambda: len(cv_views()) == before + 1, 30))
finally:
    compose("start", "rabbitmq", "ai-service", "dashboard-service")
    for job_id in offers:
        c.patch(f"{GW}/jobs/{job_id}/status", headers=recruiter, json={"status": "CLOSED"})

print(f"\n{failures} échec(s)")
sys.exit(bool(failures))
