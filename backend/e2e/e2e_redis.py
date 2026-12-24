# -*- coding: utf-8 -*-
"""BE-OPS-14 : limite de requêtes commune à deux passerelles, statistiques servies par Redis, et service rendu sans Redis.

Usage : python backend/e2e/e2e_redis.py, après backend/seed/seed_demo.py, sur la stack docker compose (il ajoute deux passerelles
le temps du test, puis arrête et relance Redis). Autre projet compose : COMPOSE_PROJECT_NAME, COMPOSE_FILE et COMPOSE_ENV_FILES.
"""
import json, os, subprocess, sys, time
import httpx

GW = os.environ.get("E2E_GATEWAY", "http://localhost:8080") + "/api/v1"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LIMIT = 4
failures = 0


def check(label, cond, detail=""):
    global failures
    failures += not cond
    print(f"  {'OK  ' if cond else 'FAIL'} {label}" + ("" if cond else f"  {str(detail)[:300]}"), flush=True)


def docker(*args):
    r = subprocess.run(["docker", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, (args, r.stderr[-500:])
    return r.stdout.strip()


def compose(*args):
    return docker("compose", *args)


def redis(*args):
    return compose("exec", "-T", "redis", "sh", "-c", 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli "$@"', "sh", *args)


def attempts(gateways, count):
    """Connexions avec un mauvais compte, une passerelle après l'autre, depuis un seul client du réseau interne."""
    code = ("import json,sys,time,httpx\n"
            "hosts, count, out = sys.argv[2:], int(sys.argv[1]), []\n"
            "for i in range(count):\n"
            "    t = time.time()\n"
            "    r = httpx.post(f'http://{hosts[i % len(hosts)]}:8080/api/v1/auth/login', json={'email': 'inconnu@smartrecruit.test', 'password': 'Mauvais-1234'}, timeout=30)\n"
            "    out.append([r.status_code, int(r.headers.get('Retry-After', 0)), time.time() - t])\n"
            "print(json.dumps(out))")
    return json.loads(compose("exec", "-T", "ai-service", "python", "-c", code, str(count), *gateways))


def ready(gateway):
    for _ in range(90):
        code = f"import httpx; print(httpx.get('http://{gateway}:8080/actuator/health', timeout=5).status_code)"
        try:
            if compose("exec", "-T", "ai-service", "python", "-c", code) == "200":
                return
        except AssertionError:
            pass
        time.sleep(1)
    raise SystemExit(f"{gateway} ne démarre pas")


gateways = []
try:
    for _ in range(2):
        container = compose("run", "-d", "--no-deps", "-e", f"RATE_LIMIT_MAX_REQUESTS={LIMIT}", "api-gateway").splitlines()[-1]
        gateways.append(docker("inspect", "-f", "{{.Config.Hostname}}", container))
    for gateway in gateways:
        ready(gateway)

    print("== Limite de requêtes avec deux passerelles", flush=True)
    for old in redis("--scan", "--pattern", "rate-limit:*").split():  # passage précédent de ce test
        redis("del", old)
    results = attempts(gateways, LIMIT + 4)
    codes = [r[0] for r in results]
    check(f"{LIMIT} essais en tout, pas {LIMIT} par passerelle", 429 not in codes[:LIMIT] and set(codes[LIMIT:]) == {429}, codes)
    check("le délai annoncé vient de la fenêtre commune", all(0 < r[1] <= 300 for r in results[LIMIT:]), results)
    keys = redis("--scan", "--pattern", "rate-limit:*").split()
    check("les compteurs expirent seuls", keys and all(0 < int(redis("pttl", k)) <= 300_000 for k in keys), keys)

    print("== Statistiques du tableau de bord", flush=True)
    client = httpx.Client(timeout=30)
    r = client.post(f"{GW}/auth/login", json={"email": os.environ.get("ADMIN_EMAIL", "admin@smartrecruit.local"), "password": os.environ.get("ADMIN_PASSWORD", "Admin-Dev-2026!")})
    admin = {"Authorization": "Bearer " + r.json()["accessToken"]}
    stats = lambda: client.get(f"{GW}/dashboard/stats/global", headers=admin)
    key = "stats:global:null:null"
    redis("del", key)  # chiffres du moment, pas ceux d'un appel précédent
    first = stats()
    check("les chiffres sont dans Redis, avec une expiration", json.loads(redis("get", key) or "{}") == first.json() and 0 < int(redis("ttl", key)) <= 60, redis("ttl", key))
    redis("set", key, json.dumps({**first.json(), "totalUsers": 987654}), "EX", "30")
    check("et la réponse suivante vient de Redis", stats().json().get("totalUsers") == 987654, stats().text)
    redis("del", key)

    print("== Redis arrêté", flush=True)
    compose("stop", "redis")
    results = attempts(gateways, 2 * LIMIT + 2)
    codes = [r[0] for r in results]
    check("les connexions répondent, chaque passerelle compte seule", 429 not in codes[:2 * LIMIT] and codes[2 * LIMIT:] == [429, 429], codes)
    check("sans attente notable", max(r[2] for r in results) < 5, results)
    r = stats()
    check("les statistiques répondent", r.status_code == 200 and r.json().get("totalUsers") == first.json()["totalUsers"], r.text)
finally:
    compose("up", "-d", "--no-deps", "redis")
    for gateway in gateways:
        docker("rm", "-f", gateway)

back = False
for _ in range(20):  # le client se reconnecte de plus en plus lentement, au pire toutes les 30 s
    time.sleep(5)
    if stats().status_code == 200 and redis("exists", "stats:global:null:null") == "1":
        back = True
        break
check("Redis relancé, les chiffres y reviennent", back)
print(f"\n{failures} échec(s)")
sys.exit(1 if failures else 0)
