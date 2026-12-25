# -*- coding: utf-8 -*-
"""Test de bout en bout de toute la plateforme via le gateway et le frontend (nginx).

Usage : python backend/e2e/e2e_full.py                   (docker compose, ports par défaut)
        E2E_TARGET=k8s python backend/e2e/e2e_full.py    (kind : les logs sont lus avec kubectl)
Prérequis : pip install -r backend/e2e/requirements.txt, et la stack démarrée avec OPENROUTER_API_KEY.
Les e-mails (vérification d'adresse, mot de passe, invitation, statut) sont lus dans MailHog (http://localhost:8025,
variable MAILHOG_URL) ; sans MailHog (kind), les comptes doivent être créés vérifiés (EMAIL_VERIFICATION_REQUIRED=false).
"""
import base64, io, os, re, subprocess, sys, time, uuid
import httpx
from reportlab.pdfgen import canvas
import mailhog

GW = os.environ.get("E2E_GATEWAY", "http://localhost:8080") + "/api/v1"
WEB = os.environ.get("E2E_WEB", "http://localhost:5173") + "/api/v1"
TARGET = os.environ.get("E2E_TARGET", "compose")
# Racine du monorepo (docker-compose.yml) : backend/e2e/ -> ../..
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "admin@smartrecruit.local")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "Admin-Dev-2026!")
PW = "Motdepasse123"


def make_cv():
    lines = ["Sami Ben Ali", "Ingenieur logiciel - Tunis", "", "Competences", "Java, Spring Boot, PostgreSQL, Docker, React, Git", "",
             "Experience professionnelle", "Backend Developer - Acme Tech (2022-01 - Present)", "Developpement de microservices Spring Boot et API REST",
             "Stagiaire Java - Beta Soft (2021-06 - 2021-09)", "", "Formation", "Master Genie Logiciel - ESPRIT, 2025",
             "Licence Informatique - ISI, 2022", "", "Langues", "Francais, Anglais"]
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer)
    for i, line in enumerate(lines):
        pdf.drawString(60, 800 - 20 * i, line)
    pdf.save()
    return buffer.getvalue()


CV_BYTES = make_cv()


def user_service_logs():
    if TARGET == "k8s":
        cmd = ["kubectl", "-n", "smartrecruit", "logs", "deploy/user-service", "--tail=400"]
    else:
        cmd = ["docker", "compose", "logs", "--tail", "400", "user-service"]
    return subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace").stdout


c = httpx.Client(timeout=90)
MAIL = mailhog.available()
ok = fail = 0
failures = []


def check(label, cond, detail=""):
    global ok, fail
    if cond:
        ok += 1
        print(f"  OK   {label}")
    else:
        fail += 1
        failures.append(label)
        print(f"  FAIL {label}  {str(detail)[:200]}")


def section(name):
    print(f"\n== {name}")


def tag():
    return uuid.uuid4().hex[:6]


def verify_email(email):
    """BE-AUTH-08 : ouvre le lien reçu dans MailHog (le compte peut ensuite postuler ou publier)."""
    token = mailhog.token_in(mailhog.wait_for(email, mailhog.VERIFY_SUBJECT), "verify-email")
    assert token, f"aucun e-mail de verification pour {email} dans MailHog ({mailhog.MAILHOG})"
    r = c.post(f"{GW}/auth/verify-email", json={"token": token})
    assert r.status_code == 204, (email, r.status_code, r.text)
    return token


def register(role, label, verified=True):
    email = f"{label}-{tag()}@e2e.test"
    r = c.post(f"{GW}/auth/register", json={"email": email, "password": PW, "role": role})
    assert r.status_code == 201, (label, r.status_code, r.text)
    if verified and r.json().get("emailVerified") is False:
        verify_email(email)
    return email, r.json()["id"], login(email)


def login(email, password=PW):
    r = c.post(f"{GW}/auth/login", json={"email": email, "password": password})
    return {"Authorization": "Bearer " + r.json()["accessToken"]} if r.status_code == 200 else None


def candidate_with_cv(label):
    email, cid, H = register("CANDIDATE", label)
    c.put(f"{GW}/users/candidates/me", headers=H, json={"firstName": "Sami", "lastName": label, "email": email, "phone": "+216 20 000 000",
          "location": "Tunis", "skills": ["Java"], "experiences": [], "education": [], "languages": ["Francais"]})
    c.post(f"{GW}/users/candidates/me/cv", headers=H, files={"file": ("cv.pdf", io.BytesIO(CV_BYTES), "application/pdf")})
    for _ in range(40):
        p = c.get(f"{GW}/users/candidates/me", headers=H).json()
        if p.get("cvAnalysisStatus") in ("DONE", "FAILED") or p.get("cvParsedAt"):
            break
        time.sleep(2)
    return email, cid, H, p


RUN = uuid.uuid4().hex[:8]  # rend les filtres de recherche uniques d'une exécution à l'autre
JOB = {"title": f"Developpeur Java Backend {RUN}", "description": "Nous recherchons un developpeur Java confirme (3 a 5 ans) maitrisant Spring Boot, PostgreSQL, Docker et Kubernetes.",
       "requiredSkills": ["Java", "Spring Boot", "PostgreSQL", "Docker", "Kubernetes", f"Skill{RUN}"], "experienceLevel": "INTERMEDIATE", "contractType": "CDI", "location": "Tunis"}

# ---------------------------------------------------------------- comptes
section("Comptes")
admin_email, admin_pw = ADMIN_EMAIL, ADMIN_PASSWORD
HA = login(admin_email, admin_pw)
check("administrateur de demarrage peut se connecter", HA is not None)
r1_email, r1_id, H1 = register("RECRUITER", "rec1")
r2_email, r2_id, H2 = register("RECRUITER", "rec2")
r3_email, r3_id, H3 = register("RECRUITER", "rec3")
r4_email, r4_id, H4 = register("RECRUITER", "rec4")
c1_email, c1_id, HC1, c1_profile = candidate_with_cv("cand1")
check("CV du candidat analyse (cvAnalysisStatus=DONE)", c1_profile.get("cvAnalysisStatus") == "DONE", c1_profile.get("cvAnalysisStatus"))
r = c.get(f"{GW}/users/candidates/me/cv-suggestions", headers=HC1)
check("suggestions du CV (200, competences + dates YYYY-MM)", r.status_code == 200 and "Java" in r.json().get("skills", []), r.text[:120])
if r.status_code == 200 and r.json().get("experiences"):
    check("dates des suggestions au format YYYY-MM", re.fullmatch(r"\d{4}-\d{2}", r.json()["experiences"][0]["startDate"]) is not None, r.json()["experiences"][0])

# ---------------------------------------------------------------- entreprises
section("Entreprises (BE-COMP)")
co = {"name": "Acme Tech", "sector": "Logiciel", "description": "Editeur de logiciels", "logoUrl": None}
r = c.post(f"{GW}/users/companies", headers=H1, json=co)
check("recruteur cree son entreprise (201)", r.status_code == 201, r.text[:150])
co1 = r.json() if r.status_code == 201 else {}
check("le createur est premier membre", r1_id in co1.get("members", []), co1)
# BE-SUB-01 : l'offre gratuite s'arrete a 3 offres en ligne, le scenario en publie davantage.
check("formule modifiable par un proprietaire seulement (403/404)", c.put(f"{GW}/users/companies/{co1.get('id')}/plan", headers=H2, json={"plan": "PREMIUM"}).status_code in (403, 404))
r = c.put(f"{GW}/users/companies/{co1.get('id')}/plan", headers=H1, json={"plan": "PREMIUM"})
check("passage a l'offre Premium (200)", r.status_code == 200, r.text[:150])
check("seconde entreprise du meme recruteur refusee (409)", c.post(f"{GW}/users/companies", headers=H1, json=co).status_code == 409)
check("un candidat ne peut pas creer d'entreprise (403)", c.post(f"{GW}/users/companies", headers=HC1, json=co).status_code == 403)
check("creation avec champs manquants (400)", c.post(f"{GW}/users/companies", headers=H4, json={"name": ""}).status_code == 400)
check("GET /companies/me (200)", c.get(f"{GW}/users/companies/me", headers=H1).status_code == 200)
check("GET /companies/me sans entreprise (404)", c.get(f"{GW}/users/companies/me", headers=H4).status_code == 404)
check("vue publique d'une entreprise (candidat, 200)", c.get(f"{GW}/users/companies/{co1.get('id')}", headers=HC1).status_code == 200)
r = c.patch(f"{GW}/users/companies/{co1.get('id')}", headers=H1, json={"description": "Nouvelle description"})
check("modification par un membre (200)", r.status_code == 200 and r.json().get("description") == "Nouvelle description", r.text[:120])
r2 = c.post(f"{GW}/users/companies", headers=H2, json={"name": "Beta Corp", "sector": "Conseil", "description": "Conseil"})
co2 = r2.json() if r2.status_code == 201 else {}
check("modification par un non-membre (403)", c.patch(f"{GW}/users/companies/{co1.get('id')}", headers=H2, json={"name": "Hack"}).status_code == 403)

# invitation
r = c.post(f"{GW}/users/companies/{co1.get('id')}/invitations", headers=H1, json={"email": r3_email})
check("invitation creee (201, PENDING)", r.status_code == 201 and r.json().get("status") == "PENDING", r.text[:150])
check("le jeton n'est pas expose par l'API", "token" not in r.text.lower() or r.json().get("token") is None, r.text[:150])
check("invitation en doublon (409)", c.post(f"{GW}/users/companies/{co1.get('id')}/invitations", headers=H1, json={"email": r3_email}).status_code == 409)
check("invitation par un non-membre (403)", c.post(f"{GW}/users/companies/{co1.get('id')}/invitations", headers=H2, json={"email": "x@e2e.test"}).status_code == 403)
check("liste des invitations (200)", c.get(f"{GW}/users/companies/{co1.get('id')}/invitations", headers=H1).status_code == 200)
if MAIL:  # BE-NOTIF-02 : le lien d'acceptation arrive par e-mail
    invitation_mail = mailhog.wait_for(r3_email, mailhog.INVITATION_SUBJECT)
    check("e-mail d'invitation recu (MailHog) avec le nom de l'entreprise",
          invitation_mail is not None and "Acme Tech" in invitation_mail["subject"], invitation_mail and invitation_mail["subject"])
    token = mailhog.token_in(invitation_mail, "accept-invitation")
    check("jeton d'invitation dans le lien /accept-invitation de l'e-mail", token is not None)
else:  # kind : MAIL_ENABLED=false, l'e-mail est ecrit dans les logs
    logs = user_service_logs()
    m = re.findall(r"[Tt]oken[=: ]+([A-Za-z0-9_\-]{20,})", logs)
    token = m[-1] if m else None
    check("jeton d'invitation retrouve dans les logs (mode dev)", token is not None)
if token:
    check("acceptation avec un faux jeton (400/404/410)", c.post(f"{GW}/users/companies/invitations/accept", headers=H3, json={"token": "x" * 40}).status_code in (400, 404, 410))
    r = c.post(f"{GW}/users/companies/invitations/accept", headers=H3, json={"token": token})
    check("invitation acceptee, le recruteur est rattache (200)", r.status_code == 200 and r3_id in r.json().get("members", []), r.text[:150])
    check("le membre invite voit l'entreprise (GET me)", c.get(f"{GW}/users/companies/me", headers=H3).status_code == 200)

# ---------------------------------------------------------------- profils recruteurs et preferences candidat
section("Profil recruteur et preferences candidat (BE-COMP-08, BE-USER-13)")
RP = {"firstName": "Nadia", "lastName": "Karray", "jobTitle": "Responsable recrutement", "phone": "+216 71 800 101",
      "photoUrl": "https://cdn.e2e.test/nadia.jpg", "linkedinUrl": "https://www.linkedin.com/in/nadia-karray", "bio": "Je recrute."}
check("profil recruteur absent au depart (404)", c.get(f"{GW}/users/recruiters/me", headers=H1).status_code == 404)
check("profil recruteur sans nom refuse (400)", c.put(f"{GW}/users/recruiters/me", headers=H1, json={**RP, "lastName": ""}).status_code == 400)
r = c.put(f"{GW}/users/recruiters/me", headers=H1, json=RP)
check("profil recruteur cree (201)", r.status_code == 201 and r.json().get("jobTitle") == RP["jobTitle"], r.text[:150])
check("profil recruteur mis a jour (200)", c.put(f"{GW}/users/recruiters/me", headers=H1, json={**RP, "jobTitle": "DRH"}).status_code == 200)
check("profil recruteur reserve aux recruteurs (403)", c.put(f"{GW}/users/recruiters/me", headers=HC1, json=RP).status_code == 403)
r = c.get(f"{GW}/users/recruiters/{r1_id}", headers=HC1)
check("profil public vu par un candidat, sans telephone", r.status_code == 200 and r.json().get("phone") is None and r.json().get("jobTitle") == "DRH", r.text[:150])
r = c.get(f"{GW}/users/recruiters/{r1_id}", headers=H2)
check("profil public vu par un recruteur, avec telephone", r.status_code == 200 and r.json().get("phone") == RP["phone"], r.text[:150])
PREFS = {"targetTitles": ["Ingenieur backend"], "contractTypes": ["CDI"], "expectedSalary": 3500, "remote": ["HYBRID"],
         "locations": ["Tunis"], "willingToRelocate": False, "availability": "ACTIVE", "availableFrom": None, "noticePeriodWeeks": 4}
r = c.put(f"{GW}/users/candidates/me/preferences", headers=HC1, json=PREFS)
check("preferences du candidat enregistrees (200)", r.status_code == 200 and r.json().get("preferences", {}).get("availability") == "ACTIVE", r.text[:150])
check("preferences invalides refusees (400)", c.put(f"{GW}/users/candidates/me/preferences", headers=HC1, json={**PREFS, "noticePeriodWeeks": 99}).status_code == 400)
r = c.get(f"{GW}/users/candidates/{c1_id}", headers=H1)
check("disponibilite visible du recruteur", r.status_code == 200 and r.json().get("preferences", {}).get("availability") == "ACTIVE", r.text[:150])

section("Profil candidat enrichi (BE-USER-09, 12, 14, 15)")
ME, SEEN = f"{GW}/users/candidates/me", f"{GW}/users/candidates/{c1_id}"
RICH = {"headline": "Developpeur backend", "about": "J'aime les API.", "softSkills": ["Rigueur", "rigueur"], "interests": ["Echecs"],
        "certifications": [{"name": "CKA", "issuer": "CNCF", "issuedAt": "2020-01-01", "expiresAt": "2023-01-01", "credentialUrl": "https://cncf.test/v?a=1&reg=2"}]}
check("profil enrichi enregistre (200)", c.patch(ME, headers=HC1, json=RICH).status_code == 200)
r = c.get(SEEN, headers=H1)
seen = r.json() if r.status_code == 200 else {}
check("titre et presentation visibles du recruteur", seen.get("headline") == RICH["headline"] and seen.get("about") == RICH["about"], r.text[:200])
check("certification expiree marquee expiree", [x["expired"] for x in seen.get("certifications", [])] == [True]
      and seen["certifications"][0]["credentialUrl"].endswith("&reg=2"), seen.get("certifications"))
check("soft skills sans doublon", seen.get("softSkills") == ["Rigueur"], seen.get("softSkills"))
check("lien de certification non https refuse (400)", c.patch(ME, headers=HC1, json={"certifications": [{**RICH["certifications"][0], "credentialUrl": "http://cncf.test"}]}).status_code == 400)
check("11 soft skills refusees (400)", c.patch(ME, headers=HC1, json={"softSkills": [f"s{i}" for i in range(11)]}).status_code == 400)
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "quality", "postman", "couverture-exemple.png"), "rb") as f:
    PICTURE = f.read()
r = c.put(f"{ME}/photo", headers=HC1, files={"file": ("moi.png", PICTURE, "image/png")})
check("photo enregistree (200)", r.status_code == 200 and r.json().get("photoUrl"), r.text[:200])
r = c.get(f"{SEEN}/photo", headers=H1)
check("photo lue par le recruteur, en JPEG", r.status_code == 200 and r.content[:3] == b"\xff\xd8\xff", r.status_code)
_, _, HO = register("CANDIDATE", "curieux")
check("photo d'un autre candidat interdite (403)", c.get(f"{SEEN}/photo", headers=HO).status_code == 403)
check("photo sans jeton refusee (401)", c.get(f"{SEEN}/photo").status_code == 401)
check("photo au format refuse (400)", c.put(f"{ME}/photo", headers=HC1, files={"file": ("a.gif", b"GIF89a", "image/gif")}).status_code == 400)
r = c.put(f"{ME}/visibility", headers=HC1, json={"phone": False, "location": False, "expectedSalary": False, "searchable": False})
check("visibilite enregistree, le candidat garde ses valeurs", r.status_code == 200 and r.json()["preferences"]["expectedSalary"] == 3500, r.text[:200])
seen = c.get(SEEN, headers=H1).json()
check("champs masques non renvoyes au recruteur, email conserve", seen["phone"] is None and seen["location"] is None
      and seen["preferences"]["expectedSalary"] is None and bool(seen["email"]), seen)
check("reglage de visibilite manquant refuse (400)", c.put(f"{ME}/visibility", headers=HC1, json={"phone": True}).status_code == 400)

TALENTS = f"{GW}/users/candidates/search"
SKILL = f"Competence{int(time.time())}"
def talents(**params):
    return [x["id"] for x in c.get(TALENTS, headers=H1, params=params).json()["content"]]
MY_SKILLS = c.get(ME, headers=HC1).json()["skills"]
c.patch(ME, headers=HC1, json={"skills": [*MY_SKILLS, {"name": SKILL, "level": "ADVANCED"}]})
check("candidat absent de la CVtheque sans accord", talents(skills=SKILL) == [])
c.put(f"{ME}/visibility", headers=HC1, json={"phone": True, "location": True, "expectedSalary": True, "searchable": True})
r = c.get(TALENTS, headers=H1, params={"skills": SKILL, "q": "une personne qui a fait du back-end"})
match = next(iter(r.json().get("content", [])), {}) if r.status_code == 200 else {}
check("CVtheque : recherche libre, avec ce qui rapproche le profil (AI-SEARCH-01)", match.get("id") == c1_id and bool((match.get("match") or {}).get("reason")), r.text[:200])
check("CVtheque : classement interne non expose (403)", c.post(f"{GW}/ai/talent-search/rank", headers=H1, json={"query": "java", "candidateIds": [c1_id]}).status_code == 403)
check("candidat trouve par competence et niveau", talents(skills=SKILL.lower(), minLevel="INTERMEDIATE") == [c1_id])
check("niveau trop bas ecarte", talents(skills=SKILL, minLevel="EXPERT") == [])
check("resultats sans coordonnees", "email" not in c.get(TALENTS, headers=H1, params={"skills": SKILL}).json()["content"][0])
check("CVtheque interdite aux candidats (403)", c.get(TALENTS, headers=HC1).status_code == 403)
POOL = f"{GW}/users/talent-lists"
pool_id = c.post(POOL, headers=H1, json={"name": "Backend"}).json()["id"]
r = c.put(f"{POOL}/{pool_id}/candidates/{c1_id}", headers=H1, json={"tags": ["senior"]})
check("candidat ajoute au vivier (204)", r.status_code == 204, r.text[:200])
check("vivier avec ses tags", [x["tags"] for x in c.get(f"{POOL}/{pool_id}/candidates", headers=H1).json()] == [["senior"]])
check("vivier interdit aux candidats (403)", c.get(POOL, headers=HC1).status_code == 403)
c.put(f"{ME}/visibility", headers=HC1, json={"phone": True, "location": True, "expectedSalary": True, "searchable": False})
check("candidat retire de la CVtheque aussitot", talents(skills=SKILL) == [])
check("candidat retire du vivier aussitot", c.get(f"{POOL}/{pool_id}/candidates", headers=H1).json() == [])
c.patch(ME, headers=HC1, json={"skills": MY_SKILLS})

_, rx_id, HX = register("RECRUITER", "recx")
c.put(f"{GW}/users/recruiters/me", headers=HX, json=RP)
check("suppression du compte recruteur (204)", c.delete(f"{GW}/users/recruiters/me", headers=HX, params={"confirm": "true"}).status_code == 204)
check("profil du recruteur supprime (404)", c.get(f"{GW}/users/recruiters/{rx_id}", headers=H1).status_code == 404)

# ---------------------------------------------------------------- offres
section("Offres (BE-JOB)")
check("publication sans entreprise (403)", c.post(f"{GW}/jobs", headers=H4, json=JOB).status_code == 403)
check("publication par un candidat (403)", c.post(f"{GW}/jobs", headers=HC1, json=JOB).status_code == 403)
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB, "title": ""})
check("publication invalide (400 + fieldErrors)", r.status_code == 400 and "fieldErrors" in r.text, r.text[:150])
r = c.post(f"{GW}/jobs", headers=H1, json=JOB)
check("publication (201, PUBLISHED)", r.status_code == 201 and r.json().get("status") == "PUBLISHED", r.text[:150])
job = r.json() if r.status_code == 201 else {}
job_id = job.get("id")
check("l'offre est liee a l'entreprise du recruteur", job.get("companyId") == co1.get("id"), job)
job_skills = job.get("requiredSkills") or [{}]
check("ancien format accepte : description = missions, competences obligatoires poids 3 (BE-JOB-17/18)",
      job.get("missions") == JOB["description"] and job_skills[0].get("name") == "Java"
      and all(s.get("mandatory") is True and s.get("weight") == 3 for s in job_skills), job)
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB, "requiredSkills": [{"name": "Java", "mandatory": False, "weight": 4}]})
check("aucune competence obligatoire (400, BE-JOB-18)", r.status_code == 400 and "requiredSkills" in r.json().get("fieldErrors", {}), r.text[:150])
r = c.post(f"{GW}/jobs", headers=H3, json={**JOB, "title": f"Data Engineer Python {RUN}", "requiredSkills": ["Python", "Spark"], "location": f"Sfax-{RUN}", "contractType": "CDD"})
job2_id = r.json().get("id") if r.status_code == 201 else None
check("un autre membre de l'entreprise peut publier (201)", r.status_code == 201, r.text[:120])
time.sleep(4)  # analyse IA asynchrone apres publication
r = c.get(f"{GW}/jobs", headers=HC1)
check("recherche candidat (200, paginee)", r.status_code == 200 and "content" in r.json() and r.json().get("totalElements", 0) >= 2, r.text[:150])
r = c.get(f"{GW}/jobs", headers=HC1, params={"keyword": f"Python {RUN}"})
check("filtre keyword", r.status_code == 200 and all("Python" in (j["title"] + j["description"]) for j in r.json()["content"]) and len(r.json()["content"]) == 1, r.text[:150])
r = c.get(f"{GW}/jobs", headers=HC1, params={"location": f"Sfax-{RUN}"})
check("filtre location", r.status_code == 200 and len(r.json()["content"]) == 1)
r = c.get(f"{GW}/jobs", headers=HC1, params={"skills": f"Skill{RUN}"})
check("filtre skills", r.status_code == 200 and len(r.json()["content"]) == 1)
r = c.get(f"{GW}/jobs", headers=HC1, params={"contractType": "CDD", "keyword": RUN})
check("filtre contractType", r.status_code == 200 and len(r.json()["content"]) == 1)
r = c.get(f"{GW}/jobs", headers=HC1)
check("offres recentes d'abord", r.status_code == 200 and r.json()["content"][0]["id"] == job2_id, [j["title"] for j in r.json()["content"]])
check("nom de l'entreprise dans les resultats", r.json()["content"][0].get("companyName") == "Acme Tech", r.json()["content"][0])
check("detail d'une offre (200)", c.get(f"{GW}/jobs/{job_id}", headers=HC1).status_code == 200)
check("modification par le proprietaire (200)", c.patch(f"{GW}/jobs/{job_id}", headers=H1, json={"location": "Ariana"}).status_code == 200)
check("modification par une autre entreprise (403)", c.patch(f"{GW}/jobs/{job_id}", headers=H2, json={"location": "Hack"}).status_code == 403)
r = c.get(f"{GW}/jobs", headers=H1, params={"companyId": "me"})
check("mes offres (companyId=me) avec compteur de candidatures", r.status_code == 200 and all("applicationsCount" in j for j in r.json()["content"]) and len(r.json()["content"]) == 2, r.text[:200])
check("transition de statut interdite (400)", c.patch(f"{GW}/jobs/{job_id}/status", headers=H1, json={"status": "DRAFT"}).status_code == 400)

# ---------------------------------------------------------------- recherche tolérante (BE-OPS-15)
section("Recherche avec fautes et synonymes (BE-OPS-15)")


def found_jobs(keyword):
    r = c.get(f"{GW}/jobs", headers=HC1, params={"keyword": keyword, "size": 50})
    return [j["id"] for j in r.json().get("content", [])] if r.status_code == 200 else []


# Au premier démarrage, l'index peut encore être en création : la recherche exacte répond en attendant.
for _ in range(75):
    if job_id in found_jobs("devlopeur java"):
        break
    time.sleep(2)
check("« devlopeur java » trouve l'offre « Developpeur Java »", job_id in found_jobs("devlopeur java"))
check("« dev java backend » la trouve par synonyme", job_id in found_jobs("dev java backend"))
r = c.get(f"{GW}/jobs/facets", headers=HC1, params={"keyword": "devlopeur java"})
check("nombre d'offres par ville, contrat et niveau", r.status_code == 200 and any(f["value"] == "Ariana" and f["count"] >= 1 for f in r.json()["locations"])
      and any(f["value"] == "CDI" for f in r.json()["contractTypes"]) and any(f["value"] == "INTERMEDIATE" for f in r.json()["experienceLevels"]), r.text[:200])

# ---------------------------------------------------------------- candidatures et matching
section("Candidatures et matching (BE-APP, BE-MATCH)")
r = c.get(f"{GW}/applications/match-preview", headers=HC1, params={"jobId": job_id})
check("apercu du score via le backend (200, score + criteres)", r.status_code == 200 and "score" in r.json() and len(r.json().get("criteria", [])) == 3, r.text[:150])
t0 = time.time()
r = c.get(f"{GW}/applications/match-preview", headers=HC1, params={"jobId": job_id})
check("apercu en cache (reponse rapide)", r.status_code == 200 and time.time() - t0 < 3, f"{time.time()-t0:.1f}s")
c2_email, c2_id, HC2 = register("CANDIDATE", "nocv")
check("candidature sans profil/CV (422)", c.post(f"{GW}/applications", headers=HC2, json={"jobId": job_id}).status_code == 422)
check("candidature par un recruteur (403)", c.post(f"{GW}/applications", headers=H1, json={"jobId": job_id}).status_code == 403)
check("candidature sur une offre inconnue (404)", c.post(f"{GW}/applications", headers=HC1, json={"jobId": str(uuid.uuid4())}).status_code == 404)
r = c.post(f"{GW}/applications", headers=HC1, json={"jobId": job_id})
check("candidature (201, RECEIVED)", r.status_code == 201 and r.json().get("status") == "RECEIVED", r.text[:150])
app = r.json() if r.status_code == 201 else {}
app_id = app.get("id")
check("repostuler (409)", c.post(f"{GW}/applications", headers=HC1, json={"jobId": job_id}).status_code == 409)
for _ in range(30):
    mine = c.get(f"{GW}/applications/me", headers=HC1).json()
    if mine and mine[0].get("matchScore"):
        break
    time.sleep(2)
check("score IA associe a la candidature en arriere-plan", bool(mine and mine[0].get("matchScore")), mine[:1])
c3_email, c3_id, HC3, _ = candidate_with_cv("cand3")
r = c.post(f"{GW}/applications", headers=HC3, json={"jobId": job_id})
check("seconde candidature (201)", r.status_code == 201)
app3_id = r.json().get("id") if r.status_code == 201 else None
time.sleep(1)
for _ in range(30):
    lst = c.get(f"{GW}/applications", headers=H1, params={"jobId": job_id}).json()
    if len(lst) == 2 and all(a.get("matchScore") for a in lst):
        break
    time.sleep(2)
r = c.get(f"{GW}/applications", headers=H1, params={"jobId": job_id})
scores = [a["matchScore"]["score"] for a in r.json() if a.get("matchScore")]
check("candidatures recues triees par score decroissant", r.status_code == 200 and scores == sorted(scores, reverse=True) and len(scores) == 2, scores)
check("candidatures recues par une autre entreprise (403)", c.get(f"{GW}/applications", headers=H2, params={"jobId": job_id}).status_code == 403)
check("candidatures recues par un candidat (403)", c.get(f"{GW}/applications", headers=HC1, params={"jobId": job_id}).status_code == 403)
check("changement de statut IN_REVIEW (200 + historique)", (lambda x: x.status_code == 200 and x.json()["status"] == "IN_REVIEW" and len(x.json()["statusHistory"]) == 2)(c.patch(f"{GW}/applications/{app_id}/status", headers=H1, json={"status": "IN_REVIEW"})))
check("transition interdite RECEIVED->ACCEPTED (400)", c.patch(f"{GW}/applications/{app3_id}/status", headers=H1, json={"status": "ACCEPTED"}).status_code == 400)
check("statut WITHDRAWN interdit au recruteur (400/403)", c.patch(f"{GW}/applications/{app3_id}/status", headers=H1, json={"status": "WITHDRAWN"}).status_code in (400, 403))
check("changement de statut par une autre entreprise (403)", c.patch(f"{GW}/applications/{app_id}/status", headers=H2, json={"status": "INTERVIEW"}).status_code == 403)
check("INTERVIEW puis ACCEPTED", c.patch(f"{GW}/applications/{app_id}/status", headers=H1, json={"status": "INTERVIEW"}).status_code == 200 and c.patch(f"{GW}/applications/{app_id}/status", headers=H1, json={"status": "ACCEPTED"}).status_code == 200)
check("retrait d'une candidature acceptee refuse (409/400)", c.delete(f"{GW}/applications/{app_id}", headers=HC1).status_code in (400, 409))
check("retrait par un autre candidat (403/404)", c.delete(f"{GW}/applications/{app3_id}", headers=HC1).status_code in (403, 404))
check("retrait de sa candidature (204)", c.delete(f"{GW}/applications/{app3_id}", headers=HC3).status_code == 204)
r = c.get(f"{GW}/applications", headers=H1, params={"jobId": job_id})
check("candidature retiree absente de la liste du recruteur", r.status_code == 200 and all(a["id"] != app3_id for a in r.json()), r.text[:100])
r = c.get(f"{GW}/jobs", headers=H1, params={"companyId": "me"})
check("compteur de candidatures reel (1 active)", r.status_code == 200 and any(j["id"] == job_id and j["applicationsCount"] == 1 for j in r.json()["content"]), [(j["title"], j.get("applicationsCount")) for j in r.json()["content"]])
check("recommandations du candidat (200)", c.get(f"{GW}/jobs/recommendations", headers=HC1).status_code == 200)
SOURCING = f"{GW}/jobs/{job_id}"
def recommended_candidates():
    r = c.get(f"{SOURCING}/recommended-candidates", headers=H1)
    return {x["candidate"]["id"]: x for x in r.json()} if r.status_code == 200 else r.status_code
check("candidat non visible jamais recommande", c1_id not in recommended_candidates())
c.put(f"{ME}/visibility", headers=HC1, json={"phone": True, "location": True, "expectedSalary": True, "searchable": True})
found = recommended_candidates()
check("candidat recommande pour l'offre, score et explication", c1_id in found and found[c1_id]["score"] > 0 and bool(found[c1_id]["explanation"]), str(found)[:200])
check("candidats recommandes interdits a une autre entreprise (403)", c.get(f"{SOURCING}/recommended-candidates", headers=H2).status_code == 403)
check("invitation a postuler (204) puis doublon (409)", [c.put(f"{SOURCING}/invitations/{c1_id}", headers=H1).status_code for _ in range(2)] == [204, 409])
check("invitation notifiee au candidat", any(n["type"] == "JOB_INVITATION" for n in c.get(f"{GW}/notifications", headers=HC1).json()["content"]))
c.put(f"{ME}/visibility", headers=HC1, json={"phone": True, "location": True, "expectedSalary": True, "searchable": False})

# ---------------------------------------------------------------- copilote des recruteurs
section("Copilote des recruteurs (AI-COPILOT-01)")
COPILOT = f"{GW}/ai/copilot"
r = c.get(f"{COPILOT}/status", headers=H1)
check("copilote : moteur et reglage manquant annonces", r.status_code == 200 and r.json()["engine"] in ("llm", "rules"), r.text[:150])
def ask_copilot(headers, message, **more):
    return c.post(f"{COPILOT}/chat", headers=headers, json={"message": message, **more}, timeout=70)
r = ask_copilot(H1, "Quels sont les trois meilleurs candidats de cette offre, et pourquoi ?", jobId=job_id)
sources = r.json().get("sources", []) if r.status_code == 200 else []
check("copilote : reponse avec l'offre en source", any(s["jobId"] == job_id for s in sources), r.text[:300])
r = ask_copilot(H2, "Quels sont les trois meilleurs candidats de cette offre ?", jobId=job_id)
check("copilote : rien sur l'offre d'une autre entreprise", r.status_code in (200, 403) and job_id not in r.text, r.text[:300])
check("copilote interdit aux candidats (403)", ask_copilot(HC1, "Bonjour").status_code == 403)
check("copilote interdit sans token (401)", ask_copilot({}, "Bonjour").status_code == 401)

# ---------------------------------------------------------------- candidatures faites sur d'autres sites
section("Suivi des candidatures externes (BE-TRACK-01..09, AI-TRACK-01..08)")
TRACKED = f"{GW}/applications/tracked"
r = c.post(f"{GW}/ai/external-jobs/read", headers=HC1, json={"url": "http://application-service:8084/actuator/health"})
check("suivi : l'IA ne lit pas une adresse interne (422)", r.status_code == 422, r.text[:200])
r = c.post(f"{GW}/ai/external-jobs/read", headers=HC1, json={
    "text": "Développeur Java\nEntreprise : Atlas Santé\nLieu : Sousse\nContrat : CDI\nCompétences : Java, Spring Boot et Docker."})
found = r.json() if r.status_code == 200 else {}
check("suivi : l'IA lit une offre collee", found.get("company") == "Atlas Santé" and "Java" in found.get("skills", []), r.text[:300])
r = c.post(TRACKED, headers=HC1, json={**{k: v for k, v in found.items() if k != "engine"}, "title": "Développeur Java", "status": "APPLIED"})
tracked_id = r.json().get("id") if r.status_code == 201 else None
check("suivi : offre enregistree, candidature datee", bool(tracked_id) and bool(r.json().get("appliedOn")), r.text[:300])
r = c.patch(f"{TRACKED}/{tracked_id}/status", headers=HC1, json={"status": "INTERVIEW"})
check("suivi : statut change a la main, avec l'historique", r.status_code == 200 and len(r.json()["statusHistory"]) == 2, r.text[:300])
c.post(f"{TRACKED}/{tracked_id}/notes", headers=HC1, json={"text": "Rappeler lundi"})
r = c.post(f"{TRACKED}/{tracked_id}/events", headers=HC1,
           json={"type": "INTERVIEW", "title": "Entretien RH", "startsAt": "2030-01-07T09:00:00Z", "durationMinutes": 45, "remindBefore": 1440})
check("suivi : note et date gardees", r.status_code < 300 and len(r.json()["notes"]) == 1 and len(r.json()["events"]) == 1, r.text[:300])
r = c.post(f"{GW}/ai/interview/practice", headers=HC1, json={"jobId": tracked_id, "external": True})
check("suivi : simulation d'entretien sur cette offre", r.status_code == 200 and len(r.json()["questions"]) == 5, r.text[:300])
r = c.post(f"{GW}/ai/external-jobs/{tracked_id}/match", headers=HC1)
check("suivi : score du CV face a cette offre", r.status_code == 200 and 0 <= r.json()["match"]["score"] <= 100, r.text[:300])
r = c.post(f"{GW}/ai/external-jobs/{tracked_id}/cover-letter", headers=HC1)
check("suivi : lettre redigee pour cette offre", r.status_code == 200 and "Développeur Java" in r.json()["letter"], r.text[:300])
r = c.put(f"{TRACKED}/{tracked_id}/cover-letter", headers=HC1, json={"text": "Madame, Monsieur,"})
check("suivi : lettre gardee", r.status_code == 200 and r.json()["coverLetter"] == "Madame, Monsieur,", r.text[:300])
r = c.post(f"{GW}/ai/external-jobs/{tracked_id}/cv", headers=HC1)
check("suivi : CV adapte a cette offre", r.status_code == 200 and "skills" in r.json(), r.text[:300])
r = c.post(f"{GW}/users/candidates/me/resume.pdf", headers=HC1,
           json={"template": "moderne", "headline": "Profil Java", "about": None, "skills": r.json().get("skills", []) if r.status_code == 200 else []})
check("suivi : PDF du CV adapte", r.status_code == 200 and r.content[:5] == b"%PDF-", r.text[:200] if r.status_code != 200 else "")
r = c.post(f"{TRACKED}/{tracked_id}/documents", headers=HC1, data={"type": "CV"}, files={"file": ("cv.pdf", r.content, "application/pdf")})
documents = r.json().get("documents", []) if r.status_code == 201 else []
check("suivi : CV envoye garde", len(documents) == 1, r.text[:300])
r = c.get(f"{TRACKED}/{tracked_id}/documents/{documents[0]['id'] if documents else tracked_id}", headers=HC1)
check("suivi : CV envoye relu", r.status_code == 200 and r.content[:5] == b"%PDF-")
r = c.post(f"{TRACKED}/{tracked_id}/contacts", headers=HC1, json={"name": "Sonia", "email": "sonia@example.com"})
contact = r.json()["contacts"][0]["id"] if r.status_code == 201 else None
r = c.post(f"{GW}/ai/external-jobs/{tracked_id}/message", headers=HC1, json={"kind": "FOLLOW_UP", "contactId": contact})
check("suivi : message au contact", r.status_code == 200 and r.json()["body"].startswith("Bonjour Sonia,"), r.text[:300])
r = c.post(f"{GW}/ai/external-jobs/{tracked_id}/warnings", headers=HC1)
check("suivi : offre ordinaire sans alerte", r.status_code == 200 and r.json() == [], r.text[:300])
c.put(f"{TRACKED}/{tracked_id}/offer", headers=HC1, json={"monthlySalary": 3000, "commuteMinutes": 60})
r = c.post(f"{GW}/ai/external-jobs/{tracked_id}/negotiation", headers=HC1)
check("suivi : arguments pour negocier", r.status_code == 200 and len(r.json()["arguments"]) >= 2, r.text[:300])
check("suivi : lettre d'un autre candidat refusee (404)", c.post(f"{GW}/ai/external-jobs/{tracked_id}/cover-letter", headers=HC2).status_code == 404)
check("suivi : invisible pour un autre candidat (404)", c.get(f"{TRACKED}/{tracked_id}", headers=HC2).status_code == 404)
check("suivi : interdit aux recruteurs (403)", c.get(TRACKED, headers=H1).status_code == 403)

# ---------------------------------------------------------------- niveaux, score pondere, preferences
section("Niveaux, score pondere et preferences (BE-USER-10/11, AI-MATCH-05, AI-REC-05)")
lvl_email, lvl_id, HL, _ = candidate_with_cv("levels")
LVL = {"firstName": "Sami", "lastName": "Niveaux", "email": lvl_email, "phone": "+216 20 000 000", "location": "Tunis",
       "experiences": [], "education": [], "skills": [{"name": "Java", "level": "EXPERT", "years": 5}, "Docker"],
       "languages": [{"language": "Anglais", "level": "B2"}, "Arabe"]}
r = c.put(f"{GW}/users/candidates/me", headers=HL, json=LVL)
skills = r.json().get("skills", []) if r.status_code == 200 else []
check("niveau et annees d'une competence enregistres, chaine simple acceptee (BE-USER-10)",
      r.status_code == 200 and skills[:2] == [{"name": "Java", "level": "EXPERT", "years": 5}, {"name": "Docker", "level": None, "years": None}], r.text[:200])
check("niveau CECRL enregistre (BE-USER-11)", r.status_code == 200 and r.json()["languages"][0] == {"language": "Anglais", "level": "B2"}, r.text[:200])
r = c.put(f"{GW}/users/candidates/me", headers=HL, json={**LVL, "languages": [{"language": "Anglais", "level": "B3"}]})
check("niveau CECRL inconnu refuse (400)", r.status_code == 400 and "languages[0].level" in r.json().get("fieldErrors", {}), r.text[:200])
CV_SKILLS = ["Java", "Spring Boot", "PostgreSQL", "Docker", "React", "Git"]
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB, "title": f"Backend avec competence obligatoire {RUN}", "experienceLevel": "JUNIOR",
           "requiredSkills": [{"name": "Java", "weight": 5}, {"name": "Spring Boot", "weight": 5}, {"name": f"Obligatoire{RUN}", "weight": 1}]})
capped_job = r.json().get("id") if r.status_code == 201 else None
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB, "title": f"Stage Java {RUN}", "contractType": "STAGE", "experienceLevel": "JUNIOR",
           "requiredSkills": CV_SKILLS})
stage_job = r.json().get("id") if r.status_code == 201 else None
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB, "title": f"CDI Java {RUN}", "contractType": "CDI", "experienceLevel": "JUNIOR",
           "requiredSkills": CV_SKILLS})
cdi_job = r.json().get("id") if r.status_code == 201 else None
check("offres de test publiees (201)", all((capped_job, stage_job, cdi_job)))
time.sleep(4)  # analyse IA asynchrone apres publication
score = {}
for _ in range(10):
    r = c.get(f"{GW}/applications/match-preview", headers=HL, params={"jobId": capped_job})
    score = r.json() if r.status_code == 200 else {}
    if score.get("cappedAt"):
        break
    time.sleep(2)
check("competence obligatoire manquante : score plafonne a 49 et competence nommee (AI-MATCH-05)",
      score.get("score", 100) <= 49 and score.get("cappedAt") == 49 and f"Obligatoire{RUN}" in score.get("missingMandatorySkills", [])
      and f"Obligatoire{RUN}" in score.get("criteria", [{}])[0].get("explanation", ""), score)
recommended = [x["jobId"] for x in c.get(f"{GW}/jobs/recommendations", headers=HL, params={"limit": 50}).json()]
check("sans preference, l'offre de stage est recommandee", stage_job in recommended, recommended[:10])
c.put(f"{GW}/users/candidates/me/preferences", headers=HL, json={**PREFS, "contractTypes": ["CDI"], "remote": [], "locations": [],
      "expectedSalary": None})
r = c.get(f"{GW}/jobs/recommendations", headers=HL, params={"limit": 50})
by_id = {x["jobId"]: x for x in r.json()} if r.status_code == 200 else {}
check("contrat non souhaite exclu des recommandations (AI-REC-05)", r.status_code == 200 and stage_job not in by_id and cdi_job in by_id, list(by_id)[:10])
check("raison de preference affichee", "Correspond à vos critères : CDI" in by_id.get(cdi_job, {}).get("preferenceNotes", []), by_id.get(cdi_job))

# ---------------------------------------------------------------- langues requises et diplome minimum
section("Langues requises et diplome minimum dans le score (AI-MATCH-06)")
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB, "title": f"Backend avec langues {RUN}", "requiredSkills": CV_SKILLS,
           "requiredLanguages": [{"language": "English", "minLevel": "C1"}], "minEducation": "BAC_5"})
lang_job = r.json().get("id") if r.status_code == 201 else None
check("offre avec langue requise et diplome minimum publiee (201)", lang_job is not None, r.text[:200])
criteria = []
for _ in range(10):  # l'analyse IA est asynchrone ; un score calcule avant elle repond 404/503 et n'est pas garde
    time.sleep(2)
    r = c.get(f"{GW}/applications/match-preview", headers=HL, params={"jobId": lang_job})
    if r.status_code == 200:
        criteria = r.json()["criteria"]
        break
check("4 criteres, poids 45/25/15/15, langues en dernier", [x["weight"] for x in criteria] == [0.45, 0.25, 0.15, 0.15]
      and criteria[-1]["label"] == "Langues", criteria)
check("niveau du profil compare au minimum (Anglais B2 = English, attendu C1)",
      len(criteria) == 4 and "B2, attendu C1" in criteria[3]["explanation"], criteria[-1:])
check("diplome minimum explique", len(criteria) == 4 and "conforme au minimum" in criteria[2]["explanation"], criteria[2:3])
r = c.get(f"{GW}/applications/match-preview", headers=HL, params={"jobId": cdi_job})
check("offre sans langue requise : 3 criteres, poids 50/30/20",
      r.status_code == 200 and [x["weight"] for x in r.json()["criteria"]] == [0.5, 0.3, 0.2], r.text[:200])

# ---------------------------------------------------------------- e-mails transactionnels et verification
section("E-mails et verification de l'adresse (BE-NOTIF-02, BE-AUTH-08)")
if MAIL:
    u_email, u_id, HU = register("CANDIDATE", "unverified", verified=False)
    ur_email, ur_id, HUR = register("RECRUITER", "unverified-rec", verified=False)
    me = c.get(f"{GW}/auth/me", headers=HU).json()
    check("compte cree non verifie (emailVerified=false)", me.get("emailVerified") is False, me)
    r = c.post(f"{GW}/applications", headers=HU, json={"jobId": job_id})
    check("candidature refusee tant que l'e-mail n'est pas verifie (403)",
          r.status_code == 403 and "adresse e-mail" in r.json().get("message", ""), r.text[:150])
    r = c.post(f"{GW}/jobs", headers=HUR, json=JOB)
    check("publication refusee tant que l'e-mail n'est pas verifie (403)",
          r.status_code == 403 and "adresse e-mail" in r.json().get("message", ""), r.text[:150])
    first = mailhog.wait_for(u_email, mailhog.VERIFY_SUBJECT)
    check("e-mail de verification recu a l'inscription (lien /verify-email)", mailhog.token_in(first, "verify-email") is not None,
          first and first["subject"])
    r = c.post(f"{GW}/auth/verify-email/resend", json={"email": u_email})
    check("renvoi du lien (202)", r.status_code == 202, r.text[:150])
    second = mailhog.wait_for(u_email, mailhog.VERIFY_SUBJECT, newer_than=1)
    check("second e-mail de verification recu", second is not None)
    check("le premier lien est remplace (410)",
          c.post(f"{GW}/auth/verify-email", json={"token": mailhog.token_in(first, "verify-email")}).status_code == 410)
    check("lien inconnu (400)", c.post(f"{GW}/auth/verify-email", json={"token": "x" * 43}).status_code == 400)
    fresh = mailhog.token_in(second, "verify-email")
    check("verification par le lien recu (204)", c.post(f"{GW}/auth/verify-email", json={"token": fresh}).status_code == 204)
    check("lien deja utilise (410)", c.post(f"{GW}/auth/verify-email", json={"token": fresh}).status_code == 410)
    HU = login(u_email)
    check("le nouveau jeton porte emailVerified=true", c.get(f"{GW}/auth/me", headers=HU).json().get("emailVerified") is True)
    r = c.post(f"{GW}/applications", headers=HU, json={"jobId": job_id})
    check("apres verification, la candidature passe le controle d'e-mail (422 sans CV)", r.status_code == 422, r.text[:150])
    check("renvoi pour un compte deja verifie (409)", c.post(f"{GW}/auth/verify-email/resend", headers=HU, json={}).status_code == 409)
    status_mail = mailhog.wait_for(c1_email, mailhog.STATUS_SUBJECT)
    check("e-mail de changement de statut recu par le candidat", status_mail is not None and "/candidate/applications" in status_mail["body"],
          status_mail and status_mail["subject"])
    r = c.post(f"{GW}/auth/forgot-password", json={"email": u_email})
    reset_mail = mailhog.wait_for(u_email, mailhog.RESET_SUBJECT)
    reset_token = mailhog.token_in(reset_mail, "reset-password")
    check("mot de passe oublie : e-mail de reinitialisation recu", r.status_code == 202 and reset_token is not None,
          reset_mail and reset_mail["subject"])
    if reset_token:
        check("reinitialisation par le lien recu (204)",
              c.post(f"{GW}/auth/reset-password", json={"token": reset_token, "newPassword": "Nouveau-Motdepasse1"}).status_code == 204)
        check("connexion avec le nouveau mot de passe", login(u_email, "Nouveau-Motdepasse1") is not None)
else:
    print("  (MailHog indisponible : verification d'adresse desactivee sur cette cible, controles e-mail ignores)")

# ---------------------------------------------------------------- cloture d'offre
section("Cloture d'une offre")
check("cloture (200)", c.patch(f"{GW}/jobs/{job2_id}/status", headers=H3, json={"status": "CLOSED"}).status_code == 200)
r = c.get(f"{GW}/jobs", headers=HC1)
check("offre cloturee absente de la recherche candidat", all(j["id"] != job2_id for j in r.json()["content"]))
check("offre cloturee introuvable pour un candidat (404)", c.get(f"{GW}/jobs/{job2_id}", headers=HC1).status_code == 404)
check("offre cloturee visible cote recruteur", any(j["id"] == job2_id for j in c.get(f"{GW}/jobs", headers=H1, params={"companyId": "me"}).json()["content"]))
check("candidature sur une offre cloturee (404/409)", c.post(f"{GW}/applications", headers=HC1, json={"jobId": job2_id}).status_code in (404, 409))
check("reouverture (200)", c.patch(f"{GW}/jobs/{job2_id}/status", headers=H3, json={"status": "PUBLISHED"}).status_code == 200)

# ---------------------------------------------------------------- dashboard et administration
section("Tableau de bord et administration (BE-DASH, BE-ADMIN)")
check("stats globales refusees aux non-admins (403)", c.get(f"{GW}/dashboard/stats/global", headers=H1).status_code == 403 and c.get(f"{GW}/dashboard/stats/global", headers=HC1).status_code == 403)
r = c.get(f"{GW}/dashboard/stats/global", headers=HA)
check("stats globales (admin, candidatures retirees exclues)", r.status_code == 200 and r.json().get("totalApplications", 0) >= 1 and r.json().get("activeJobs", 0) >= 2 and r.json().get("totalUsers", 0) >= 8, r.text[:250])
r = c.get(f"{GW}/dashboard/stats/company/{co1.get('id')}", headers=H1)
check("stats de mon entreprise", r.status_code == 200 and r.json().get("publishedJobs", 0) >= 2 and r.json().get("applicationsReceived", 0) >= 1, r.text[:250])
check("taux d'acceptation calcule", r.status_code == 200 and r.json().get("acceptanceRate") is not None, r.text[:200])
check("stats d'une autre entreprise refusees (403)", c.get(f"{GW}/dashboard/stats/company/{co1.get('id')}", headers=H2).status_code == 403)
check("stats entreprise par un admin (200)", c.get(f"{GW}/dashboard/stats/company/{co1.get('id')}", headers=HA).status_code == 200)
r = c.get(f"{GW}/dashboard/stats/company/{co1.get('id')}", headers=H1, params={"from": "2000-01-01", "to": "2000-12-31"})
check("filtre par periode : aucune candidature en 2000", r.status_code == 200 and r.json().get("applicationsReceived") == 0 and r.json().get("publishedJobs", 0) >= 2, r.text[:200])
check("filtre par periode incoherent (400)", c.get(f"{GW}/dashboard/stats/company/{co1.get('id')}", headers=H1, params={"from": "2026-12-01", "to": "2026-01-01"}).status_code == 400)
r = c.get(f"{GW}/dashboard/stats/global", headers=HA, params={"from": "2000-01-01", "to": "2000-12-31"})
check("stats globales filtrees par periode", r.status_code == 200 and r.json().get("totalApplications") == 0 and r.json().get("totalUsers", 0) >= 8, r.text[:200])
r = c.get(f"{GW}/dashboard/admin/users", headers=HA, params={"role": "CANDIDATE", "size": 5})
check("liste des utilisateurs filtree par role", r.status_code == 200 and all(u["role"] == "CANDIDATE" for u in r.json()["content"]) and len(r.json()["content"]) > 0, r.text[:150])
check("liste des utilisateurs refusee aux non-admins (403)", c.get(f"{GW}/dashboard/admin/users", headers=H1).status_code == 403)
check("desactivation d'un utilisateur (200)", c.patch(f"{GW}/dashboard/admin/users/{c2_id}/status", headers=HA, json={"status": "DISABLED"}).status_code == 200)
check("un utilisateur desactive ne peut plus se connecter", login(c2_email) is None)
check("reactivation puis connexion", c.patch(f"{GW}/dashboard/admin/users/{c2_id}/status", headers=HA, json={"status": "ACTIVE"}).status_code == 200 and login(c2_email) is not None)
admin_id = c.get(f"{GW}/auth/me", headers=HA).json()["id"]
check("un admin ne peut pas se desactiver (400)", c.patch(f"{GW}/dashboard/admin/users/{admin_id}/status", headers=HA, json={"status": "DISABLED"}).status_code == 400)
check("moderation d'offre (200)", c.patch(f"{GW}/dashboard/admin/jobs/{job2_id}/moderation", headers=HA, json={"reason": "Contenu non conforme"}).status_code == 200)
check("moderation sans raison (400)", c.patch(f"{GW}/dashboard/admin/jobs/{job_id}/moderation", headers=HA, json={"reason": ""}).status_code == 400)
check("moderation par un recruteur (403)", c.patch(f"{GW}/dashboard/admin/jobs/{job_id}/moderation", headers=H1, json={"reason": "x"}).status_code == 403)
check("offre moderee absente de la recherche candidat", all(j["id"] != job2_id for j in c.get(f"{GW}/jobs", headers=HC1).json()["content"]))
r = c.get(f"{GW}/jobs/{job2_id}", headers=H3)
check("le proprietaire voit la raison de moderation", r.status_code == 200 and r.json().get("status") == "MODERATED" and r.json().get("moderationReason") == "Contenu non conforme", r.text[:200])
check("offre moderee non modifiable par le recruteur (403/409)", c.patch(f"{GW}/jobs/{job2_id}/status", headers=H3, json={"status": "PUBLISHED"}).status_code in (403, 409))
c.get(f"{GW}/users/candidates/{c1_id}/cv", headers=H1)  # consultation d'un CV par un recruteur -> audit
time.sleep(3)
r = c.get(f"{GW}/dashboard/admin/audit-log", headers=HA, params={"size": 100})
actions = {e["action"] for e in r.json().get("content", [])} if r.status_code == 200 else set()
check("journal d'audit (admin)", r.status_code == 200, r.text[:150])
for a in ("CV_VIEWED", "APPLICATION_STATUS_CHANGED", "USER_STATUS_CHANGED", "JOB_MODERATED"):
    check(f"evenement d'audit {a} journalise", a in actions, sorted(actions))
r = c.get(f"{GW}/dashboard/admin/audit-log", headers=HA, params={"action": "JOB_MODERATED"})
check("filtre du journal par action", r.status_code == 200 and r.json()["content"] and all(e["action"] == "JOB_MODERATED" for e in r.json()["content"]), r.text[:150])
r = c.get(f"{GW}/dashboard/admin/audit-log", headers=HA, params={"actorId": admin_id})
check("filtre du journal par acteur", r.status_code == 200 and all(e["actorId"] == admin_id for e in r.json()["content"]))
check("journal d'audit refuse aux non-admins (403)", c.get(f"{GW}/dashboard/admin/audit-log", headers=H1).status_code == 403)

# ---------------------------------------------------------------- enrichissements metier (hors backlog)
section("Offres enrichies et favoris (EXT-JOB-01, EXT-SAVED-01)")
in_3_days = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 3 * 86400))
yesterday = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 86400))
JOB3 = {**JOB, "title": f"Ingenieur Data {RUN}", "requiredSkills": ["Python", "SQL", f"Data{RUN}"], "workMode": "HYBRID",
        "salaryMin": 2500, "salaryMax": 3500, "applicationDeadline": in_3_days, "positions": 2}
r = c.post(f"{GW}/jobs", headers=H1, json=JOB3)
job3 = r.json() if r.status_code == 201 else {}
job3_id = job3.get("id")
check("publication avec mode, salaire, date limite et postes (201)",
      r.status_code == 201 and job3.get("workMode") == "HYBRID" and job3.get("salaryMax") == 3500
      and job3.get("applicationDeadline") == in_3_days and job3.get("positions") == 2, r.text[:200])
check("offre sans nouveaux champs : valeurs par defaut (ON_SITE, 1 poste)", job.get("workMode") == "ON_SITE" and job.get("positions") == 1, job)
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB3, "salaryMin": 4000, "salaryMax": 3000})
check("salaire minimum superieur au maximum (400 salaryMax)", r.status_code == 400 and "salaryMax" in r.json().get("fieldErrors", {}), r.text[:200])
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB3, "applicationDeadline": yesterday})
check("date limite passee refusee (400 applicationDeadline)", r.status_code == 400 and "applicationDeadline" in r.json().get("fieldErrors", {}), r.text[:200])
r = c.get(f"{GW}/jobs", headers=HC1, params={"keyword": RUN, "workMode": "HYBRID"})
check("filtre workMode", r.status_code == 200 and [j["id"] for j in r.json()["content"]] == [job3_id], r.text[:200])
r = c.get(f"{GW}/jobs", headers=HC1, params={"keyword": RUN, "minSalary": 3000})
check("filtre minSalary (offres sans salaire exclues)", r.status_code == 200 and [j["id"] for j in r.json()["content"]] == [job3_id], r.text[:200])
r = c.patch(f"{GW}/jobs/{job3_id}", headers=H1, json={"salaryMin": None, "salaryMax": None})
check("suppression du salaire en PATCH (200)", r.status_code == 200 and r.json().get("salaryMin") is None, r.text[:200])
r = c.post(f"{GW}/jobs/{job_id}/duplicate", headers=H1)
dup = r.json() if r.status_code == 201 else {}
check("duplication d'une offre (201, DRAFT, titre (copie))", r.status_code == 201 and dup.get("status") == "DRAFT" and dup.get("title", "").endswith("(copie)"), r.text[:200])
check("duplication par une autre entreprise (403)", c.post(f"{GW}/jobs/{job_id}/duplicate", headers=H2).status_code == 403)
check("duplication d'une offre moderee (409)", c.post(f"{GW}/jobs/{job2_id}/duplicate", headers=H3).status_code == 409)
check("mise en favori (204)", c.put(f"{GW}/jobs/{job3_id}/saved", headers=HC1).status_code == 204)
check("mise en favori idempotente (204)", c.put(f"{GW}/jobs/{job3_id}/saved", headers=HC1).status_code == 204)
check("favori sur un brouillon (404)", c.put(f"{GW}/jobs/{dup.get('id')}/saved", headers=HC1).status_code == 404)
check("suppression d'une offre publiee refusee (409)", c.delete(f"{GW}/jobs/{job3_id}", headers=H1).status_code == 409)
draft = c.post(f"{GW}/jobs/{job_id}/duplicate", headers=H1).json()
check("suppression du brouillon par une autre entreprise (403)", c.delete(f"{GW}/jobs/{draft.get('id')}", headers=H2).status_code == 403)
check("suppression d'un brouillon (204)", c.delete(f"{GW}/jobs/{draft.get('id')}", headers=H1).status_code == 204)
check("brouillon supprime introuvable (404)", c.get(f"{GW}/jobs/{draft.get('id')}", headers=H1).status_code == 404)
check("favori par un recruteur (403)", c.put(f"{GW}/jobs/{job3_id}/saved", headers=H1).status_code == 403)
r = c.get(f"{GW}/jobs/saved", headers=HC1)
check("liste des favoris", r.status_code == 200 and [j["id"] for j in r.json()] == [job3_id] and r.json()[0].get("saved") is True, r.text[:200])
r = c.get(f"{GW}/jobs/{job3_id}", headers=HC1)
check("indicateur saved sur le detail (candidat)", r.status_code == 200 and r.json().get("saved") is True, r.text[:150])
check("indicateur saved absent pour un recruteur", c.get(f"{GW}/jobs/{job3_id}", headers=H1).json().get("saved") is None)
check("retrait du favori (204)", c.delete(f"{GW}/jobs/{job3_id}/saved", headers=HC1).status_code == 204)
check("favoris vides apres retrait", c.get(f"{GW}/jobs/saved", headers=HC1).json() == [])
check("publication du brouillon duplique (200)",
      c.patch(f"{GW}/jobs/{dup.get('id')}/status", headers=H1, json={"status": "PUBLISHED"}).status_code == 200)

section("Offre complete : langues, etapes, categorie, couverture, avantages (BE-JOB-19..23, BE-COMP-14)")
r = c.patch(f"{GW}/users/companies/{co1.get('id')}", headers=H1,
            json={"benefits": [" Mutuelle ", "mutuelle", f"Avantage {RUN}"], "bannerUrl": "https://example.com/banniere.png"})
check("avantages (sans doublon) et banniere de l'entreprise (200)", r.status_code == 200
      and r.json().get("benefits") == ["Mutuelle", f"Avantage {RUN}"] and r.json().get("bannerUrl", "").endswith("banniere.png"), r.text[:200])
r = c.get(f"{GW}/users/companies/{co1.get('id')}", headers=HC1)
check("avantages visibles sur la fiche publique", r.status_code == 200 and "Mutuelle" in r.json().get("benefits", []), r.text[:200])
JOB4 = {**JOB, "title": f"Stage complet {RUN}", "contractType": "STAGE", "startDate": "2027-02-01", "durationMonths": 6,
        "requiredLanguages": [{"language": f"Langue{RUN}", "minLevel": "B2"}], "minEducation": "BAC_3", "category": "DATA",
        "tags": [f"Tag{RUN}", f"tag{RUN}", "Stage"], "recruitmentSteps": [{"name": "Tri"}, {"name": "Entretien", "duration": "1 h"}, {"name": "Decision"}]}
r = c.post(f"{GW}/jobs", headers=H1, json=JOB4)
job4 = r.json() if r.status_code == 201 else {}
job4_id = job4.get("id")
check("publication d'une offre complete (201)", r.status_code == 201 and job4.get("durationMonths") == 6 and job4.get("startDate") == "2027-02-01"
      and job4.get("minEducation") == "BAC_3" and job4.get("requiredLanguages") == JOB4["requiredLanguages"], r.text[:200])
check("phases des etapes completees", [s.get("stage") for s in job4.get("recruitmentSteps", [])] == ["IN_REVIEW", "INTERVIEW", "ACCEPTED"], job4.get("recruitmentSteps"))
check("mots-cles sans doublon", job4.get("tags") == [f"Tag{RUN}", "Stage"], job4.get("tags"))
check("offre anterieure : nouveaux champs vides", job.get("requiredLanguages") == [] and job.get("tags") == [] and job.get("category") is None
      and job.get("coverUrl") is None, job)
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB4, "contractType": "CDI"})
check("duree refusee sur un CDI (400 durationMonths)", r.status_code == 400 and "durationMonths" in r.json().get("fieldErrors", {}), r.text[:200])
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB4, "requiredLanguages": [{"language": "Anglais", "minLevel": "Z1"}]})
check("niveau de langue inconnu refuse (400)", r.status_code == 400 and "requiredLanguages[0].minLevel" in r.json().get("fieldErrors", {}), r.text[:200])


def found(**params):
    r = c.get(f"{GW}/jobs", headers=HC1, params={"keyword": RUN, "size": 50, **params})
    return [j["id"] for j in r.json()["content"]] if r.status_code == 200 else r.text[:200]


for name, value in (("language", f"LANGUE{RUN}"), ("category", "data"), ("tag", f"TAG{RUN}")):
    check(f"filtre {name}", found(**{name: value}) == [job4_id], found(**{name: value}))
check("filtre benefit : avantages de l'entreprise", job4_id in found(benefit=f"avantage {RUN}"), found(benefit=f"avantage {RUN}"))
check("avantages propres a l'offre (200)", c.patch(f"{GW}/jobs/{job4_id}", headers=H1, json={"benefits": [f"Propre {RUN}"]}).status_code == 200)
check("filtre benefit : avantage propre", found(benefit=f"propre {RUN}") == [job4_id], found(benefit=f"propre {RUN}"))
check("filtre benefit : les avantages propres remplacent ceux de l'entreprise", job4_id not in found(benefit=f"avantage {RUN}"))
png = b"\x89PNG\r\n\x1a\n" + os.urandom(1_500_000)  # plus de 1 Mo : au-dela de la limite par defaut de Spring Boot
cover = f"{GW}/jobs/{job4_id}/cover"
r = c.put(cover, headers=H1, files={"file": ("c.png", png, "image/png")})
check("couverture envoyee (200, coverUrl)", r.status_code == 200 and (r.json().get("coverUrl") or "").startswith(f"/api/v1/jobs/{job4_id}/cover?v="), r.text[:200])
r = c.get(cover, headers=HC1)
check("couverture lue par un candidat (image/png, nosniff)", r.status_code == 200 and r.content == png and r.headers.get("content-type") == "image/png"
      and r.headers.get("x-content-type-options") == "nosniff", r.headers)
check("couverture via nginx du frontend (200)", c.get(f"{WEB}/jobs/{job4_id}/cover", headers=HC1).content == png)
check("couverture d'une offre publiee sans jeton (200, BE-JOB-08)", c.get(cover).status_code == 200)
check("couverture SVG refusee (400)", c.put(cover, headers=H1, files={"file": ("c.png", b"<svg xmlns='http://www.w3.org/2000/svg'/>", "image/png")}).status_code == 400)
check("couverture de plus de 2 Mo refusee (413)", c.put(cover, headers=H1, files={"file": ("c.png", png + os.urandom(1_000_000), "image/png")}).status_code == 413)
check("couverture par une autre entreprise (403)", c.put(cover, headers=H2, files={"file": ("c.png", png, "image/png")}).status_code == 403)
copy4 = c.post(f"{GW}/jobs/{job4_id}/duplicate", headers=H1).json()
check("duplication : nouveaux champs et couverture copies", copy4.get("tags") == job4.get("tags") and copy4.get("durationMonths") == 6
      and copy4.get("recruitmentSteps") == job4.get("recruitmentSteps") and c.get(f"{GW}/jobs/{copy4.get('id')}/cover", headers=H1).content == png, copy4)
check("couverture d'un brouillon invisible d'un candidat (404)", c.get(f"{GW}/jobs/{copy4.get('id')}/cover", headers=HC1).status_code == 404)
check("couverture d'un brouillon sans jeton (404)", c.get(f"{GW}/jobs/{copy4.get('id')}/cover").status_code == 404)
check("suppression de la copie (204)", c.delete(f"{GW}/jobs/{copy4.get('id')}", headers=H1).status_code == 204)
check("suppression de la couverture (204 puis 404)", c.delete(cover, headers=H1).status_code == 204 and c.get(cover, headers=HC1).status_code == 404)

section("Candidature motivee, entretiens et notes (EXT-APP-01..03)")
letter = "Bonjour,\nVotre offre correspond a mon parcours data. Disponible rapidement."
r = c.post(f"{GW}/applications", headers=HC1, json={"jobId": job3_id, "coverLetter": letter})
app_x = r.json() if r.status_code == 201 else {}
check("candidature avec lettre de motivation (201)", r.status_code == 201 and app_x.get("coverLetter") == letter, r.text[:200])
check("le candidat ne voit pas les notes (notesCount null)", app_x.get("notesCount") is None and app_x.get("averageRating") is None, app_x)
check("lettre trop longue (400)", c.post(f"{GW}/applications", headers=HC3, json={"jobId": job3_id, "coverLetter": "x" * 5001}).status_code == 400)
r = c.patch(f"{GW}/applications/{app_x.get('id')}/status", headers=H1, json={"status": "IN_REVIEW", "message": "Profil retenu pour etude"})
check("decision avec message au candidat (200)", r.status_code == 200 and r.json()["statusHistory"][-1].get("message") == "Profil retenu pour etude", r.text[:200])
slot = time.strftime("%Y-%m-%dT10:00:00Z", time.gmtime(time.time() + 5 * 86400))
interview = {"scheduledAt": slot, "durationMinutes": 45, "mode": "VIDEO", "location": "https://meet.e2e.test/abc"}
check("entretien avec un autre statut refuse (400)",
      c.patch(f"{GW}/applications/{app_x.get('id')}/status", headers=H1, json={"status": "IN_REVIEW", "interview": interview}).status_code == 400)
r = c.patch(f"{GW}/applications/{app_x.get('id')}/status", headers=H1, json={"status": "INTERVIEW", "interview": interview})
check("passage en entretien avec planification (200)", r.status_code == 200 and (r.json().get("interview") or {}).get("mode") == "VIDEO", r.text[:200])
past = {**interview, "scheduledAt": "2020-01-01T10:00:00Z"}
check("entretien dans le passe refuse (400)", c.put(f"{GW}/applications/{app_x.get('id')}/interview", headers=H1, json=past).status_code == 400)
r = c.put(f"{GW}/applications/{app_x.get('id')}/interview", headers=H1, json={**interview, "mode": "ON_SITE", "location": "Siege, Tunis"})
check("replanification (200)", r.status_code == 200 and r.json()["interview"]["mode"] == "ON_SITE", r.text[:200])
check("replanification par une autre entreprise (403)", c.put(f"{GW}/applications/{app_x.get('id')}/interview", headers=H2, json=interview).status_code == 403)
r = c.get(f"{GW}/applications/interviews/upcoming", headers=H1)
check("entretiens a venir du recruteur", r.status_code == 200 and any(i["applicationId"] == app_x.get("id") for i in r.json()), r.text[:200])
check("entretiens a venir d'une autre entreprise (vide)", all(i["applicationId"] != app_x.get("id") for i in c.get(f"{GW}/applications/interviews/upcoming", headers=H2).json()))
mine = c.get(f"{GW}/applications/me", headers=HC1).json()
mine_x = next((a for a in mine if a["id"] == app_x.get("id")), {})
# BE-INT-05 : salle de visio
soon = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 300))
room = f"{GW}/applications/{app_x.get('id')}/interview/room"
check("pas de salle pour un entretien sur place (409)", c.get(room, headers=H1).status_code == 409)
c.put(f"{GW}/applications/{app_x.get('id')}/interview", headers=H1, json={"scheduledAt": soon, "durationMinutes": 30, "mode": "VIDEO", "type": "TECHNICAL"})
r = c.get(room, headers=HC1)
check("la salle est ouverte 5 minutes avant (200)", r.status_code == 200 and r.json()["open"] and r.json()["type"] == "TECHNICAL", r.text[:200])
check("salle refusee a une autre entreprise (403)", c.get(room, headers=H2).status_code == 403)
media = {"micOn": True, "camOn": True, "sharing": False}
peer_c = c.post(f"{room}/peers", headers=HC1, json=media).json().get("peerId")
peer_r = c.post(f"{room}/peers", headers=H1, json=media).json().get("peerId")
check("mise en relation (204)", c.post(f"{room}/peers/{peer_c}/signals", headers=HC1, json={"to": peer_r, "data": "{}"}).status_code == 204)
r = c.post(f"{room}/peers/{peer_r}/sync", headers=H1, json={"media": media, "received": [], "chatCount": 0})
check("le recruteur recoit le signal et voit deux participants", r.status_code == 200 and len(r.json()["signals"]) == 1
      and len(r.json()["participants"]) == 2, r.text[:300])
r = c.post(f"{room}/peers/{peer_c}/run", headers=HC1, json={"language": "PYTHON", "code": "print(int(input()) * 2)", "input": "21"})
check("BE-CODE-04 : code de l'editeur partage lance pendant l'entretien", r.status_code == 200 and r.json()["stdout"] == "42\n", r.text[:200])
for peer, headers in ((peer_c, HC1), (peer_r, H1)):
    c.delete(f"{room}/peers/{peer}", headers=headers)
c.put(f"{GW}/applications/{app_x.get('id')}/interview", headers=H1, json={**interview, "mode": "ON_SITE", "location": "Siege, Tunis"})
check("le candidat voit son entretien et le message", (mine_x.get("interview") or {}).get("mode") == "ON_SITE" and any(h.get("message") for h in mine_x.get("statusHistory", [])), mine_x)

section("Premier entretien par l'IA (BE-AIINT-01..05)")
first = f"{GW}/applications/ai-interviews"
setup = {"enabled": True, "autoInvite": False, "followUps": 1, "daysToAnswer": 7, "retentionDays": 90,
         "questions": [{"criterion": "Spring Boot", "text": "Racontez un projet Spring Boot que vous avez mene."},
                       {"criterion": "Motivation", "text": "Pourquoi ce poste vous interesse-t-il ?"}]}
check("reglage refuse a une autre entreprise (403)", c.put(f"{first}/jobs/{job3_id}/setup", headers=H2, json=setup).status_code == 403)
r = c.put(f"{first}/jobs/{job3_id}/setup", headers=H1, json=setup)
check("premier entretien ajoute a l'offre (200)", r.status_code == 200 and r.json()["enabled"], r.text[:200])
r = c.get(f"{first}/jobs/{job3_id}/announcement")
check("annonce lisible sans compte (200)", r.status_code == 200 and r.json()["questions"] == 2, r.text[:200])
r = c.post(f"{first}/jobs/{job3_id}/invitations", headers=H1, json={"applicationIds": [app_x.get("id")]})
check("candidat invite (200)", r.status_code == 200 and len(r.json()["invited"]) == 1, r.text[:200])
my_first = f"{first}/me/{app_x.get('id')}"
check("pas d'entretien par l'IA sans consentement (400)",
      c.post(f"{my_first}/start", headers=HC1, json={"mode": "AI", "consent": False, "voice": False}).status_code == 400)
r = c.post(f"{my_first}/start", headers=HC1, json={"mode": "AI", "consent": True, "voice": False})
check("entretien commence avec le consentement (200)", r.status_code == 200 and r.json()["status"] == "IN_PROGRESS", r.text[:200])
exchanges = 0
while r.status_code == 200 and r.json()["status"] == "IN_PROGRESS" and exchanges < 6:
    answer = "Chez Acme, j'ai ecrit une API Spring Boot pour 200 clients et reduit le temps de reponse de 40 %."
    r = c.post(f"{my_first}/answers", headers=HC1, files={"step": (None, str(exchanges)), "answer": (None, answer)})
    exchanges += 1
check("entretien termine, une relance au plus par question", r.status_code == 200 and r.json()["status"] == "COMPLETED" and 2 <= exchanges <= 4, r.text[:200])
for _ in range(20):
    r = c.get(f"{first}/{app_x.get('id')}", headers=H1)
    if r.status_code != 200 or r.json().get("notes"):
        break
    time.sleep(1)
check("le recruteur lit les reponses et une note par critere", r.status_code == 200 and [n["criterion"] for n in (r.json().get("notes") or {}).get("criteria", [])]
      == ["Spring Boot", "Motivation"], r.text[:300])
check("reponses refusees a une autre entreprise (403)", c.get(f"{first}/{app_x.get('id')}", headers=H2).status_code == 403)
check("l'entretien ne change pas le statut de la candidature", any(a["id"] == app_x.get("id") and a["status"] == "INTERVIEW" for a in c.get(f"{GW}/applications/me", headers=HC1).json()))
r = c.delete(f"{my_first}/consent", headers=HC1)
check("consentement retire : reponses effacees, formulaire propose", r.status_code == 200 and r.json()["status"] == "INVITED", r.text[:200])
check("reponse sans IA choisie (200)",
      c.post(f"{my_first}/start", headers=HC1, json={"mode": "WITHOUT_AI", "consent": False, "voice": False}).status_code == 200)
r = c.post(f"{my_first}/form", headers=HC1, json={"answers": ["Une API de paiement.", "Le secteur me plait."]})
check("formulaire sans IA envoye (200)", r.status_code == 200 and r.json()["status"] == "COMPLETED", r.text[:200])

section("Tests de code (BE-CODE-01..03)")
quiz = f"{GW}/jobs/{job3_id}/test"
cases = [{"input": "1 2", "expected": "3", "hidden": False}, {"input": "20 22", "expected": "42", "hidden": True}, {"input": "-5 1", "expected": "-4", "hidden": True}]
r = c.post(f"{GW}/jobs/tests/try", headers=H1, json={"language": "SQL", "code": "SELECT sum(a) FROM t;", "inputs": ["CREATE TABLE t(a); INSERT INTO t VALUES (40), (2);"]})
check("la solution de l'entreprise s'execute (SQL)", r.status_code == 200 and r.json()[0]["stdout"].strip() == "42", r.text[:200])
r = c.put(quiz, headers=H1, json={"durationMinutes": 30, "passScore": 40, "questions": [], "exercises": [
    {"title": "Somme", "statement": "Affichez la somme des deux nombres.", "points": 5, "languages": ["PYTHON", "JAVASCRIPT"], "cases": cases}]})
check("test avec un exercice de code (200)", r.status_code == 200, r.text[:200])
r = c.post(f"{quiz}/start", headers=HC1)
exercise = r.json()["exercises"][0] if r.status_code == 200 else {}
check("le candidat ne recoit pas les cas caches", exercise.get("hiddenCount") == 2 and exercise.get("examples") == [{"input": "1 2", "expected": "3"}] and "20 22" not in r.text, r.text[:300])
answer = {"exerciseId": exercise.get("id"), "language": "PYTHON", "code": "a, b = map(int, input().split())\nprint(abs(a + b))"}
r = c.post(f"{quiz}/run", headers=HC1, json={"answer": answer})
check("essai sur les exemples", r.status_code == 200 and [o["passed"] for o in r.json()] == [True], r.text[:200])
r = c.post(f"{quiz}/run", headers=HC1, json={"answer": {**answer, "code": "import socket\nsocket.create_connection(('postgres', 5432))"}, "input": ""})
check("le code d'un candidat n'atteint pas le reseau", r.status_code == 200 and r.json()[0]["status"] == "ERROR", r.text[:300])
check("rendu du code (200)", c.post(f"{quiz}/submit", headers=HC1, json={"answers": {}, "code": [answer]}).status_code == 200)
for _ in range(30):
    graded = c.get(f"{GW}/jobs/tests/me", headers=HC1, params={"jobIds": job3_id}).json()[0]
    if graded["state"] != "GRADING":
        break
    time.sleep(1)
check("note sur les cas caches : 1 sur 2", graded["state"] == "SUBMITTED" and graded["score"] == 50, graded)
r = c.get(f"{quiz}/results/{c1_id}", headers=H1)
check("l'entreprise lit le code et chaque resultat", r.status_code == 200 and [x["verdict"] for x in r.json()[0]["cases"]] == ["PASSED", "WRONG"], r.text[:300])
check("code refuse a une autre entreprise (403)", c.get(f"{quiz}/results/{c1_id}", headers=H2).status_code == 403)

r = c.post(f"{GW}/applications/{app_x.get('id')}/notes", headers=H1, json={"content": "Bon niveau SQL", "rating": 4})
note = r.json() if r.status_code == 201 else {}
check("note d'equipe (201)", r.status_code == 201 and note.get("rating") == 4, r.text[:200])
if token:
    r = c.get(f"{GW}/applications/{app_x.get('id')}/notes", headers=H3)
    check("notes partagees avec un autre membre de l'entreprise", r.status_code == 200 and len(r.json()) == 1, r.text[:150])
c.post(f"{GW}/applications/{app_x.get('id')}/notes", headers=H1, json={"content": "A confirmer en entretien", "rating": 5})
check("note hors bornes (400)", c.post(f"{GW}/applications/{app_x.get('id')}/notes", headers=H1, json={"content": "x", "rating": 6}).status_code == 400)
check("notes refusees au candidat (403)", c.get(f"{GW}/applications/{app_x.get('id')}/notes", headers=HC1).status_code == 403)
check("notes refusees a une autre entreprise (403)", c.get(f"{GW}/applications/{app_x.get('id')}/notes", headers=H2).status_code == 403)
r = c.get(f"{GW}/applications", headers=H1, params={"jobId": job3_id})
row = next((a for a in r.json() if a["id"] == app_x.get("id")), {}) if r.status_code == 200 else {}
check("compteur et moyenne des notes cote recruteur", row.get("notesCount") == 2 and row.get("averageRating") == 4.5, row)
r = c.put(f"{GW}/applications/{app_x.get('id')}/notes/{note.get('id')}", headers=H1, json={"content": "Tres bon niveau SQL", "rating": 5})
check("modification d'une note par son auteur (200)", r.status_code == 200 and r.json().get("content") == "Tres bon niveau SQL" and r.json().get("rating") == 5, r.text[:200])
if token:
    check("modification de la note d'un collegue refusee (403)", c.put(f"{GW}/applications/{app_x.get('id')}/notes/{note.get('id')}", headers=H3, json={"content": "Hack"}).status_code == 403)
check("suppression d'une note par son auteur (204)", c.delete(f"{GW}/applications/{app_x.get('id')}/notes/{note.get('id')}", headers=H1).status_code == 204)
# BE-INT-01 / BE-INT-02 : creneaux proposes, confirmation par le candidat, fichier iCalendar
x_id = app_x.get("id")
slot_a = time.strftime("%Y-%m-%dT09:00:00Z", time.gmtime(time.time() + 6 * 86400))
slot_b = time.strftime("%Y-%m-%dT14:30:00Z", time.gmtime(time.time() + 7 * 86400))
proposal = {"slots": [slot_b, slot_a], "durationMinutes": 45, "mode": "VIDEO", "location": "https://meet.e2e.test/slots"}
check("proposition de creneaux par une autre entreprise (403)", c.post(f"{GW}/applications/{x_id}/interview", headers=H2, json=proposal).status_code == 403)
r = c.post(f"{GW}/applications/{x_id}/interview", headers=H1, json=proposal)
iv = (r.json().get("interview") or {}) if r.status_code == 200 else {}
check("creneaux proposes (200, PROPOSED, tries)", r.status_code == 200 and iv.get("status") == "PROPOSED"
      and [s_["startsAt"].replace(".000", "") for s_ in iv.get("slots", [])] == [slot_a, slot_b], r.text[:250])
check("ics refuse tant que rien n'est confirme (409)", c.get(f"{GW}/applications/{x_id}/interview.ics", headers=HC1).status_code == 409)
chosen = next((s_["id"] for s_ in iv.get("slots", []) if s_["startsAt"].replace(".000", "") == slot_b), None)
_, intruder_id, HINTRUDER = register("CANDIDATE", "intrus")
check("confirmation par un autre candidat refusee (403/404)",
      c.post(f"{GW}/applications/{x_id}/interview/confirm", headers=HINTRUDER, json={"slotId": chosen}).status_code in (403, 404))
check("creneau inconnu (409)", c.post(f"{GW}/applications/{x_id}/interview/confirm", headers=HC1, json={"slotId": str(uuid.uuid4())}).status_code == 409)
r = c.post(f"{GW}/applications/{x_id}/interview/confirm", headers=HC1, json={"slotId": chosen})
check("le candidat confirme un creneau (200, CONFIRMED)", r.status_code == 200 and (r.json().get("interview") or {}).get("status") == "CONFIRMED"
      and (r.json()["interview"].get("scheduledAt") or "").replace(".000", "") == slot_b, r.text[:250])
check("reconfirmation refusee (409)", c.post(f"{GW}/applications/{x_id}/interview/confirm", headers=HC1, json={"slotId": chosen}).status_code == 409)
r = c.get(f"{GW}/applications/{x_id}/interview.ics", headers=HC1)
ics = r.text if r.status_code == 200 else ""
dtstart = "DTSTART:" + slot_b.replace("-", "").replace(":", "")
check("fichier .ics du candidat (text/calendar, VCALENDAR, horaire du creneau)", r.status_code == 200
      and r.headers.get("content-type", "").startswith("text/calendar") and "attachment" in r.headers.get("content-disposition", "")
      and ics.startswith("BEGIN:VCALENDAR\r\n") and dtstart in ics and "URL:https://meet.e2e.test/slots" in ics, (r.status_code, ics[:300]))
check("fichier .ics accessible au recruteur de l'entreprise", c.get(f"{GW}/applications/{x_id}/interview.ics", headers=H1).status_code == 200)
check("fichier .ics refuse a un autre candidat (403/404)", c.get(f"{GW}/applications/{x_id}/interview.ics", headers=HINTRUDER).status_code in (403, 404))
check("fichier .ics refuse a une autre entreprise (403)", c.get(f"{GW}/applications/{x_id}/interview.ics", headers=H2).status_code == 403)
r = c.get(f"{GW}/notifications", headers=H1, params={"size": 20})
check("le recruteur est notifie de la confirmation", r.status_code == 200 and any(n.get("type") == "INTERVIEW_CONFIRMED" for n in r.json().get("content", [])), r.text[:200])
# AI-INT-01 : questions d'entretien personnalisees (recruteur seulement)
r = c.post(f"{GW}/ai/interview/questions", headers=H1, json={"candidateId": c1_id, "jobId": job3_id})
qs = r.json().get("questions", []) if r.status_code == 200 else []
check("questions d'entretien (200, 8 a 10, triees par categorie)", r.status_code == 200 and 8 <= len(qs) <= 10
      and {q["category"] for q in qs} <= {"TECHNIQUE", "EXPERIENCE", "COMPETENCES_MANQUANTES", "COMPORTEMENTAL"}, r.text[:200])
missing_q = r.json().get("missingSkills", []) if r.status_code == 200 else []
check("une question par competence manquante (categorie COMPETENCES_MANQUANTES)", bool(missing_q) and all(
      any(q["category"] == "COMPETENCES_MANQUANTES" and m in q.get("skills", []) for q in qs) for m in missing_q), (missing_q, qs[-3:]))
check("questions refusees au candidat (403)",
      c.post(f"{GW}/ai/interview/questions", headers=HC1, json={"candidateId": c1_id, "jobId": job3_id}).status_code == 403)
check("questions sans CV analyse (422)",
      c.post(f"{GW}/ai/interview/questions", headers=H1, json={"candidateId": intruder_id, "jobId": job3_id}).status_code == 422)
# BE-INT-03 : grille d'evaluation de l'entretien confirme, synthese de l'equipe
def grid(t, co, mo, cu, opinion, reco):
    return {"scores": {"TECHNICAL_SKILLS": t, "COMMUNICATION": co, "MOTIVATION": mo, "CULTURE_FIT": cu}, "opinion": opinion, "recommendation": reco}
EVAL_URL = f"{GW}/applications/{x_id}/evaluations"
check("evaluation hors bornes (400)", c.put(f"{EVAL_URL}/me", headers=H1, json=grid(6, 3, 3, 3, "x", "RESERVE")).status_code == 400)
r = c.put(f"{EVAL_URL}/me", headers=H1, json=grid(2, 2, 2, 2, "Premier avis", "RESERVE"))
first_eval = r.json() if r.status_code == 200 else {}
check("evaluation de l'entretien (200)", r.status_code == 200 and first_eval.get("authorId") == r1_id, r.text[:200])
r = c.put(f"{EVAL_URL}/me", headers=H1, json=grid(4, 3, 5, 4, "Avis e2e confidentiel", "FAVORABLE"))
check("evaluation remplacee par son auteur (meme id)", r.status_code == 200 and r.json().get("id") == first_eval.get("id")
      and r.json().get("recommendation") == "FAVORABLE", r.text[:200])
if token:
    check("evaluation d'un second membre de l'entreprise (200)",
          c.put(f"{EVAL_URL}/me", headers=H3, json=grid(2, 3, 3, 4, "Reserves techniques", "RESERVE")).status_code == 200)
r = c.get(EVAL_URL, headers=H1)
syn = r.json() if r.status_code == 200 else {}
averages = {cr["key"]: cr["average"] for cr in syn.get("criteria", [])}
expected = ({"TECHNICAL_SKILLS": 3.0, "COMMUNICATION": 3.0, "MOTIVATION": 4.0, "CULTURE_FIT": 4.0}, 3.5, 2) if token else \
    ({"TECHNICAL_SKILLS": 4.0, "COMMUNICATION": 3.0, "MOTIVATION": 5.0, "CULTURE_FIT": 4.0}, 4.0, 1)
check("synthese : moyennes par critere, moyenne generale et avis", r.status_code == 200 and averages == expected[0]
      and syn.get("overallAverage") == expected[1] and syn.get("count") == expected[2]
      and any(e.get("opinion") == "Avis e2e confidentiel" for e in syn.get("evaluations", [])), r.text[:300])
check("evaluation par une autre entreprise (403)", c.put(f"{EVAL_URL}/me", headers=H2, json=grid(3, 3, 3, 3, "x", "RESERVE")).status_code == 403)
check("synthese refusee a une autre entreprise (403)", c.get(EVAL_URL, headers=H2).status_code == 403)
check("synthese refusee au candidat (403)", c.get(EVAL_URL, headers=HC1).status_code == 403)
check("le candidat ne voit pas les evaluations", "Avis e2e confidentiel" not in c.get(f"{GW}/applications/me", headers=HC1).text)
r = c.patch(f"{GW}/applications/{app_x.get('id')}/status", headers=H1, json={"status": "REJECTED", "message": "Nous avons retenu un autre profil."})
check("refus motive (200)", r.status_code == 200 and r.json()["statusHistory"][-1].get("message") == "Nous avons retenu un autre profil.", r.text[:200])

section("Agendas Google / Outlook (BE-INT-04)")
# Aucun identifiant OAuth en CI : les deux fournisseurs sont "Non configure" et rien ne casse.
r = c.get(f"{GW}/calendar/connections", headers=H1)
cal = r.json() if r.status_code == 200 else []
check("les deux agendas sont listes, non configures", r.status_code == 200
      and [(x.get("provider"), x.get("configured"), x.get("status")) for x in cal]
      == [("google", False, "UNAVAILABLE"), ("outlook", False, "UNAVAILABLE")], r.text[:200])
r = c.post(f"{GW}/calendar/google/authorize", headers=H1)
check("autorisation sur un agenda non configure (503)", r.status_code == 503 and "configur" in r.json().get("message", ""), r.text[:200])
check("retour OAuth sur un agenda non configure (503)",
      c.post(f"{GW}/calendar/outlook/callback", headers=H1, json={"code": "c", "state": "s"}).status_code == 503)
check("agenda inconnu (404)", c.post(f"{GW}/calendar/yahoo/authorize", headers=H1).status_code == 404)
check("deconnexion idempotente (204)", c.delete(f"{GW}/calendar/google", headers=H1).status_code == 204)
check("agendas refuses au candidat (403)", c.get(f"{GW}/calendar/connections", headers=HC1).status_code == 403)
check("agendas sans token (401)", c.get(f"{GW}/calendar/connections").status_code == 401)

section("Pilotage enrichi (EXT-DASH-01)")
for _ in range(15):  # BE-OPS-14 : les chiffres lus plus haut restent une minute dans Redis
    r = c.get(f"{GW}/dashboard/stats/company/{co1.get('id')}", headers=H1)
    s = r.json() if r.status_code == 200 else {}
    if (s.get("applicationsByStatus") or {}).get("REJECTED", 0) >= 1:
        break
    time.sleep(5)
check("entonnoir par statut (entreprise)", isinstance(s.get("applicationsByStatus"), dict) and s["applicationsByStatus"].get("REJECTED", 0) >= 1, s)
check("delai moyen de decision (entreprise)", s.get("averageDecisionDays") is not None, s)
check("offres bientot cloturees (entreprise)", (s.get("jobsClosingSoon") or 0) >= 1, s)
check("compteur d'entretiens a venir present", "upcomingInterviews" in s, s)
r = c.get(f"{GW}/dashboard/stats/global", headers=HA)
g = r.json() if r.status_code == 200 else {}
check("entonnoir et delai de decision (global)", isinstance(g.get("applicationsByStatus"), dict) and g.get("averageDecisionDays") is not None and "jobsClosingSoon" in g, g)
time.sleep(2)
r = c.get(f"{GW}/dashboard/admin/audit-log", headers=HA, params={"action": "INTERVIEW_SCHEDULED"})
check("evenement d'audit INTERVIEW_SCHEDULED journalise", r.status_code == 200 and len(r.json().get("content", [])) >= 1, r.text[:150])

# ---------------------------------------------------------------- export RGPD
section("Export des donnees personnelles (BE-USER-05)")
r = c.get(f"{GW}/users/candidates/me/export", headers=HC1)
archive = r.json() if r.status_code == 200 else {}
check("export des donnees (200, piece jointe JSON)", r.status_code == 200
      and re.fullmatch(r'attachment; filename="smartrecruit-export-\d{4}-\d{2}-\d{2}\.json"', r.headers.get("content-disposition", "")) is not None,
      f"{r.status_code} {r.headers.get('content-disposition')}")
check("export : compte et profil", archive.get("account", {}).get("email") == c1_email and archive.get("profile", {}).get("id") == c1_id, str(archive)[:200])
check("export : candidatures avec historique", isinstance(archive.get("applications"), list) and len(archive["applications"]) >= 1
      and "statusHistory" in archive["applications"][0], str(archive.get("applications"))[:200])
check("export : toutes les sections disponibles", all(isinstance(archive.get(k), list) for k in
      ("messages", "interviews", "notifications", "trackedApplications", "savedJobs", "skillBadges")), {k: type(v).__name__ for k, v in archive.items()})
check("export : CV analyse sans le fichier", archive.get("cv", {}).get("uploaded") is True and "skills" in (archive.get("cv", {}).get("extractedData") or {}), str(archive.get("cv"))[:200])
check("export : aucune evaluation d'entretien de l'equipe (BE-INT-03)", "Avis e2e confidentiel" not in r.text and "TECHNICAL_SKILLS" not in r.text)
check("export refuse a un recruteur (403)", c.get(f"{GW}/users/candidates/me/export", headers=H1).status_code == 403)
time.sleep(2)
r = c.get(f"{GW}/dashboard/admin/audit-log", headers=HA, params={"action": "PERSONAL_DATA_EXPORTED", "actorId": c1_id})
check("evenement d'audit PERSONAL_DATA_EXPORTED journalise", r.status_code == 200 and len(r.json().get("content", [])) >= 1, r.text[:150])

# ---------------------------------------------------------------- page entreprise
section("Page entreprise et marque employeur (BE-COMP-06, BE-COMP-11..16, BE-JOB-08)")
CO = f"{GW}/users/companies/{co1.get('id')}"
r = c.patch(CO, headers=H1, json={"tagline": "Bien recruter", "brandColor": "#0B6E4F", "size": "11-50", "foundedYear": 2010, "website": "https://acme.example.com",
                                  "socialLinks": {"linkedin": "https://www.linkedin.com/company/acme"}, "videoUrl": "https://youtu.be/dQw4w9WgXcQ",
                                  "values": ["Clarte"], "testimonials": [{"name": "Ines", "jobTitle": "Dev", "text": "Bonne equipe"}],
                                  "technologies": ["nodejs", "Node.js", "java", f"Techno{RUN}"]})
check("page entreprise enregistree (200)", r.status_code == 200 and (r.json().get("brandColor") or "").lower() == "#0b6e4f", r.text[:200])
check("technologies normalisees avec le catalogue, sans doublon (BE-COMP-16)", r.json().get("technologies") == ["Node.js", "Java", f"Techno{RUN}"], r.json().get("technologies"))
for field, value in (("brandColor", "bleu"), ("foundedYear", 2999), ("website", "http://acme.example.com"), ("videoUrl", "https://example.com/v.mp4"),
                     ("technologies", [f"t{i}" for i in range(31)])):
    r = c.patch(CO, headers=H1, json={field: value})
    check(f"{field} invalide refuse (400)", r.status_code == 400 and field in r.text, r.text[:150])

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
for _ in range(2):
    r = c.post(f"{CO}/photos", headers=H1, files={"file": ("p.png", PNG, "image/png")})
photos = r.json() if r.status_code == 201 else []
check("photos ajoutees (201)", len(photos) == 2, r.text[:150])
order = [p["id"] for p in reversed(photos)]
r = c.put(f"{CO}/photos/order", headers=H1, json={"photoIds": order})
check("photos reordonnees", r.status_code == 200 and [p["id"] for p in r.json()] == order, r.text[:150])
check("photo au format refuse (400)", c.post(f"{CO}/photos", headers=H1, files={"file": ("p.txt", b"texte", "text/plain")}).status_code == 400)

r = c.post(f"{CO}/sites", headers=H1, json={"name": "Siege", "address": "1 rue du Lac", "city": "Tunis"})
site = r.json() if r.status_code == 201 else {}
other = c.post(f"{GW}/users/companies/{co2.get('id')}/sites", headers=H2, json={"name": "Autre", "address": "2 rue", "city": "Sfax"}).json()
r = c.post(f"{GW}/jobs", headers=H1, json={**JOB, "title": f"Offre publique {RUN}", "siteId": site.get("id"), "location": None})
pub = r.json() if r.status_code == 201 else {}
check("le site remplit le lieu de l'offre (BE-COMP-13)", pub.get("location") == "1 rue du Lac, Tunis", r.text[:200])
check("site d'une autre entreprise refuse (400)", c.patch(f"{GW}/jobs/{pub.get('id')}", headers=H1, json={"siteId": other.get("id")}).status_code == 400)
check("suppression d'un site utilise par une offre publiee (409)", c.delete(f"{CO}/sites/{site.get('id')}", headers=H1).status_code == 409)

r = c.get(f"{GW}/jobs/{pub.get('id')}")
check("offre publiee lisible sans jeton (BE-JOB-08)", r.status_code == 200 and r.json().get("applicationsCount") is None and r.json().get("moderationReason") is None, r.text[:200])
r = c.get(CO)
check("entreprise lisible sans jeton, sans ses membres", r.status_code == 200 and "members" not in r.json() and len(r.json().get("photos", [])) == 2, r.text[:200])
check("photo lisible sans jeton", c.get(f"{CO}/photos/{order[0] if order else ''}").status_code == 200)
r = c.get(f"{GW}/jobs", params={"companyId": co1.get("id")})
check("recherche sans jeton : offres publiees seulement (BE-JOB-25)", r.status_code == 200 and r.json()["content"] and all(j["status"] == "PUBLISHED" for j in r.json()["content"]), r.text[:200])
r = c.get(f"{GW}/jobs/{pub.get('id')}/page-head")
check("balisage JobPosting de l'offre", r.status_code == 200 and '"JobPosting"' in r.text, r.text[:200])
check("flux XML et plan du site", all(pub.get("id", "?") in c.get(f"{GW}/jobs/{path}").text for path in ("feed.xml", "sitemap.xml")))
r = c.get(f"{GW}/users/companies/by-slug/{c.get(CO).json().get('slug')}")
check("site carrieres lisible par son adresse (BE-COMP-17)", r.status_code == 200 and r.json().get("id") == co1.get("id"), r.text[:200])
check("autres routes sans jeton (401)", all(c.get(f"{GW}{path}").status_code == 401 for path in
      ("/jobs?companyId=me", "/jobs/saved", "/users/companies/me", f"/applications/reviews?companyId={co1.get('id')}", f"/jobs/{pub.get('id')}/candidates")))
c.patch(f"{GW}/jobs/{pub.get('id')}/status", headers=H1, json={"status": "CLOSED"})
check("offre cloturee sans jeton (404)", c.get(f"{GW}/jobs/{pub.get('id')}").status_code == 404)
check("site supprime une fois l'offre cloturee (204)", c.delete(f"{CO}/sites/{site.get('id')}", headers=H1).status_code == 204)

mine = c.get(f"{GW}/applications/me", headers=HC1).json()
finished = next((a for a in mine if a["status"] in ("ACCEPTED", "REJECTED")), {})
opened = next((a for a in mine if a["status"] not in ("ACCEPTED", "REJECTED")), None)
REVIEW = {"ratings": {"PROCESS": 5, "COMMUNICATION": 4, "TRANSPARENCY": 3, "WELCOME": 4}, "comment": f"Echanges clairs {RUN}"}
if opened:
    check("avis sans candidature terminee refuse (403)", c.post(f"{GW}/applications/{opened['id']}/review", headers=HC1, json=REVIEW).status_code == 403)
r = c.post(f"{GW}/applications/{finished.get('id')}/review", headers=HC1, json=REVIEW)
review_id = r.json().get("id") if r.status_code == 201 else None
check("avis depose, en attente (201, BE-COMP-06)", r.status_code == 201 and r.json().get("status") == "PENDING", r.text[:200])
check("second avis refuse (409)", c.post(f"{GW}/applications/{finished.get('id')}/review", headers=HC1, json=REVIEW).status_code == 409)
reviews_of = lambda: c.get(f"{GW}/applications/reviews", headers=HC1, params={"companyId": co1.get("id")}).json()
check("avis absent avant moderation", reviews_of().get("count") == 0, reviews_of())
MODERATION = f"{GW}/applications/reviews/{review_id}/moderation"
check("moderation refusee a un recruteur (403)", c.patch(MODERATION, headers=H1, json={"status": "HIDDEN"}).status_code == 403)
c.patch(MODERATION, headers=HA, json={"status": "PUBLISHED"})
r = reviews_of()
check("avis publie, moyenne calculee, sans l'auteur", r.get("count") == 1 and r.get("overallAverage") == 4 and c1_id not in str(r), r)
check("avis signale", c.post(f"{GW}/applications/reviews/{review_id}/report", headers=H1, json={"reason": "Hors sujet"}).status_code in (200, 201, 204))
check("avis signale dans la file de l'admin", review_id in c.get(f"{GW}/applications/reviews/moderation", headers=HA, params={"status": "REPORTED"}).text)
c.patch(MODERATION, headers=HA, json={"status": "HIDDEN", "reason": "Hors sujet"})
check("avis masque", reviews_of().get("count") == 0)
time.sleep(2)
r = c.get(f"{GW}/dashboard/admin/audit-log", headers=HA, params={"action": "COMPANY_REVIEW_HIDDEN"})
check("avis masque trace dans l'audit", str(review_id) in r.text, r.text[:150])

# ---------------------------------------------------------------- droit a l'oubli
section("Droit a l'oubli (BE-USER-04, BE-SEC-02)")
del_email, del_id, HDEL, _ = candidate_with_cv("rgpd")
check("suppression sans confirmation refusee (400)", c.delete(f"{GW}/users/candidates/me", headers=HDEL).status_code == 400)
check("suppression confirmee (204)", c.delete(f"{GW}/users/candidates/me", headers=HDEL, params={"confirm": "true"}).status_code == 204)
for _ in range(10):  # propagation a auth-service apres le commit
    if login(del_email) is None:
        break
    time.sleep(1)
check("le compte supprime ne peut plus se connecter", login(del_email) is None)
r = c.get(f"{GW}/users/candidates/{del_id}", headers=H1)  # contrat BE-USER-04 : 200 {"id", "deleted": true}
check("le recruteur ne voit plus le profil supprime", r.status_code == 200 and r.json().get("deleted") is True and not r.json().get("email"), r.text[:150])

# ---------------------------------------------------------------- purge RGPD des comptes inactifs
section("Purge RGPD des comptes inactifs (BE-SEC-06)")
# Le passage du temps (23/24 mois) n'est pas simulable ici : couvert par les tests d'integration d'auth-service.
r = c.get(f"{GW}/auth/admin/gdpr/retention", headers=HA)
retention = r.json() if r.status_code == 200 else {}
expected_months = int(os.environ.get("GDPR_RETENTION_MONTHS", "24"))
check("duree de conservation lue par l'admin (200)", r.status_code == 200
      and retention.get("retentionMonths") == expected_months
      and retention.get("warningMonths") == expected_months - 1 and retention.get("noticeDays") == 30, r.text[:150])
check("duree de conservation refusee a un candidat (403)", c.get(f"{GW}/auth/admin/gdpr/retention", headers=HC1).status_code == 403)

# ---------------------------------------------------------------- securite
section("Securite et acces")
check("endpoints internes non exposes par le gateway", c.get(f"{GW.replace('/api/v1','')}/internal/v1/accounts/stats", headers=HA).status_code in (401, 403, 404))
check("sans token (401)", c.get(f"{GW}/applications/me").status_code == 401)
check("via nginx du frontend : recherche d'offres (200)", c.get(f"{WEB}/jobs", headers=HC1).status_code == 200)
check("IA : lecture du CV d'un autre candidat (403)", c.get(f"{GW}/ai/cv-parsing/candidates/{c3_id}", headers=HC1).status_code == 403)

print(f"\n{'='*60}\nRESULTAT : {ok} OK, {fail} echecs")
for f in failures:
    print("  - " + f)
sys.exit(1 if fail else 0)
