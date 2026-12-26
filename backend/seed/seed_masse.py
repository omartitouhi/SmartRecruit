"""Un an d'activité fictive, en masse : 55 entreprises, environ 200 recruteurs, 800 offres, 1 500 candidats, 10 000 candidatures.

    pip install -r backend/e2e/requirements.txt
    python backend/seed/seed_masse.py                # ajoute les données à la base en place, sans rien effacer
    python backend/seed/seed_masse.py --entretien    # rouvre la salle de l'entretien technique en live coding
    python backend/seed/seed_masse.py --supprimer    # retire ce que ce script a ajouté, et rien d'autre

À lancer quand la stack docker compose est démarrée, de préférence après seed_demo.py et seed_realiste.py : leurs offres
publiées reçoivent aussi des candidatures. Rejouable : une base déjà remplie est laissée telle quelle, un chargement
interrompu est repris là où il s'est arrêté.

- Tout est fictif, avec des adresses en « .test » qui n'existent pas. Aucun e-mail n'est envoyé par ce chargement.
- Rien n'est envoyé à OpenRouter, même avec AI_ENGINE=llm : les scores viennent des règles du service IA (masse_ia.py).
- Tous les comptes ont le mot de passe `Motdepasse123`.

Les lignes passent directement dans PostgreSQL : par l'API, tout serait daté d'aujourd'hui. Les CV (PDF chiffrés) et les
signatures passent par l'API. Les identifiants créés ici sont des UUID version 5, ceux de l'application des version 4 :
c'est ce qui permet de retrouver les données du script pour les retirer.
Variables : GATEWAY, PG_CONTAINER, AI_CONTAINER, APPLICATION_CONTAINER, FRONTEND_URL, PROCESSUS (envois en parallèle, 6 par défaut).
"""

import collections
import concurrent.futures
import datetime as dt
import hashlib
import io
import json
import math
import os
import random
import re
import subprocess
import sys
import time
import unicodedata
import uuid

from reportlab.pdfgen import canvas

import masse_textes as tx
from seed_demo import PASSWORD, call, month_label, wait_for_services

PG_CONTAINER = os.environ.get("PG_CONTAINER", "smartrecruit-postgres-1")
AI_CONTAINER = os.environ.get("AI_CONTAINER", "smartrecruit-ai-service-1")
APPLICATION_CONTAINER = os.environ.get("APPLICATION_CONTAINER", "smartrecruit-application-service-1")
FRONTEND = os.environ.get("FRONTEND_URL", "http://localhost:5173")
WORKERS = int(os.environ.get("PROCESSUS", "6"))
# Empreinte bcrypt de PASSWORD, la même pour tous : en calculer 1 700 prendrait plusieurs minutes.
PASSWORD_HASH = "$2a$10$n2tiDNwfTS1dRfuqWX4CuOc/Fvw6FAz3S716ByHRwa3lWrPT1Cscm"
SPACE = uuid.UUID("5ea4c0de-0000-4000-8000-000000000001")
TUNIS = dt.timezone(dt.timedelta(hours=1))
DAY = dt.timedelta(days=1)
HISTORY_DAYS, CANDIDATES = 345, 1500
STANDARD_STAGES = [("00000000-0000-0000-0000-000000000001", "En revue", "IN_REVIEW", []), ("00000000-0000-0000-0000-000000000002", "Entretien", "INTERVIEW", [])]
LEVEL_YEARS = {"JUNIOR": 0, "INTERMEDIATE": 3, "SENIOR": 5, "LEAD": 8}
SALARIES = {"JUNIOR": (1200, 1800), "INTERMEDIATE": (2000, 3000), "SENIOR": (3200, 4600), "LEAD": (4800, 6500)}
CONTRACT_LABELS = {"CDI": "contrat à durée indéterminée (CDI)", "CDD": "contrat à durée déterminée (CDD)", "STAGE": "convention de stage",
                   "ALTERNANCE": "contrat en alternance", "FREELANCE": "contrat de prestation (freelance)"}
MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
CRITERIA = ["TECHNICAL_SKILLS", "COMMUNICATION", "MOTIVATION", "CULTURE_FIT"]
INTERVIEW_QUESTIONS = [
    {"criterion": "Motivation", "text": "Qu'est-ce qui vous attire dans ce poste, et pourquoi maintenant ?"},
    {"criterion": "Expérience", "text": "Racontez une mission ou un projet proche de ce poste : qu'avez-vous fait vous-même, et avec quel résultat ?"},
    {"criterion": "Résolution de problèmes", "text": "Décrivez un problème difficile que vous avez rencontré : comment l'avez-vous résolu ?"},
    {"criterion": "Travail en équipe", "text": "Racontez un désaccord dans une équipe : comment avez-vous avancé ensemble ?"}]


def uid(*parts):
    return str(uuid.uuid5(SPACE, "/".join(map(str, parts))))


def plain(text):
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", plain(text)).strip("-")[:40].strip("-")


def draw(rng, weights):
    return rng.choices(list(weights), weights=list(weights.values()))[0]


def day_label(day):
    return f"{'1er' if day.day == 1 else day.day} {MONTHS[day.month - 1]} {day.year}"


def worked(rng, start, low, high):
    """Un moment des heures de bureau, `low` à `high` jours après `start` ; jamais avant `start`, sauf si `low` est négatif."""
    moment = (start + rng.uniform(low, high) * DAY).astimezone(TUNIS)
    if moment.weekday() > 4:
        moment += (7 - moment.weekday()) * DAY
    moment = moment.replace(hour=rng.randint(8, 17), minute=rng.randint(0, 59), second=rng.randint(0, 59), microsecond=0)
    return moment if moment > start or low < 0 else start + dt.timedelta(minutes=rng.randint(20, 300))


# --------------------------------------------------------------------------- PostgreSQL

def psql(database, script, read=False):
    """Le script passe en octets : en mode texte, Windows changerait les fins de ligne des données."""
    command = ["docker", "exec", "-i", PG_CONTAINER, "psql", "-U", "smartrecruit", "-d", database, "-v", "ON_ERROR_STOP=1", "-qAt"]
    try:
        done = subprocess.run(command, input=script.encode(), capture_output=True)
    except OSError as error:
        sys.exit(f"docker est introuvable ({error}) : lancez ce script sur la machine où tourne docker compose.")
    if done.returncode:
        sys.exit(f"écriture dans {database} refusée, rien n'y a été changé :\n{done.stderr.decode(errors='replace')[:1500]}")
    return [json.loads(line) for line in done.stdout.decode().splitlines() if line.strip()] if read else None


def rows(database, query):
    return psql(database, f"select row_to_json(t) from ({query}) t;", read=True)


def cell(value):
    if value is None:
        return "\\N"
    if isinstance(value, bool):
        return "t" if value else "f"
    if isinstance(value, (dict, list)):
        value = json.dumps(value, ensure_ascii=False, default=as_text)
    elif isinstance(value, (dt.datetime, dt.date)):
        value = value.isoformat()
    return str(value).replace("\\", "\\\\").replace("\t", "\\t").replace("\n", "\\n").replace("\r", "\\r")


def as_text(value):
    return value.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z") if isinstance(value, dt.datetime) else value.isoformat()


class Load:
    """Lignes à écrire dans une base, en une seule transaction."""

    def __init__(self, database):
        self.database, self.tables, self.sql = database, {}, []

    def add(self, table, **values):
        self.tables.setdefault(table, []).append(values)

    def write(self):
        script = ["begin;"]
        for table, lines in self.tables.items():
            columns = ", ".join(lines[0])
            script.append(f"create temp table masse_tmp as select {columns} from {table} with no data;\ncopy masse_tmp from stdin;")
            script += ["\t".join(map(cell, line.values())) for line in lines]
            script.append(f"\\.\ninsert into {table} ({columns}) select {columns} from masse_tmp on conflict do nothing;\ndrop table masse_tmp;")
        script += [*self.sql, "commit;", *(f"analyze {table};" for table in self.tables)]
        psql(self.database, "\n".join(script) + "\n")
        print(f"  {self.database} : {sum(map(len, self.tables.values()))} lignes", flush=True)


def ask_ai(payload):
    """Exécute masse_ia.py dans le conteneur du service IA."""
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "masse_ia.py"), encoding="utf-8") as file:
        payload = {"code": file.read(), **payload}
    done = subprocess.run(["docker", "exec", "-i", AI_CONTAINER, "python", "-c", "import json, sys; d = json.load(sys.stdin.buffer); exec(d['code'])"],
                          input=json.dumps(payload, default=as_text).encode(), capture_output=True)
    if done.returncode:
        sys.exit(f"calcul refusé par {AI_CONTAINER} :\n{done.stderr.decode(errors='replace')[-1500:]}")
    return json.loads(done.stdout)


# --------------------------------------------------------------------------- personnes et entreprises

class Names:
    def __init__(self):
        self.used = set()

    def person(self, rng):
        while True:
            woman = rng.random() < 0.5
            name = (rng.choice(tx.WOMEN if woman else tx.MEN), rng.choice(tx.FAMILY_NAMES))
            if name not in self.used:
                self.used.add(name)
                return woman, *name


def make_companies(now, names):
    rng = random.Random("entreprises")
    sizes = {"1000+": (30, 7), "201-1000": (19, 5), "51-200": (13, 4), "11-50": (9, 2)}
    companies = []
    for index, (name, sector, city, size, year, slogan, color) in enumerate(tx.COMPANIES):
        # La première entreprise date le chargement : voir anchor().
        created = now - HISTORY_DAYS * DAY if index == 0 else worked(rng, now - HISTORY_DAYS * DAY, 1, 200 if index % 3 else 25)
        team = []
        for rank in range(sizes[size][1] + rng.randint(0, 1)):
            woman, first, last = names.person(rng)
            joined = created if rank == 0 else worked(rng, created, 1, max(2, (now - created).days * 0.6))
            team.append({"id": uid("recruteur", index, rank), "woman": woman, "first": first, "last": last, "joined": joined, "owner": rank == 0,
                         "email": f"{slug(first)}.{slug(last)}@{slug(name)}.test"})
        custom = rng.random() < 0.45
        stages, interviewers = STANDARD_STAGES, [member["id"] for member in team]
        if custom:
            technical = sector in ("software", "consulting", "telecom", "data", "bank")
            plan = [("Tri des dossiers", "IN_REVIEW", []), ("Avis du responsable", "IN_REVIEW", ["Parcours", "Compétences clés"])][:rng.randint(1, 2)]
            plan += [("Échange téléphonique", "INTERVIEW", ["Motivation", "Disponibilité"]),
                     ("Entretien technique" if technical else "Mise en situation", "INTERVIEW", ["Méthode", "Maîtrise du métier", "Clarté"])]
            plan += [("Rencontre avec l'équipe", "INTERVIEW", ["Esprit d'équipe", "Envie d'apprendre"])] if rng.random() < 0.5 else []
            stages = [(uid("étape", index, rank), *stage) for rank, stage in enumerate(plan)]
        companies.append({
            "id": uid("entreprise", index), "index": index, "name": name, "sector": sector, "city": city, "size": size, "year": year, "slogan": slogan, "color": color,
            "created": created, "team": team, "jobs": round(sizes[size][0] * rng.uniform(0.8, 1.2)), "stages": stages, "custom": custom,
            "interviewers": {stage[0]: rng.sample(interviewers, min(2, len(interviewers))) for stage in stages},
            "slow": rng.choice([0.7, 1, 1, 1.6]), "site": uid("site", index), "benefits": rng.sample(tx.BENEFITS, rng.randint(3, 6))})
    return companies


def load_people(auth, users, companies, candidates, now):
    rng = random.Random("profils")
    for company in companies:
        name = slug(company["name"])
        label, _, technologies, values, text, *_ = tx.SECTORS[company["sector"]]
        users.add("companies", id=company["id"], name=company["name"], slug=name, sector=label, company_size=company["size"], founded_year=company["year"],
                  tagline=company["slogan"], brand_color=company["color"], description=f"{company['name']} {text}", website=f"https://{name}.example.com",
                  banner_url=f"https://picsum.photos/seed/{name}/1200/320", job_approval_required=company["index"] % 9 == 4,
                  subscription_plan="PREMIUM", plan_since=company["created"])
        users.add("company_social_links", company_id=company["id"], network="linkedin", url=f"https://www.linkedin.com/company/{name}-demo")
        users.add("company_sites", company_id=company["id"], site_id=company["site"], name="Siège", city=company["city"], sort_order=0,
                  address=f"{rng.randint(2, 98)} {rng.choice(['avenue Habib Bourguiba', 'rue du Lac Biwa', 'rue de Marseille', 'avenue de la Liberté', 'zone industrielle'])}")
        for table, column, found in [("company_core_values", "label", values), ("company_benefits", "benefit", company["benefits"]),
                                     ("company_technologies", "technology", technologies)]:
            for rank, value in enumerate(found):
                users.add(table, company_id=company["id"], sort_order=rank, **{column: value})
        for rank, member in enumerate(company["team"]):
            jobs = tx.RECRUITER_JOBS_F if member["woman"] else tx.RECRUITER_JOBS
            member["job"] = jobs[0] if rank == 0 else rng.choice(jobs)
            seen = min(worked(rng, now, -9, -0.2), now)
            auth.add("accounts", **account_row(member["id"], member["email"], "RECRUITER", member["joined"], max(seen, member["joined"])))
            users.add("recruiter_profiles", id=member["id"], first_name=member["first"], last_name=member["last"], job_title=member["job"],
                      phone=f"+216 71 {rng.randint(100, 999)} {rng.randint(100, 999)}", bio=rng.choice(["Je suis vos candidatures de bout en bout.", "Je réponds à chaque candidature, quelle que soit la décision.", None]),
                      created_at=member["joined"], updated_at=member["joined"])
            users.add("company_members", company_id=company["id"], members=member["id"])
            if member["owner"]:
                users.add("company_owners", company_id=company["id"], account_id=member["id"])
                users.add("recruiter_settings", id=member["id"], language="fr", time_zone="Africa/Tunis", muted_email=[], muted_in_app=[],
                          signature=f"{member['first']} {member['last']}\n{member['job']}, {company['name']}",
                          availability=[{"day": day, "start": "09:00", "end": "12:00"} for day in (1, 2, 4)] + [{"day": 3, "start": "14:00", "end": "17:00"}])
            else:
                users.add("company_invitations", id=uid("invitation", member["id"]), company_id=company["id"], email=member["email"], status="ACCEPTED",
                          created_at=member["joined"] - 2 * DAY, expires_at=member["joined"] + 5 * DAY, token_hash=hashlib.sha256(member["id"].encode()).hexdigest())
        for rank, text in enumerate(rng.sample(tx.TESTIMONIALS, 2)):
            member = rng.choice(company["team"])
            users.add("company_testimonials", company_id=company["id"], author_name=member["first"], job_title=member["job"], content=text, sort_order=rank)

    for person in candidates:
        r, key = random.Random(f"profil/{person['id']}"), person["id"]
        auth.add("accounts", **account_row(key, person["email"], "CANDIDATE", person["created"], person["seen"]))
        availability = r.choices(["ACTIVE", "OPEN", "NOT_AVAILABLE"], weights=[6, 4, 1])[0]
        users.add("candidate_profiles", id=key, first_name=person["first"], last_name=person["last"], email=person["email"], phone=f"+216 {r.choice('2459')}{r.randint(1000000, 9999999)}",
                  phone_visible=r.random() < 0.5, location=person["city"], location_visible=True, headline=person["title"], about=person["about"], availability=availability,
                  notice_period_weeks=r.choice([0, 2, 4, 4, 8, 12]), expected_salary=person["salary"], expected_salary_visible=r.random() < 0.4,
                  willing_to_relocate=r.random() < 0.3, searchable=r.random() < 0.65, cv_analysis_status="NONE", created_at=person["created"], updated_at=person["seen"])
        lists = [("candidate_skills", [{"skills": s["name"], "level": s["level"], "years": s["years"]} for s in person["skills"]]),
                 ("candidate_languages", [{"languages": x["language"], "level": x["level"]} for x in person["languages"]]),
                 ("candidate_education", [{"degree": e["degree"], "institution": e["institution"], "year": e["year"]} for e in person["cv"]["education"]]),
                 ("candidate_experiences", [{"title": e["title"], "company": e["company"], "description": e["description"], "start_date": year_month(e["startDate"]),
                                             "end_date": year_month(e["endDate"])} for e in person["cv"]["experiences"]]),
                 ("candidate_soft_skills", [{"soft_skill": s} for s in r.sample(tx.SOFT_SKILLS, r.randint(2, 4))]),
                 ("candidate_interests", [{"interest": s} for s in r.sample(tx.INTERESTS, r.randint(1, 3))]),
                 ("candidate_target_titles", [{"title": person["title"]}]),
                 ("candidate_work_modes", [{"work_mode": m} for m in r.sample(["ON_SITE", "HYBRID", "REMOTE"], r.randint(1, 3))]),
                 ("candidate_contract_types", [{"contract_type": c} for c in (["STAGE", "CDI"] if person["years"] < 1 else ["CDI", "CDD"] if r.random() < 0.5 else ["CDI"])]),
                 ("candidate_preferred_locations", [{"location": person["city"]}])]
        if r.random() < 0.2:
            year = person["seen"].year - r.randint(0, 2)
            lists.append(("candidate_certifications", [{"name": f"Certification {person['skills'][0]['name']}", "issuer": "Centre de certification fictif", "issued_at": dt.date(year, r.randint(1, 6), 10), "expires_at": dt.date(year + 3, 6, 10)}]))
        for table, values in lists:
            for rank, value in enumerate(values):
                users.add(table, candidate_id=key, position=rank, **value)


def account_row(key, email, role, created, seen):
    return {"id": key, "email": email, "email_verified": True, "failed_login_attempts": 0, "password_hash": PASSWORD_HASH, "role": role, "status": "ACTIVE",
            "created_at": created, "updated_at": created, "last_activity_at": seen}


def year_month(day):
    """java.time.YearMonth sérialisé, comme Hibernate l'écrit dans ces deux colonnes."""
    if day is None:
        return None
    year, month = map(int, day.split("-")[:2])
    return f"\\xaced00057372000d6a6176612e74696d652e536572955d84ba1b2248b20c0000787077060c{year:08x}{month:02x}78"


def skill_level(years):
    return "EXPERT" if years >= 8 else "ADVANCED" if years >= 4 else "INTERMEDIATE" if years >= 1 else "BEGINNER"


def make_candidates(now, names, demand):
    rng = random.Random("candidats")
    people = []
    for index in range(CANDIDATES):
        woman, first, last = names.person(rng)
        trade = draw(rng, demand)
        spec, close = tx.TRADES[trade], next((group for group in tx.CLOSE if trade in group), [trade])
        title, years = spec["f" if woman else "m"], min(22, int(rng.expovariate(1 / 4.2)))
        created = worked(rng, now - HISTORY_DAYS * DAY, 1, 1) + HISTORY_DAYS * DAY * rng.random() ** 1.35 * 0.985
        skills = [s for i, s in enumerate(spec["skills"]) if rng.random() < (0.93 if i < 4 else 0.55)] or spec["skills"][:3]
        skills += [s for s in rng.sample(tx.TRADES[rng.choice(close)]["skills"], 2) if s not in skills and rng.random() < 0.5]
        # Expériences, de la plus récente à la plus ancienne ; parfois une pause entre deux postes.
        today, left, end, experiences = created.date().replace(day=1), years * 12 + rng.randint(3, 10), 0 if rng.random() < 0.65 else rng.randint(1, 8), []
        while left > 2 and len(experiences) < 4:
            length = left if left < 14 or len(experiences) == 3 else rng.randint(10, max(12, min(60, left)))
            start_month, end_month = (month_back(today, end + length), month_back(today, end) if end else None)
            level = " junior" if left < 24 and years > 2 else " senior" if left - length > 60 else ""
            experiences.append({"title": ("Stagiaire " + title.lower() if years < 1 else title + level), "company": rng.choice(tx.OUTSIDE + [c[0] for c in tx.COMPANIES]),
                                "startDate": start_month.isoformat(), "endDate": end_month and end_month.isoformat(), "description": rng.choice(spec["missions"])})
            left, end = left - length, end + length + rng.choice([0, 0, 0, 1, 3])
        degree = rng.choices([f"Diplôme d'ingénieur en {spec['degree'].lower()}", f"Mastère en {spec['degree'].lower()}", f"Licence en {spec['degree'].lower()}", f"BTS {spec['degree'].lower()}"],
                             weights=[4, 3, 4, 1] if spec["school"] in ("IT", "ENG") else [0, 5, 6, 2])[0]
        education = [{"degree": degree, "institution": rng.choice(tx.SCHOOLS[spec["school"]]), "year": created.year - years - (0 if years else rng.randint(0, 1))}]
        languages = [{"language": "Français", "level": rng.choices(["B1", "B2", "C1", "C2"], weights=[1, 4, 4, 2])[0]}, {"language": "Arabe", "level": "NATIVE"}]
        languages += [{"language": "Anglais", "level": rng.choice(["A2", "B1", "B2", "B2", "C1"])}] if rng.random() < 0.8 else []
        languages += [{"language": rng.choice(["Allemand", "Italien", "Espagnol"]), "level": rng.choice(["A2", "B1"])}] if rng.random() < 0.15 else []
        low, high = SALARIES["LEAD" if years >= 8 else "SENIOR" if years >= 5 else "INTERMEDIATE" if years >= 2 else "JUNIOR"]
        name = f"{first} {last}"
        people.append({
            "id": uid("candidat", index), "first": first, "last": last, "name": name, "woman": woman, "trade": trade, "title": title, "years": years, "city": draw(rng, tx.CITIES),
            "email": f"{slug(first)}.{slug(last)}@exemple.test", "created": created, "seen": min(now - rng.uniform(0.02, 12) * DAY, now) if rng.random() < 0.6 else created + (now - created) * rng.random(),
            "salary": round(rng.uniform(low, high) * spec["pay"] * 1.08 / 50) * 50, "active": rng.lognormvariate(0, 0.8), "luck": rng.random(),
            "about": rng.choice(tx.ABOUT if years > 1 else tx.ABOUT[1:3]).format(years=f"{years} ans", s0=skills[0], s1=skills[1]),
            "skills": [{"name": s, "level": skill_level(max(0, years - i // 2)), "years": max(0, years - i // 2) or None} for i, s in enumerate(skills)],
            "languages": languages, "cv": {"skills": skills, "experiences": experiences, "education": education, "languages": [x["language"] for x in languages]}})
        people[-1]["seen"] = max(people[-1]["seen"], created)
    return people


def month_back(day, months):
    at = day.year * 12 + day.month - 1 - months
    return dt.date(at // 12, at % 12 + 1, 1)


def cv_pdf(person):
    """Mêmes rubriques que les CV de seed_demo.py ; même fichier à chaque exécution, pour que l'analyse enregistrée serve."""
    cv, bold = person["cv"], ("Compétences", "Expérience professionnelle", "Formation", "Langues")
    lines = [person["name"], f"{person['title']} - {person['city']}", person["email"], "", bold[0], *wrap("Techniques : " + ", ".join(cv["skills"])), "", bold[1]]
    for job in cv["experiences"]:
        start, end = (dt.date.fromisoformat(job[key]).strftime("%Y-%m") if job[key] else None for key in ("startDate", "endDate"))
        lines += [f"{job['title']} - {job['company']}", f"{month_label(start)} - {month_label(end) if end else 'Présent'}", *wrap(f"- {job['description']}")]
    lines += ["", bold[2]] + [f"{e['degree']} - {e['institution']}, {e['year']}" for e in cv["education"]] + ["", bold[3], ", ".join(cv["languages"])]
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, invariant=1)
    pdf.setTitle(f"CV {person['name']}")
    for rank, line in enumerate(lines):
        pdf.setFont("Helvetica-Bold" if line in bold or rank == 0 else "Helvetica", 16 if rank == 0 else 11)
        pdf.drawString(60, 790 - 19 * rank, line)
    pdf.save()
    return buffer.getvalue()


def wrap(text, width=88):
    lines = [""]
    for word in text.split():
        lines = [*lines[:-1], f"{lines[-1]} {word}".strip()] if len(lines[-1]) + len(word) < width else [*lines, word]
    return lines


# --------------------------------------------------------------------------- offres

def make_jobs(now, companies):
    jobs = []
    for company in companies:
        rng = random.Random(f"offres/{company['index']}")
        age = (now - company["created"]).total_seconds() / 86400 - 1
        trades = tx.SECTORS[company["sector"]][1].split()
        for rank in range(company["jobs"]):
            trade = trades[rank % len(trades)] if rank < len(trades) else rng.choice(trades)
            spec, author = tx.TRADES[trade], rng.choice(company["team"][:3])
            published = worked(rng, now - age * rng.random() ** 1.2 * DAY, -0.5, 0.1)
            published = min(max(published, company["created"] + dt.timedelta(hours=3), author["joined"] + dt.timedelta(hours=1)), now - dt.timedelta(hours=2))
            contract = draw(rng, {"CDI": 68, "CDD": 12, "STAGE": 11, "ALTERNANCE": 4, "FREELANCE": 5 if spec["cat"] in ("IT", "DATA", "DESIGN") else 0})
            technical = spec["cat"] in ("IT", "DATA", "DESIGN")
            level = "JUNIOR" if contract in ("STAGE", "ALTERNANCE") else draw(rng, {"JUNIOR": 28, "INTERMEDIATE": 42, "SENIOR": 23, "LEAD": 7 if technical else 0})
            title = {"STAGE": f"Stage {spec['m']}", "ALTERNANCE": f"{spec['m']} en alternance"}.get(contract) or {
                "JUNIOR": f"{spec['m']} junior" if rng.random() < 0.5 else spec["m"], "SENIOR": f"{spec['m']} senior", "LEAD": f"Lead {spec['m'].lower()}"}.get(level, spec["m"])
            title += rng.choice(tx.SETTINGS) if contract != "STAGE" else ""
            low, high = (450, 700) if contract == "STAGE" else (700, 950) if contract == "ALTERNANCE" else SALARIES[level]
            pay = round(rng.uniform(low, high) * (spec["pay"] if low > 1000 else 1) / 50) * 50
            wanted = spec["skills"][:4] + rng.sample(spec["skills"][4:], min(len(spec["skills"]) - 4, rng.randint(0, 2)))
            missions = ".\n".join(rng.sample(spec["missions"], min(3, len(spec["missions"])))) + "."
            asked = {"JUNIOR": "Débutants acceptés : nous formons.", "INTERMEDIATE": "3 ans d'expérience sur un poste proche.", "SENIOR": "5 ans d'expérience sur un poste proche.", "LEAD": "8 ans d'expérience, dont une partie à guider d'autres personnes."}[level]
            profile, offer = f"{asked} Bonne pratique de {wanted[0]} et {wanted[1]}. {rng.choice(tx.PROFILE_LINES)}", rng.choice(tx.OFFER_LINES)
            close, start = published + rng.randint(28, 75) * DAY, (published + rng.randint(45, 100) * DAY).date().replace(day=1)
            fate = rng.random()
            status = "MODERATED" if fate < 0.008 else "PUBLISHED" if close > now else "CLOSED"
            if fate > 0.975 and (now - published).days < 60:
                status = "DRAFT"
            jobs.append({
                "id": uid("offre", company["index"], rank), "company": company, "author": author, "trade": trade, "cat": spec["cat"], "title": title, "contract": contract, "level": level,
                "published": published, "close": min(close, now), "deadline": close.date(), "status": status, "positions": rng.choices([1, 2, 3], weights=[7, 2, 1])[0],
                "location": company["city"] if rng.random() < 0.85 else draw(rng, tx.CITIES), "mode": rng.choices(["ON_SITE", "HYBRID", "REMOTE"], weights=[4, 5, 2] if technical else [8, 2, 0])[0],
                "pay": (pay, pay + round(pay * rng.uniform(0.12, 0.3) / 50) * 50) if rng.random() < 0.75 else (None, None), "salary": pay, "start": start,
                "education": rng.choice(["BAC_3", "BAC_3", "BAC_5"]) if rng.random() < 0.6 and level != "JUNIOR" else None, "missions": missions, "profile": profile, "offer": offer,
                "description": f"Missions\n{missions}\n\nProfil recherché\n{profile}\n\nCe que nous offrons\n{offer}",
                "skills": [{"name": s, "mandatory": i < 2, "weight": 5 if i == 0 else 4 if i < 3 else 2, "minLevel": 3 if i == 0 and level in ("SENIOR", "LEAD") else None} for i, s in enumerate(wanted)],
                "languages": [{"language": "Français", "minLevel": "B2"}] * (rng.random() < 0.6) + [{"language": "Anglais", "minLevel": "B1"}] * (technical and rng.random() < 0.4),
                "anonymous": rng.random() < 0.05, "stages": company["stages"], "attraction": rng.lognormvariate(0, 0.55), "filled": None, "hires": 0, "live": None,
                "screening": [{"id": uid("question", company["index"], rank, i), "text": q[0], "type": q[1], "options": q[2] or [], "required": i == 0, "expectedAnswer": q[3]}
                              for i, q in enumerate(tx.SCREENING)][:rng.choice([1, 2, 3, 4])] if rng.random() < 0.3 else [],
                "coding": [], "quiz": next((s for s in wanted if s in tx.QUIZZES), None) if rng.random() < 0.55 else None})
            if jobs[-1]["quiz"] and spec["cat"] in ("IT", "DATA") and rng.random() < 0.55:
                jobs[-1]["coding"] = ["customers"] if jobs[-1]["quiz"] == "SQL" else ["sales"] if jobs[-1]["quiz"] == "Python" and rng.random() < 0.5 else ["brackets"] if rng.random() < 0.5 else ["sales", "brackets"]
    return jobs


def exercise_id(job, name):
    return uid("exercice", job["id"], name)


def load_jobs(load, jobs, now):
    rng = random.Random("annonces")
    for job in jobs:
        key, company, draft = job["id"], job["company"], job["status"] == "DRAFT"
        waiting = draft and company["index"] % 9 == 4
        load.add("jobs", id=key, company_id=company["id"], contact_recruiter_id=job["author"]["id"], title=job["title"], category=job["cat"], contract_type=job["contract"],
                 experience_level=job["level"], location=job["location"], work_mode=job["mode"], description=job["description"], missions=job["missions"], profile=job["profile"], offer=job["offer"],
                 salary_min=job["pay"][0], salary_max=job["pay"][1], positions=job["positions"], anonymous=job["anonymous"], min_education=job["education"], start_date=job["start"],
                 duration_months={"STAGE": 6, "CDD": 12, "ALTERNANCE": 12, "FREELANCE": 6}.get(job["contract"]), site_id=company["site"], screening_questions=job["screening"], status=job["status"],
                 application_deadline=job["deadline"], expiry_warned_for=job["deadline"], published_at=None if draft else job["published"],
                 updated_at=job["close"] if job["status"] == "CLOSED" else job["published"], approval_requested_at=job["published"] if waiting else None,
                 approval_requested_by=job["author"]["id"] if waiting else None, moderated_at=job["published"] + 2 * DAY if job["status"] == "MODERATED" else None,
                 moderation_reason="L'annonce ne précise pas l'employeur réel. Complétez-la, puis écrivez au support." if job["status"] == "MODERATED" else None)
        for skill in job["skills"]:
            load.add("job_required_skills", job_id=key, required_skills=skill["name"], mandatory=skill["mandatory"], weight=skill["weight"], min_level=skill["minLevel"])
        for rank, language in enumerate(job["languages"]):
            load.add("job_required_languages", job_id=key, language=language["language"], min_level=language["minLevel"], sort_order=rank)
        for rank, benefit in enumerate(company["benefits"][:4]):
            load.add("job_benefits", job_id=key, benefit=benefit, sort_order=rank)
        for rank, tag in enumerate(dict.fromkeys([job["skills"][0]["name"], job["location"]])):
            load.add("job_tags", job_id=key, tag=tag[:30], sort_order=rank)
        steps = [(stage[1], stage[2], "1 semaine" if stage[2] == "IN_REVIEW" else rng.choice(["30 min", "45 min", "1 h"])) for stage in job["stages"]]
        for rank, (name, stage, duration) in enumerate([*steps, ("Proposition d'embauche", "ACCEPTED", "3 jours")]):
            load.add("job_recruitment_steps", job_id=key, name=name, stage=stage, duration=duration, sort_order=rank)
        if job["quiz"]:
            questions = []
            for rank, (text, right, wrong) in enumerate(tx.QUIZZES[job["quiz"]]):
                options = sorted([right, *wrong])
                questions.append({"id": uid("quiz", key, rank), "text": text, "options": options, "correct": options.index(right)})
            load.add("technical_tests", job_id=key, skill=job["quiz"], duration_minutes=60 if job["coding"] else 20, pass_score=60, questions=questions, exercises=[
                {"id": exercise_id(job, name), "cases": [dict(zip(("input", "expected", "hidden"), case)) for case in tx.CODING[name]["cases"]],
                 **{field: tx.CODING[name][field] for field in ("title", "statement", "points", "languages", "starters")}} for name in job["coding"]])


def existing_jobs(now):
    """Offres publiées des autres scripts de démonstration (entreprises tenues par des comptes « .test »), jamais celles d'un vrai compte."""
    people = [r["id"] for r in rows("auth_db", "select id from accounts where email like '%@%.test' and role = 'RECRUITER' and substring(id::text, 15, 1) = '4'")]
    if not people:
        return []
    members = rows("user_db", f"select company_id, members, exists(select 1 from company_owners o where o.company_id = m.company_id and o.account_id = m.members) as owner "
                              f"from company_members m where company_id in (select company_id from company_owners where account_id in ({quoted(people)}))")
    teams = collections.defaultdict(list)
    for row in members:
        teams[row["company_id"]].append(row)
    if not teams:
        return []
    names = {r["id"]: r["name"] for r in rows("user_db", f"select id, name from companies where id in ({quoted(teams)})")}
    found = rows("job_db", f"select id, title, company_id, location, published_at, application_deadline, coalesce(positions, 1) as positions, salary_min, start_date, contract_type, screening_questions, "
                           f"array(select required_skills from job_required_skills s where s.job_id = j.id order by weight desc nulls last, required_skills) as skills from jobs j "
                           f"where status = 'PUBLISHED' and substring(id::text, 15, 1) = '4' and company_id in ({quoted(teams)}) and coalesce(description, '') not like '%jeuvolume%' order by title, id")
    known = {r["id"]: tuple((s["id"], s["name"], s["phase"], s.get("criteria") or []) for s in r["stages"]) for r in rows("application_db", "select id, stages from pipelines")}
    jobs = []
    for row in found:
        rng, skills = random.Random(row["id"]), set(row["skills"])
        fit = {key: len(skills & set(spec["skills"])) + 0.5 * (spec["m"].split()[-1].lower() in row["title"].lower()) for key, spec in tx.TRADES.items()}
        trade = max(fit, key=fit.get)
        if fit[trade] < 1:
            continue
        team = sorted(teams[row["company_id"]], key=lambda m: (not m["owner"], m["members"]))
        author = {"id": team[0]["members"], "joined": now - 400 * DAY}
        stages = list(known.get(row["id"]) or known.get(row["company_id"]) or STANDARD_STAGES)
        if not any(stage[2] == "IN_REVIEW" for stage in stages) or not any(stage[2] == "INTERVIEW" for stage in stages):
            continue
        published = dt.datetime.fromisoformat(row["published_at"])
        jobs.append({
            "id": row["id"], "existing": True, "title": row["title"], "trade": trade, "location": row["location"], "contract": row["contract_type"], "status": "PUBLISHED", "positions": row["positions"],
            "company": {"id": row["company_id"], "name": names[row["company_id"]], "city": row["location"], "slow": 1, "team": [author] + [{"id": m["members"], "joined": author["joined"]} for m in team[1:]],
                        "interviewers": {s[0]: [m["members"] for m in team[:2]] for s in stages}, "benefits": []},
            "author": author, "stages": stages, "published": min(published, worked(rng, now, -45, -20)), "close": now, "salary": row["salary_min"] or 2200, "anonymous": False,
            "start": dt.date.fromisoformat(row["start_date"]) if row["start_date"] else (now + 45 * DAY).date(), "screening": row["screening_questions"] or [], "quiz": None, "coding": [],
            "attraction": rng.lognormvariate(0, 0.45), "filled": None, "hires": 0, "skills": [{"name": s} for s in row["skills"]]})
    return jobs


LIVE_JOB, TEST_JOB = uid("démonstration", "entretien en direct"), uid("démonstration", "test à passer")


def live_coding_jobs(now, known):
    """Deux offres d'Acme Tech pour essayer le live coding avec les comptes de démonstration : l'une a un entretien en visio, l'autre un test à passer."""
    owner = rows("auth_db", "select id from accounts where email = 'recruteur@smartrecruit.test'")
    base = next((j for j in known if owner and j["author"]["id"] == owner[0]["id"]), None)
    if base is None:
        return []
    company = base["company"] | {"benefits": ["Télétravail", "Formation"], "site": None, "index": 0, "custom": False}
    common = {"company": company, "author": base["author"], "stages": base["stages"], "cat": "IT", "contract": "CDI", "status": "PUBLISHED", "close": now, "deadline": (now + 60 * DAY).date(), "positions": 3,
              "location": "Tunis", "mode": "HYBRID", "start": (now + 75 * DAY).date().replace(day=1), "education": None, "languages": [], "anonymous": False, "filled": None, "hires": 0, "live": True, "screening": [],
              "offer": tx.OFFER_LINES[3]}
    offers = []
    for key, title, trade, level, quiz, coding, days, pay in [
            (LIVE_JOB, "Développeur Python – entretien en live coding", "dataeng", "INTERMEDIATE", "Python", ["sales", "brackets"], 16, 2600),
            (TEST_JOB, "Développeur full stack – test de code à passer", "fullstack", "JUNIOR", "React", ["brackets", "sales"], 9, 1700)]:
        spec = tx.TRADES[trade]
        missions = ".\n".join(spec["missions"]) + "."
        profile = f"{'3 ans' if level == 'INTERMEDIATE' else '1 an'} d'expérience et une bonne pratique de {spec['skills'][0]}. Le recrutement comprend un exercice de code."
        offers.append(common | {"id": key, "title": title, "trade": trade, "level": level, "quiz": quiz, "coding": coding, "published": worked(random.Random(title), now, -days, -days + 0.1), "pay": (pay, pay + 600), "salary": pay,
                                "missions": missions, "profile": profile, "description": f"Missions\n{missions}\n\nProfil recherché\n{profile}\n\nCe que nous offrons\n{common['offer']}", "attraction": 3,
                                "skills": [{"name": s, "mandatory": i == 0, "weight": 5 if i == 0 else 3, "minLevel": None} for i, s in enumerate(spec["skills"][:3])]})
    return offers


def live_coding_applications(now, offers, demo):
    """Candidat de démonstration : un entretien technique en visio sur la première offre, un test encore à passer sur la seconde."""
    found = []
    for job in offers if demo else []:
        live, person, by = job["id"] == LIVE_JOB, demo[0], job["author"]["id"]
        applied = now - (9 if live else 2) * DAY
        first, interview = (next(s for s in job["stages"] if s[2] == phase) for phase in ("IN_REVIEW", "INTERVIEW"))
        events = [{"status": "RECEIVED", "at": applied, "by": person["id"]}, {"status": "IN_REVIEW", "stage": first, "at": applied + DAY, "by": by, "message": "Votre profil nous intéresse. Un test de code vous attend dans « Mes candidatures »."}]
        if live:
            events.append({"status": "INTERVIEW", "stage": interview, "at": now - 2 * DAY, "by": by, "meeting": now + dt.timedelta(minutes=5), "round": 1, "mode": "VIDEO", "type": "TECHNICAL", "confirmed": True,
                           "message": "Nous vous proposons un entretien technique en visio, avec un exercice à résoudre ensemble dans l'éditeur partagé."})
        found.append({"id": uid("candidature", job["id"], person["id"]), "job": job, "person": person, "applied": applied, "test": live, "value": 0.85, "rng": random.Random(job["id"]), "recruiter": by, "events": events,
                      "status": events[-1]["status"], "stage": events[-1]["stage"]})
    return found


def open_live_room():
    """Fait commencer maintenant l'entretien de démonstration : une salle n'ouvre que 15 minutes avant l'heure et ferme une heure après la fin."""
    found = rows("application_db", f"select id from applications where job_id = '{LIVE_JOB}' and status = 'INTERVIEW' and candidate_id in "
                                   f"({quoted([r['id'] for r in rows('auth_db', DEMO_CANDIDATE)] or [LIVE_JOB])})")
    if not found:
        return False
    psql("application_db", f"update applications set interview_scheduled_at = date_trunc('minute', now()) + interval '5 minutes', interview_duration_minutes = 120, interview_status = 'CONFIRMED', "
                           f"interview_slots = null where id = '{found[0]['id']}';")
    print(f"\nLive coding, ouvert pendant trois heures : {FRONTEND}/interviews/{found[0]['id']}\n"
          "  à ouvrir dans deux navigateurs (l'un en navigation privée), avec recruteur@smartrecruit.test et candidat@smartrecruit.test")
    return True


DEMO_CANDIDATE = "select id, email from accounts where email = 'candidat@smartrecruit.test'"


def quoted(ids):
    return ", ".join(f"'{key}'" for key in ids)


# --------------------------------------------------------------------------- candidatures

def make_applications(now, jobs, candidates):
    pools = collections.defaultdict(list)
    for person in candidates:
        pools[person["trade"]].append(person)
    close = {trade: [t for group in tx.CLOSE if trade in group for t in group if t != trade and pools[t]] for trade in tx.TRADES}
    taken, applications = set(), []
    for job in jobs:
        rng = random.Random(f"candidatures/{job['id']}")
        open_days = (job["close"] - job["published"]).total_seconds() / 86400
        size = min(70, round(16 * job["attraction"] * min(1, 0.25 + open_days / 30)))
        for _ in range(0 if job["status"] == "DRAFT" else size if job["status"] != "MODERATED" else 2):
            applied = job["published"] + max(0.05, open_days * rng.random() ** 1.7) * DAY
            applied = applied.astimezone(TUNIS).replace(hour=rng.choices(range(24), weights=[1, 0, 0, 0, 0, 0, 1, 3, 6, 9, 9, 8, 6, 6, 8, 8, 8, 7, 6, 6, 7, 8, 6, 3])[0], minute=rng.randint(0, 59), second=rng.randint(0, 59))
            if not job["published"] < applied < now - dt.timedelta(minutes=5):
                applied = job["published"] + (now - job["published"]) * rng.uniform(0.05, 0.95)
            pool = pools[job["trade"] if rng.random() < 0.85 or not close[job["trade"]] else rng.choice(close[job["trade"]])]
            person = next((p for p in rng.choices(pool, weights=[p["active"] for p in pool], k=12) if p["created"] < applied and (p["id"], job["id"]) not in taken), None) if pool else None
            if person is None:
                continue
            taken.add((person["id"], job["id"]))
            applications.append({"id": uid("candidature", job["id"], person["id"]), "job": job, "person": person, "applied": applied})
    return applications


def progress(now, applications):
    """Ce qui arrive à chaque candidature : une liste d'événements datés, du dépôt à la décision."""
    finals = []
    for application in applications:
        job, person, rng = application["job"], application["person"], random.Random(f"suite/{application['id']}")
        score, slow = application["score"], job["company"]["slow"]
        value = 0.6 * (score["score"] if score else 40) / 100 + 0.2 * person["luck"] + 0.2 * rng.random()
        application["value"], application["rng"] = value, rng
        recruiter = application["recruiter"] = job["author"]["id"] if rng.random() < 0.7 else rng.choice(job["company"]["team"])["id"]
        events = application["events"] = [{"status": "RECEIVED", "at": application["applied"], "by": person["id"]}]
        first, *others = [s for s in job["stages"] if s[2] == "IN_REVIEW"]
        rounds = [s for s in job["stages"] if s[2] == "INTERVIEW"]
        if rng.random() < 0.05:
            continue  # restée sans réponse
        at = worked(rng, application["applied"], 0.4 * slow, 7 * slow)
        if value < 0.47 and rng.random() < 0.5:
            events.append(refusal(application, at, recruiter))
            continue
        events.append({"status": "IN_REVIEW", "stage": first, "at": at, "by": recruiter, "message": rng.choice(tx.REVIEW_MESSAGES)})
        for stage in others:
            at = worked(rng, at, 1, 4 * slow)
            events.append({"status": "IN_REVIEW", "stage": stage, "at": at, "by": recruiter})
        if rng.random() < 0.05:
            events.append({"status": "WITHDRAWN", "at": worked(rng, at, 1, 9), "by": person["id"]})
            continue
        at = worked(rng, at, 1 * slow, 8 * slow)
        if value < 0.68 + 0.05 * math.log(job["attraction"] + 0.6):
            events.append(refusal(application, at, recruiter))
            continue
        for rank, stage in enumerate(rounds):
            meeting = worked(rng, at, 2, 9)
            meeting = meeting.replace(minute=rng.choice([0, 30]), second=0, microsecond=0)
            events.append({"status": "INTERVIEW", "stage": stage, "at": at, "by": recruiter, "meeting": max(meeting, at + dt.timedelta(hours=2)), "round": rank + 1,
                           "message": rng.choice(tx.INTERVIEW_MESSAGES) if rank == 0 else None})
            at = worked(rng, events[-1]["meeting"], 0.5, 5 * slow)
            if rng.random() > 0.05 + 0.65 * value:
                events.append(refusal(application, at, recruiter, met=True))
                break
        else:
            finals.append((at, application["id"], application))

    hired = {}
    for at, _, application in sorted(finals, key=lambda f: f[:2]):
        job, person, rng = application["job"], application["person"], application["rng"]
        if at >= now or job.get("live"):
            continue
        if job["filled"] or person["id"] in hired:
            continue  # réglé plus bas : poste pourvu, ou candidat déjà recruté ailleurs
        if rng.random() < 0.9:
            application["events"].append({"status": "ACCEPTED", "at": at, "by": application["recruiter"], "message": rng.choice(tx.ACCEPT_MESSAGES)})
            hired[person["id"]], job["hires"] = at, job["hires"] + 1
            if job["hires"] >= job["positions"]:
                job["filled"] = at
        else:
            application["events"].append(refusal(application, at, application["recruiter"], met=True))

    kept = []
    for application in applications:
        job, person, rng, events = application["job"], application["person"], application["rng"], application["events"]
        accepted = events[-1]["status"] == "ACCEPTED"
        limits = [t for t in (job["filled"], hired.get(person["id"])) if t and not accepted]
        if limits:
            stop = min(limits)
            if application["applied"] >= stop:
                continue  # personne ne postule à un poste pourvu, ni après avoir été recruté
            events[:] = [e for e in events if e["at"] < stop or e["at"] == application["applied"]]
            if events[-1]["status"] not in ("REJECTED", "WITHDRAWN"):
                if stop == job["filled"] or events[-1]["status"] == "INTERVIEW":
                    events.append(refusal(application, worked(rng, stop, 0.5, 4), application["recruiter"], filled=stop == job["filled"], met=True))
                else:
                    events.append({"status": "WITHDRAWN", "at": worked(rng, stop, 0.5, 3), "by": person["id"]})
        events[:] = [e for e in events if e["at"] < now]
        for before, after in zip(events, events[1:]):
            after["at"] = max(after["at"], before["at"] + dt.timedelta(minutes=5))
        application["status"], application["stage"] = events[-1]["status"], events[-1].get("stage")
        kept.append(application)
    for job in {a["job"]["id"]: a["job"] for a in kept}.values():
        if job["filled"] and not job.get("existing") and job["status"] == "PUBLISHED":
            job["status"], job["close"] = "CLOSED", job["filled"]
        elif job["filled"] and job["status"] == "CLOSED":
            job["close"] = min(job["close"], job["filled"])
    return kept


def refusal(application, at, by, met=False, filled=False):
    rng, score, reason = application["rng"], application["score"] or {}, "OTHER"
    missing = score.get("missingMandatorySkills")
    if filled:
        reason = "POSITION_FILLED"
    elif not met:
        experience = next((c for c in score.get("criteria", []) if c["label"] == "Expérience"), None)
        reason = "SKILLS" if missing else "EXPERIENCE" if experience and experience["contribution"] < 60 * experience["weight"] else rng.choice(["OTHER", "EXPERIENCE"])
    return {"status": "REJECTED", "at": at, "by": by, "reason": reason, "missing": missing if reason == "SKILLS" else None, "message": rng.choice(tx.REJECT_MESSAGES[reason])}


def load_applications(load, audit, applications, jobs, now):
    recent = now - 45 * DAY
    notified = collections.Counter()

    def notify(user, kind, message, link, at, rng):
        if at > recent and notified[user] < 40:
            notified[user] += 1
            load.add("notifications", id=uid("notification", user, notified[user]), user_id=user, type=kind, message=message, link=link, created_at=at,
                     is_read=rng.random() < (0.95 if (now - at).days > 7 else 0.45))

    def trace(action, actor, resource, at, kind="APPLICATION"):
        audit.add("audit_log_entries", id=uid("audit", action, actor, resource, at.isoformat()), action=action, actor_id=actor, resource_type=kind, resource_id=resource, timestamp=at)

    for application in applications:
        job, person, rng, events = application["job"], application["person"], application["rng"], application["events"]
        key, company, link = application["id"], job["company"], f"/recruiter/jobs/{job['id']}/candidates"
        mine = f"/candidate/applications?id={key}"
        meetings = [e for e in events if e.get("meeting")]
        current, columns = meetings[-1] if meetings else None, {}
        for event in meetings:
            if event.get("confirmed"):
                continue
            event["mode"] = "PHONE" if "téléphonique" in event["stage"][1] else rng.choice(["VIDEO", "ON_SITE", "VIDEO"])
            event["type"] = "HR" if event["round"] == 1 else rng.choice(["TECHNICAL", "MANAGER"])
        if current:
            proposed = current["meeting"] > now and not current.get("confirmed") and rng.random() < 0.3
            columns = {"interview_scheduled_at": None if proposed else current["meeting"], "interview_status": "PROPOSED" if proposed else "CONFIRMED", "interview_mode": current["mode"],
                       "interview_type": current["type"], "interview_duration_minutes": 120 if current.get("confirmed") else rng.choice([30, 45, 60]), "interview_location": f"Siège, {company['city']}" if current["mode"] == "ON_SITE" else None,
                       "interview_slots": [{"id": uid("créneau", key, i), "startsAt": current["meeting"] + i * DAY} for i in range(3)] if proposed else None,
                       "interview_proposed_by": application["recruiter"] if proposed else None}
        past = [{"round": e["round"], "stageName": e["stage"][1], "scheduledAt": e["meeting"], "durationMinutes": 45, "mode": e["mode"], "type": e["type"]} for e in meetings[:-1]]
        answers = []
        for question in job["screening"]:
            answer = "YES" if question["type"] == "YES_NO" and rng.random() < 0.93 else "NO" if question["type"] == "YES_NO" else rng.choice(question["options"]) if question["type"] == "CHOICE" else rng.choice(tx.SCREENING_TEXTS)
            expected = question.get("expectedAnswer")
            answers.append({"questionId": question["id"], "question": question["text"], "answer": answer, "matches": None if expected is None else answer == expected})
        years = f"{person['years']} ans d'expérience" if person["years"] > 1 else "une première expérience"
        letter = rng.choice(tx.LETTERS).format(title=job["title"], mission=rng.choice(tx.TRADES[person["trade"]]["missions"]), company=company["name"], name=person["name"], years=years,
                                               s0=person["cv"]["skills"][0], s1=person["cv"]["skills"][1], city=person["city"]) if rng.random() < 0.7 else None
        origin = random.Random(f"origine/{key}").choices(["PLATFORM", "CAREER_SITE", "WIDGET", "JOB_FEED", "JOB_ALERT", "INVITATION", "SHARED_LINK"], weights=[40, 16, 8, 14, 10, 5, 7])[0]
        load.add("applications", id=key, source=origin, job_id=job["id"], company_id=company["id"], candidate_id=person["id"], status=application["status"],
                 stage_id=application["stage"][0] if application["stage"] else None, applied_at=application["applied"], cover_letter=letter, anonymous=job["anonymous"],
                 out_of_criteria=any(a["matches"] is False for a in answers), match_score=application["score"] and application["score"] | {"computedAt": application["applied"]},
                 screening_answers=answers or None, interview_round=current["round"] if current else None, past_interviews=past or None,
                 **dict.fromkeys(["interview_scheduled_at", "interview_status", "interview_mode", "interview_type", "interview_duration_minutes", "interview_location", "interview_slots", "interview_proposed_by"]) | columns)
        notify(job["author"]["id"], "APPLICATION_RECEIVED", f"Nouvelle candidature pour « {job['title']} »", link, application["applied"], rng)
        for rank, event in enumerate(events):
            load.add("application_status_history", application_id=key, position=rank, status=event["status"], changed_at=event["at"], changed_by=event["by"], message=event.get("message"),
                     stage_name=event["stage"][1] if event.get("stage") else None, rejection_reason=event.get("reason"), missing_skills=event.get("missing"))
            if rank == 0:
                continue
            if rank == 1 and event["status"] != "WITHDRAWN" and rng.random() < 0.6:
                trace("CV_VIEWED", application["recruiter"], person["id"], event["at"] - dt.timedelta(minutes=rng.randint(3, 40)), "CANDIDATE")
            changed = event["status"] != events[rank - 1]["status"]
            trace("APPLICATION_STATUS_CHANGED" if changed else "APPLICATION_STAGE_CHANGED", event["by"], key, event["at"])
            if event.get("meeting"):
                trace("INTERVIEW_SCHEDULED", event["by"], key, event["at"] + dt.timedelta(minutes=2))
            if changed and event["by"] != person["id"]:
                notify(person["id"], "APPLICATION_STATUS_CHANGED", f"Votre candidature est passée au statut {event['status']}", mine, event["at"], rng)
        load_exchanges(load, application, meetings, now, notify, link, mine)
    for company in {j["company"]["id"]: j["company"] for j in jobs if not j.get("existing")}.values():
        if company["custom"]:
            load.add("pipelines", id=company["id"], company_id=company["id"], rules=[], updated_by=company["team"][0]["id"], updated_at=company["created"],
                     stages=[{"id": s[0], "name": s[1], "phase": s[2], "criteria": s[3], "interviewers": company["interviewers"][s[0]] if s[2] == "INTERVIEW" else []} for s in company["stages"]])
        for name, content in tx.MESSAGE_TEMPLATES[:company["index"] % 4]:
            load.add("message_templates", id=uid("modèle", company["id"], name), company_id=company["id"], name=name, content=content, updated_at=company["created"])


def load_exchanges(load, application, meetings, now, notify, link, mine):
    """Messages, notes d'équipe, évaluations après chaque entretien, avis du candidat, demande de revue humaine."""
    job, person, rng, key, events = application["job"], application["person"], application["rng"], application["id"], application["events"]
    team, company = job["company"]["team"], job["company"]
    if len(events) > 1 and events[-1]["status"] != "WITHDRAWN" and rng.random() < 0.3:
        at = events[1]["at"]
        for rank, (own, text) in enumerate(rng.choice(tx.CONVERSATIONS)):
            at += dt.timedelta(minutes=rng.randint(15, 900))
            if at > now:
                break
            load.add("application_messages", id=uid("message", key, rank), application_id=key, sender_id=person["id"] if own else application["recruiter"], from_candidate=bool(own), content=text, sent_at=at)
            if own:
                notify(application["recruiter"], "MESSAGE_RECEIVED", "Un candidat vous a écrit", f"{link}?id={key}", at, rng)
            else:
                notify(person["id"], "MESSAGE_RECEIVED", "L'entreprise vous a écrit au sujet de votre candidature", mine, at, rng)
    if len(events) > 1 and events[1]["status"] == "IN_REVIEW" and rng.random() < 0.35:
        content, rating = rng.choice(tx.NOTES)
        load.add("application_notes", id=uid("note", key), application_id=key, author_id=rng.choice(team)["id"], content=content, rating=rating, created_at=min(events[1]["at"] + dt.timedelta(hours=rng.randint(1, 30)), now))
    for event in meetings:
        if event["meeting"] > now - dt.timedelta(hours=3):
            continue
        better = event is not meetings[-1] or application["status"] in ("ACCEPTED", "INTERVIEW")
        for author in rng.sample(team, min(len(team), rng.choice([1, 1, 2]))):
            if rng.random() < 0.12 and event is meetings[-1] and application["status"] == "INTERVIEW":
                continue  # évaluation encore attendue
            opinion = rng.choices(["FAVORABLE", "RESERVE", "DEFAVORABLE"], weights=[8, 2, 0] if better else [2, 4, 4])[0]
            base = {"FAVORABLE": 4, "RESERVE": 3, "DEFAVORABLE": 2}[opinion]
            at = min(event["meeting"] + dt.timedelta(minutes=rng.randint(60, 900)), now)
            load.add("interview_evaluations", id=uid("évaluation", key, author["id"], event["round"]), application_id=key, author_id=author["id"], round=event["round"], recommendation=opinion,
                     scores={c: max(1, min(5, base + rng.choice([-1, 0, 0, 1]))) for c in event["stage"][3] or CRITERIA}, opinion=rng.choice(tx.OPINIONS[opinion]), created_at=at, updated_at=at)
    last = events[-1]
    if last["status"] in ("ACCEPTED", "REJECTED") and len(events) > 2 and rng.random() < 0.14:
        rating, comment = rng.choice(tx.REVIEWS)
        at, status = last["at"] + rng.uniform(0.5, 12) * DAY, rng.choices(["PUBLISHED", "HIDDEN"], weights=[40, 1])[0]
        if at < now:
            status = "PENDING" if (now - at).days < 5 else status
            load.add("company_reviews", id=uid("avis", key), application_id=key, candidate_id=person["id"], company_id=company["id"], comment=comment, created_at=at, status=status,
                     ratings={c: max(1, min(5, rating + rng.choice([-1, 0, 0, 1]))) for c in ("PROCESS", "COMMUNICATION", "TRANSPARENCY", "WELCOME")},
                     moderated_at=None if status == "PENDING" else min(at + DAY, now), moderation_reason="Le commentaire vise une personne identifiable." if status == "HIDDEN" else None)
    if last["status"] == "REJECTED" and last["reason"] in ("SKILLS", "EXPERIENCE") and rng.random() < 0.025:
        asked = last["at"] + rng.uniform(0.2, 4) * DAY
        answered = worked(rng, asked, 1, 6)
        outcome, message = rng.choice(tx.HUMAN_ANSWERS)
        if asked < now:
            done = answered < now
            load.add("human_reviews", id=uid("revue", key), application_id=key, job_id=job["id"], company_id=company["id"], candidate_id=person["id"], reason=rng.choice(tx.HUMAN_REASONS), requested_at=asked,
                     answered_at=answered if done else None, answered_by=application["recruiter"] if done else None, outcome=outcome if done else None, message=message if done else None)


# --------------------------------------------------------------------------- propositions d'embauche

def fill(terms, candidate, company):
    values = {"candidat": candidate, "entreprise": company, "poste": terms["jobTitle"], "contrat": CONTRACT_LABELS[terms["contractType"]], "debut": day_label(terms["startDate"]),
              "lieu": terms["location"], "salaire": f"{terms['salary']:,}".replace(",", " ") + " TND brut par mois", "reponse": day_label(terms["answerBy"])}
    return tx.OFFER_TEMPLATE.format(**values)


def load_offers(load, audit, applications, recruiters, now):
    """Une proposition par candidature retenue. Celles à signer restent « acceptées » : la signature passe par l'API (sign_offers)."""
    to_sign, templates = [], set()
    for application in applications:
        if application["status"] != "ACCEPTED":
            continue
        job, person, rng, key = application["job"], application["person"], application["rng"], uid("proposition", application["id"])
        company, author, hired = job["company"], application["recruiter"], application["events"][-1]["at"]
        owner = company["team"][0]["id"]
        written = worked(rng, hired, 0.1, 3)
        if written >= now:
            continue
        sent = written + dt.timedelta(minutes=5) if author == owner else worked(rng, written, 0.2, 2)
        start = max(job["start"], (sent + rng.randint(25, 60) * DAY).date())
        start = dt.date(start.year, start.month, 1 if start.day == 1 else 15) if start.day <= 15 else (start.replace(day=1) + 32 * DAY).replace(day=1)
        terms = {"jobTitle": job["title"], "contractType": job["contract"], "salary": round(job["salary"] * rng.uniform(1, 1.12) / 50) * 50, "startDate": start,
                 "endDate": (start + 365 * DAY) if job["contract"] == "CDD" else None, "trialMonths": {"CDI": 6, "CDD": 1}.get(job["contract"]), "location": job["location"] or "Tunis",
                 "benefits": ", ".join(company["benefits"][:3]) or None, "answerBy": min((sent + rng.randint(7, 14) * DAY).date(), start)}
        event = lambda kind, at, by, revision=1, **more: {"type": kind, "at": at, "actorId": by, "revision": revision, "message": None, "salary": None, "startDate": None} | more  # noqa: E731
        history, status, revision, snapshot = [], "DRAFT", 1, None
        answer, fate = worked(rng, sent, 0.5, 6), rng.random()
        if author != owner:
            history.append(event("SUBMITTED", written, author))
            status = "PENDING_APPROVAL"
        if sent < now:
            if author != owner:
                history.append(event("APPROVED", sent, owner))
            history.append(event("SENT", sent, owner))
            status, moment = "SENT", sent
            if fate < 0.18 and answer < now:  # négociation, puis nouvelle version
                asked = round(terms["salary"] * 1.1 / 50) * 50
                history.append(event("NEGOTIATED", answer, person["id"], message="Merci pour cette proposition. Le poste me plaît ; pourriez-vous revoir le salaire au regard de mon expérience ?", salary=asked))
                status, again = "NEGOTIATING", worked(rng, answer, 0.5, 3)
                if again < now:
                    revision, status, moment = 2, "SENT", again
                    terms = terms | {"salary": round((terms["salary"] + asked) / 100) * 50}
                    history.append(event("SENT", again, owner, 2))
                answer = worked(rng, again, 0.3, 3)
            snapshot = {"revision": revision, "terms": terms, "text": fill(terms, person["name"], company["name"]), "at": moment, "by": owner, "signatory": recruiters.get(owner, "La direction"),
                        "companyName": company["name"], "candidateName": person["name"]}
            if status == "SENT" and answer < now:
                if fate > 0.92:
                    history.append(event("DECLINED", answer, person["id"], revision, message="Merci beaucoup pour votre confiance. J'ai finalement choisi une autre opportunité, plus proche de chez moi."))
                    status = "DECLINED"
                elif fate > 0.90:
                    history.append(event("WITHDRAWN", answer, owner, revision, message="Le poste est suspendu, nous en sommes désolés."))
                    status = "WITHDRAWN"
                else:
                    history.append(event("ACCEPTED", answer, person["id"], revision))
                    status, signed = "ACCEPTED", answer + dt.timedelta(minutes=rng.randint(4, 2000))
                    if signed < now:
                        to_sign.append({"id": key, "application": application["id"], "email": person["email"], "name": person["name"], "revision": revision, "at": signed, "start": start, "responsible": author})
        load.add("offer_letters", id=key, lock_version=0, application_id=application["id"], job_id=job["id"], company_id=company["id"], candidate_id=person["id"], status=status, revision=revision,
                 terms=terms, content=tx.OFFER_TEMPLATE, sent=snapshot, history=history, created_by=author, created_at=written, updated_at=history[-1]["at"] if history else written)
        for step in history:
            if step["type"] in ("SENT", "NEGOTIATED", "ACCEPTED", "DECLINED", "WITHDRAWN"):
                audit.add("audit_log_entries", id=uid("audit", key, step["type"], step["revision"]), action=f"OFFER_LETTER_{step['type']}", actor_id=step["actorId"], resource_type="APPLICATION",
                          resource_id=application["id"], timestamp=step["at"])
        if company["id"] not in templates and not job.get("existing") and not job.get("live"):
            templates.add(company["id"])
            load.add("offer_templates", id=uid("modèle d'offre", company["id"]), company_id=company["id"], name="Proposition standard", content=tx.OFFER_TEMPLATE, updated_at=written)
    return to_sign


# --------------------------------------------------------------------------- premier entretien, tests, vie des comptes

def first_interviews(applications, jobs, now):
    """Offres récentes qui invitent à un premier entretien, et réponses des candidats (les notes viennent du service IA)."""
    setups, found = [], []
    chosen = {job["id"] for job in jobs if not job.get("existing") and job["status"] != "DRAFT" and (now - job["published"]).days < 130 and random.Random(f"premier/{job['id']}").random() < 0.2}
    setups = [job for job in jobs if job["id"] in chosen]
    for application in applications:
        if application["job"]["id"] not in chosen:
            continue
        rng, person = random.Random(f"entretien/{application['id']}"), application["person"]
        invited = application["applied"] + dt.timedelta(minutes=1)
        started, fate = invited + rng.uniform(0.1, 5) * DAY, rng.random()
        status = "INVITED" if fate > 0.8 or started > now else "IN_PROGRESS" if fate > 0.76 else "COMPLETED"
        mission, exchanges = rng.choice(tx.TRADES[person["trade"]]["missions"]).lower(), []
        for rank, question in enumerate(INTERVIEW_QUESTIONS[:0 if status == "INVITED" else 2 if status == "IN_PROGRESS" else 4]):
            strong = rng.random() < application["value"] + 0.1
            answer = tx.ANSWERS[rank][0 if strong else 1].format(s0=person["cv"]["skills"][0], mission=mission)
            exchanges.append({"question": rank, "text": question["text"], "followUp": False, "answer": answer, "recordingId": None, "answeredAt": started + dt.timedelta(minutes=4 * rank + 3)})
            if not strong and rank and fate < 0.7:
                exchanges.append({"question": rank, "text": "Quel a été le résultat concret, et comment l'avez-vous mesuré ?", "followUp": True, "recordingId": None, "answeredAt": started + dt.timedelta(minutes=4 * rank + 4),
                                  "answer": rng.choice(["Le délai est passé de dix jours à six, et nous l'avons suivi chaque semaine.", "Je ne l'ai pas mesuré précisément.", ""])})
        found.append({"application": application, "status": status, "invited": invited, "started": started, "exchanges": exchanges, "ai": fate < 0.7, "rng": rng})
    return setups, found


def load_first_interviews(load, setups, found, notes, now):
    for job in setups:
        load.add("ai_interview_setups", job_id=job["id"], company_id=job["company"]["id"], enabled=True, auto_invite=True, questions=INTERVIEW_QUESTIONS, follow_ups=1, days_to_answer=7,
                 retention_days=180, updated_by=job["author"]["id"], updated_at=job["published"])
    notes = iter(notes)
    for item in found:
        application, rng, done = item["application"], item["rng"], item["status"] == "COMPLETED"
        completed = item["exchanges"][-1]["answeredAt"] if done else None
        begun, review = item["status"] != "INVITED", None
        note = next(notes) if done and item["ai"] else None
        if done and rng.random() < 0.6:
            levels = {"SOLID": 5, "PARTIAL": 3, "WEAK": 2, "TO_CHECK": 3, "NONE": 1}
            review = {"ratings": {c["criterion"]: levels[c["level"]] for c in note["criteria"]} if note else {q["criterion"]: rng.randint(2, 5) for q in INTERVIEW_QUESTIONS},
                      "comment": rng.choice(["À rencontrer : les réponses sont concrètes.", "Réponses correctes, à approfondir en entretien.", None]), "reviewedBy": application["recruiter"],
                      "reviewedAt": min(completed + dt.timedelta(hours=rng.randint(2, 60)), now)}
        load.add("ai_interviews", application_id=application["id"], lock_version=0, job_id=application["job"]["id"], company_id=application["job"]["company"]["id"], candidate_id=application["person"]["id"],
                 job_title=application["job"]["title"], status=item["status"], mode=("AI" if item["ai"] else "WITHOUT_AI") if begun else None, questions=INTERVIEW_QUESTIONS, follow_ups=1, days_to_answer=7,
                 retention_days=180, invited_at=item["invited"], expires_at=item["invited"] + 7 * DAY, consent_at=item["started"] if begun and item["ai"] else None, voice_consent=False, without_ai_only=False,
                 exchanges=item["exchanges"], completed_at=completed, delete_after=(completed or item["invited"] + 7 * DAY) + 180 * DAY,
                 notes=note and note | {"preparedAt": completed + dt.timedelta(minutes=2)}, review=review)


def practices(applications, now):
    """Simulations d'entretien enregistrées par des candidats : deux à quatre de suite, de mieux en mieux."""
    found, seen = [], set()
    for application in applications:
        rng, person = random.Random(f"simulation/{application['id']}"), application["person"]
        if person["id"] in seen or application["score"] is None or rng.random() > 0.05:
            continue
        seen.add(person["id"])
        at = application["applied"]
        for rank in range(rng.randint(1, 4)):
            at += rng.uniform(0.3, 4) * DAY
            if at < now:
                found.append({"id": uid("simulation", person["id"], rank), "candidateId": person["id"], "jobId": application["job"]["id"], "at": at, "level": 0.3 + 0.18 * rank + 0.2 * person["luck"], "skill": person["cv"]["skills"][0]})
    return found


def hand_in(job, value, rng):
    """Code rendu pour chaque exercice (parfois aucun), avec les verdicts relevés sur code-runner ; points possibles et obtenus."""
    submissions, points, earned = [], 0, 0
    for name in job["coding"]:
        exercise = tx.CODING[name]
        points += exercise["points"]
        if rng.random() > 0.55 + 0.5 * value:
            continue
        language = exercise["languages"][0] if rng.random() < 0.75 else exercise["languages"][-1]
        copies = exercise["solutions"][language]
        rank = min(len(copies) - 1, rng.choices([0, 1, 2], weights=[value, 0.45, 1 - value])[0])
        results = tx.CODING_RESULTS[f"{name}/{language}/{rank}"]
        earned += exercise["points"] * sum(verdict == "PASSED" for verdict, _ in results) / len(results)
        submissions.append({"exerciseId": exercise_id(job, name), "language": language, "code": copies[rank],
                            "outcomes": [{"verdict": verdict, "output": output, "durationMs": rng.randint(34, 62) if language == "PYTHON" else rng.randint(2, 9)} for verdict, output in results]})
    return submissions, points, earned


def load_life(users, jobs_db, load, audit, companies, candidates, jobs, applications, now):
    """Tests, favoris, alertes, invitations, viviers, portfolios, événements, cooptation, signalements, support."""
    badges = {}
    for application in applications:
        job, person = application["job"], application["person"]
        r = random.Random(f"test/{application['id']}")
        if job["quiz"] and application.get("test", r.random() < (0.9 if job.get("live") else 0.6)):
            total = len(tx.QUIZZES[job["quiz"]])
            right = sum(r.random() < 0.3 + 0.65 * application["value"] for _ in range(total))
            submissions, points, earned = hand_in(job, application["value"], r)
            started = application["applied"] + dt.timedelta(minutes=r.randint(10, 2000))
            if started + dt.timedelta(minutes=70) < now:
                score, ended = round(100 * (right + earned) / (total + points)), started + dt.timedelta(minutes=r.randint(24, 57) if points else r.randint(6, 19))
                jobs_db.add("test_attempts", id=uid("test", application["id"]), candidate_id=person["id"], job_id=job["id"], started_at=started, submitted_at=ended, expires_at=started + dt.timedelta(minutes=60 if points else 20),
                            score=score, right_answers=right, grading=False, submissions=submissions)
                if score >= 60 and score > badges.get((person["id"], job["quiz"]), (0,))[0]:
                    badges[person["id"], job["quiz"]] = (score, ended)
    for (candidate, skill), (score, at) in badges.items():
        jobs_db.add("skill_badges", id=uid("badge", candidate, skill), candidate_id=candidate, skill=skill, score=score, level="EXPERT" if score >= 90 else "ADVANCED" if score >= 75 else "INTERMEDIATE", awarded_at=at)

    published = [j for j in jobs if j["status"] == "PUBLISHED"]
    by_trade = collections.defaultdict(list)
    for job in published:
        by_trade[job["trade"]].append(job)
    slugs = {r["slug"] for r in rows("user_db", "select slug from candidate_portfolios")}
    for person in candidates:
        r, key, offers = random.Random(f"vie/{person['id']}"), person["id"], by_trade[person["trade"]]
        for job in r.sample(offers, min(len(offers), r.choice([0, 0, 1, 2, 4]))):
            jobs_db.add("saved_jobs", id=uid("favori", key, job["id"]), candidate_id=key, job_id=job["id"], saved_at=max(person["created"], job["published"]) + (now - max(person["created"], job["published"])) * r.random())
        if r.random() < 0.3:
            alert = uid("alerte", key)
            jobs_db.add("job_alerts", id=alert, candidate_id=key, name=f"{person['title']} à {person['city']}"[:100], keyword=None, location=person["city"], contract_type=None, experience_level=None, created_at=person["created"] + dt.timedelta(minutes=9))
            jobs_db.add("job_alert_skills", alert_id=alert, skill=person["cv"]["skills"][0])
        name = slug(person["name"])
        if r.random() < 0.1 and name not in slugs:
            slugs.add(name)
            projects = [{"title": f"Projet {s}", "description": r.choice(tx.TRADES[person["trade"]]["missions"]) + ".", "technologies": person["cv"]["skills"][:4], "url": None} for s in person["cv"]["skills"][:r.randint(1, 2)]]
            users.add("candidate_portfolios", id=key, slug=name, published=True, sections=["ABOUT", "SKILLS", "EXPERIENCES", "EDUCATION", "LANGUAGES"], projects=projects,
                      linkedin_url=f"https://www.linkedin.com/in/{name}-demo", updated_at=person["seen"])
        if r.random() < 0.02:
            subject, message, reply = r.choice(tx.SUPPORT[:3] + tx.SUPPORT[5:])
            support(audit, key, "CANDIDATE", subject, message, reply, person["created"] + (now - person["created"]) * r.random(), r, now)
        if published and r.random() < 0.006:
            jobs_db.add("job_reports", id=uid("signalement", key), candidate_id=key, job_id=r.choice(published)["id"], reason="MISLEADING", comment="Le salaire annoncé au téléphone n'est pas celui de l'offre.", created_at=now - r.uniform(0.2, 6) * DAY)

    pools = collections.defaultdict(list)
    for person in candidates:
        pools[person["trade"]].append(person)
    for company in companies:
        r, owner = random.Random(f"entreprise/{company['index']}"), company["team"][0]
        own = [j for j in published if j["company"] is company]
        for job in own:
            pool = pools[job["trade"]]
            for person in r.sample(pool, min(len(pool), r.randint(0, 5))):
                jobs_db.add("job_invitations", id=uid("invitation", job["id"], person["id"]), job_id=job["id"], candidate_id=person["id"], invited_at=max(job["published"], person["created"]) + dt.timedelta(minutes=30))
        if own and r.random() < 0.6:
            for person in r.sample(candidates, r.randint(1, 4)):
                load.add("referrals", id=uid("cooptation", company["id"], person["id"]), company_id=company["id"], job_id=r.choice(own)["id"], referrer_id=r.choice(company["team"])["id"], application_id=None,
                         email=f"ami.de.{slug(person['first'])}.{r.randint(10, 999)}@exemple.test", message="Nous avons travaillé ensemble deux ans, ce poste est fait pour toi.", created_at=now - r.uniform(1, 25) * DAY)
        trades = list(dict.fromkeys(tx.SECTORS[company["sector"]][1].split()))
        for trade in trades[:r.randint(0, 3)]:
            vivier = uid("vivier", company["id"], trade)
            users.add("talent_lists", id=vivier, company_id=company["id"], name=f"Vivier {tx.TRADES[trade]['m'].lower()}"[:80], created_at=company["created"] + 5 * DAY)
            for person in r.sample(pools[trade], min(len(pools[trade]), r.randint(4, 14))):
                users.add("talent_entries", id=uid("talent", vivier, person["id"]), list_id=vivier, candidate_id=person["id"], tags=r.sample(["Disponible", "Bon échange", "À recontacter", "Mobile", "Anglais courant"], r.randint(0, 2)),
                          added_at=max(company["created"], person["created"]) + DAY / 2 if max(company["created"], person["created"]) + DAY / 2 < now else now)
        if r.random() < 0.55:
            title, text = r.choice(tx.EVENTS)
            event, online = uid("événement", company["id"]), title.startswith("Webinaire")
            at = worked(r, now, -50, 40).replace(hour=r.choice([10, 14, 17]), minute=0, second=0, microsecond=0)
            created = min(at, now) - 12 * DAY
            load.add("recruitment_events", id=event, company_id=company["id"], company_name=company["name"], title=title, description=text, starts_at=at, capacity=r.choice([20, 30, 50, 80]), created_at=created,
                     job_ids=[j["id"] for j in own[:4]], location=None if online else f"Siège, {company['city']}", online_url=f"https://visio.example.com/{slug(company['name'])}" if online else None)
            for person in r.sample([p for p in candidates if p["created"] < created], r.randint(6, 19)):
                load.add("event_registrations", id=uid("inscription", event, person["id"]), event_id=event, candidate_id=person["id"], registered_at=created + (min(at, now) - created) * r.random())
        if r.random() < 0.35:
            subject, message, reply = r.choice(tx.SUPPORT[3:5])
            support(audit, owner["id"], "RECRUITER", subject, message, reply, company["created"] + (now - company["created"]) * r.random(), r, now)


def support(audit, author, role, subject, message, reply, at, rng, now):
    answered = worked(rng, at, 0.2, 2)
    done = answered < now
    audit.add("support_requests", id=uid("support", author), author_id=author, author_role=role, subject=subject, message=message, created_at=at, status="RESOLVED" if done else "OPEN",
              reply=reply if done else None, replied_at=answered if done else None)


def load_tracker(load, candidates, demo, now):
    """Offres d'autres sites suivies par un quart des candidats, et par le candidat de démonstration."""
    for person in [p for p in candidates if random.Random(f"suivi/{p['id']}").random() < 0.25] + demo:
        rng, spec = random.Random(f"suivi/{person['id']}/détail"), tx.TRADES[person["trade"]]
        for rank in range(8 if person in demo else rng.randint(1, 6)):
            key, added = uid("suivi", person["id"], rank), now - rng.uniform(1, 110) * DAY
            added = max(added, person["created"] + dt.timedelta(hours=1))
            if added > now:
                continue
            path = rng.choice([["TO_APPLY"], ["TO_APPLY", "APPLIED"], ["APPLIED"], ["APPLIED", "REJECTED"], ["APPLIED", "INTERVIEW"], ["APPLIED", "INTERVIEW", "REJECTED"], ["APPLIED", "INTERVIEW", "OFFER"]])
            at, history, notes, events, applied = added, [], [], [], None
            for status in path:
                if at > now:
                    break
                history.append({"status": status, "changedAt": at})
                applied = at if status == "APPLIED" else applied
                if status == "INTERVIEW":
                    events.append({"id": uid("rendez-vous", key), "type": "INTERVIEW", "title": "Entretien avec l'équipe", "startsAt": worked(rng, at, 2, 8).replace(minute=0, second=0, microsecond=0), "durationMinutes": 60,
                                   "location": rng.choice(["Visio", "Dans leurs bureaux"]), "remindBefore": None})
                at = worked(rng, at, 3, 12)
            if rng.random() < 0.6:
                noted = min(added + DAY, now)
                notes.append({"id": uid("note de suivi", key), "text": rng.choice(tx.TRACK_NOTES), "createdAt": noted, "updatedAt": noted})
            company, source, status = rng.choice(tx.OUTSIDE), rng.choice(tx.SOURCES), history[-1]["status"]
            salary = round(rng.uniform(1300, 4200) * spec["pay"] / 50) * 50
            offer = {"monthlySalary": salary, "yearlyBonus": rng.choice([None, salary]), "remoteDays": rng.randint(0, 3), "commuteMinutes": rng.choice([15, 25, 40, 60]), "leaveDays": rng.choice([18, 22, 25]),
                     "startOn": (now + 40 * DAY).date(), "answerBy": (now + 9 * DAY).date(), "benefits": "Mutuelle, tickets restaurant"} if status == "OFFER" else None
            load.add("tracked_applications", id=key, lock_version=0, candidate_id=person["id"], title=spec["m"], company=company, location=draw(rng, tx.CITIES), contract_type="CDI", work_mode=rng.choice(["ON_SITE", "HYBRID"]),
                     salary=rng.choice([None, f"{salary} TND par mois"]), source=source, url=f"https://offres.example.com/{key[:8]}", skills=spec["skills"][:4], status=status, applied_on=applied and applied.date(),
                     description=f"{company} recherche un profil {spec['m'].lower()}.\n\n" + ".\n".join(spec["missions"]) + f".\n\nCompétences : {', '.join(spec['skills'][:4])}.", status_history=history, notes=notes,
                     events=events, received_offer=offer, created_at=added, updated_at=history[-1]["changedAt"], documents=[],
                     contacts=[{"id": uid("contact", key), "name": f"{rng.choice(tx.WOMEN)} {rng.choice(tx.FAMILY_NAMES)}", "role": "Recrutement", "email": None, "phone": None}] if rng.random() < 0.3 else [])


# --------------------------------------------------------------------------- étapes qui passent par l'API

def session_of(email):
    response = call("POST", "/auth/login", json={"email": email, "password": PASSWORD})
    if response.status_code != 200:
        raise RuntimeError(f"connexion de {email} refusée ({response.status_code})")
    return {"Authorization": "Bearer " + response.json()["accessToken"]}


def in_parallel(label, task, items):
    failures = 0
    with concurrent.futures.ThreadPoolExecutor(WORKERS) as pool:
        for rank, future in enumerate(concurrent.futures.as_completed([pool.submit(task, item) for item in items]), 1):
            if future.exception():
                failures += 1
                if failures == 1:
                    print(f"  premier refus : {future.exception()}", flush=True)
            if rank % 250 == 0:
                print(f"  {rank}/{len(items)} {label}", flush=True)
    return failures


def upload_cvs(candidates):
    """Le service IA retrouve l'analyse enregistrée avec l'empreinte du fichier : il ne relit pas le CV."""
    waiting = {r["id"] for r in rows("user_db", "select id from candidate_profiles where cv_storage_key is null and substring(id::text, 15, 1) = '5'")}
    todo = [p for p in candidates if p["id"] in waiting]
    if not todo:
        return
    print(f"envoi de {len(todo)} CV", flush=True)

    def send(person):
        response = call("POST", "/users/candidates/me/cv", headers=session_of(person["email"]), files={"file": (f"cv-{slug(person['name'])}.pdf", person["pdf"], "application/pdf")})
        if response.status_code >= 300:
            raise RuntimeError(f"CV de {person['email']} refusé : {response.status_code} {response.text[:150]}")

    failures = in_parallel("CV", send, todo)
    for _ in range(60):
        left = rows("user_db", "select count(*) as n from candidate_profiles where cv_analysis_status = 'PENDING' and substring(id::text, 15, 1) = '5'")[0]["n"]
        if not left:
            break
        time.sleep(2)
    # L'analyse a eu lieu le jour de l'inscription, pas aujourd'hui.
    psql("user_db", "begin;\ncreate temp table masse_tmp (id uuid, created timestamptz, seen timestamptz);\ncopy masse_tmp from stdin;\n"
         + "".join(f"{p['id']}\t{p['created'].isoformat()}\t{p['seen'].isoformat()}\n" for p in todo)
         + "\\.\nupdate candidate_profiles p set cv_parsed_at = t.created + interval '2 minutes', updated_at = greatest(t.seen, t.created + interval '3 minutes') from masse_tmp t "
           "where p.id = t.id and p.cv_analysis_status = 'DONE';\ncommit;\n")
    if failures:
        print(f"  {failures} CV non envoyés : relancez le script pour les reprendre", flush=True)


def sign_offers(to_sign, now):
    """Le candidat signe par l'API (PDF chiffré, empreinte, liste d'arrivée), puis tout est remis à sa date."""
    waiting = {r["id"] for r in rows("application_db", "select id from offer_letters where status = 'ACCEPTED' and substring(id::text, 15, 1) = '5'")}
    todo = [offer for offer in to_sign if offer["id"] in waiting]
    host = subprocess.run(["docker", "exec", APPLICATION_CONTAINER, "printenv", "SMTP_HOST"], capture_output=True, text=True).stdout.strip()
    if todo and host != "mailhog":
        print(f"  signatures laissées de côté : chaque signature envoie un e-mail, et SMTP_HOST vaut « {host or 'inconnu'} » au lieu de mailhog", flush=True)
        return
    if todo:
        print(f"signature de {len(todo)} propositions d'embauche", flush=True)

        def sign(offer):
            response = call("POST", f"/applications/offer-letters/{offer['id']}/signature", headers=session_of(offer["email"]), json={"revision": offer["revision"], "fullName": offer["name"], "consent": True})
            if response.status_code >= 300:
                raise RuntimeError(f"signature refusée : {response.status_code} {response.text[:150]}")

        failures = in_parallel("signatures", sign, todo)
        if failures:
            print(f"  {failures} signatures refusées : relancez le script pour les reprendre", flush=True)
    lines = "".join(f"{o['id']}\t{o['application']}\t{o['at'].isoformat()}\t{o['responsible']}\n" for o in to_sign)
    psql("application_db", "begin;\ncreate temp table masse_tmp (id uuid, application uuid, at timestamptz, responsible uuid);\ncopy masse_tmp from stdin;\n" + lines + "\\.\n" + f"""
        update offer_letters l set signed_at = t.at, updated_at = t.at, history = jsonb_set(l.history, array[(jsonb_array_length(l.history) - 1)::text, 'at'], to_jsonb(to_char(t.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
          from masse_tmp t where l.id = t.id and l.status = 'SIGNED' and l.signed_at <> t.at;
        update onboardings o set created_at = t.at from masse_tmp t where o.id = t.id;
        update onboarding_items i set status = 'DONE', completed_at = i.due_on + interval '9 hours', completed_by = t.responsible from masse_tmp t
          where i.onboarding_id = t.id and i.status = 'TODO' and i.kind = 'TASK' and i.due_on < '{now.date()}';
        update onboarding_items i set status = 'DONE', completed_at = i.due_on - interval '30 hours', completed_by = t.responsible, comment = 'Original vérifié sur place.' from masse_tmp t
          where i.onboarding_id = t.id and i.status = 'TODO' and i.kind = 'DOCUMENT' and i.due_on < '{now.date()}';
        delete from notifications n using masse_tmp t where n.link like '%' || t.application and n.type in ('OFFER_LETTER', 'ONBOARDING') and t.at < '{(now - 14 * DAY).isoformat()}';
        update notifications n set created_at = t.at from masse_tmp t where n.link like '%' || t.application and n.type in ('OFFER_LETTER', 'ONBOARDING');
        commit;
        """)
    psql("dashboard_db", "begin;\ncreate temp table masse_tmp (id uuid, application uuid, at timestamptz, responsible uuid);\ncopy masse_tmp from stdin;\n" + lines
         + "\\.\nupdate audit_log_entries a set timestamp = t.at from masse_tmp t where a.resource_id = t.application and a.action = 'OFFER_LETTER_SIGNED';\ncommit;\n")


def forget_sessions(people):
    """Efface les connexions faites par ce script et rend aux comptes leur dernière visite."""
    psql("auth_db", "begin;\ncreate temp table masse_tmp (id uuid, seen timestamptz);\ncopy masse_tmp from stdin;\n" + "".join(f"{p['id']}\t{p['seen'].isoformat()}\n" for p in people)
         + "\\.\ndelete from refresh_tokens r using masse_tmp t where r.account_id = t.id and r.user_agent like 'python-httpx%';\n"
           "update accounts a set last_activity_at = t.seen from masse_tmp t where a.id = t.id;\ncommit;\n")


# --------------------------------------------------------------------------- suppression

OWNERS = ("id", "candidate_id", "company_id", "job_id", "application_id", "account_id", "user_id", "author_id", "list_id", "alert_id", "event_id", "onboarding_id", "owner_id", "resource_id", "actor_id", "members", "referrer_id")


def remove():
    """Retire les lignes qui portent un identifiant de ce script ; les données des autres scripts et des vrais comptes restent."""
    for database in ("application_db", "job_db", "user_db", "ai_db", "dashboard_db", "auth_db"):
        columns = collections.defaultdict(list)
        for row in rows(database, "select table_name::text as entity, c.column_name::text as field from information_schema.columns c join information_schema.tables using (table_schema, table_name) "
                                  "where table_schema = 'public' and table_type = 'BASE TABLE' and udt_name = 'uuid'"):
            if row["field"] in OWNERS:
                columns[row["entity"]].append(row["field"])
        # Les clés étrangères relient des tables de la même base : le mode réplique évite d'avoir à les ordonner.
        script = ["begin;", "set local session_replication_role = replica;"]
        if database == "application_db":  # notifications envoyées par l'application au sujet d'une candidature du script
            script.append("delete from notifications where link ~ '[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-';")
        for table, names in columns.items():
            script.append(f"delete from {table} where " + " or ".join(f"substring({name}::text, 15, 1) = '5'" for name in names) + ";")
        psql(database, "\n".join([*script, "commit;"]) + "\n")
        print(f"  {database} : données du script retirées", flush=True)


# --------------------------------------------------------------------------- enchaînement

def loaded(database, table, column="id"):
    return bool(rows(database, f"select 1 as ok from {table} where substring({column}::text, 15, 1) = '5' limit 1"))


def anchor():
    """Date de référence : celle du premier chargement, retrouvée dans le compte de la première entreprise."""
    first = rows("auth_db", f"select created_at from accounts where id = '{uid('recruteur', 0, 0)}'")
    if first:
        return dt.datetime.fromisoformat(first[0]["created_at"]) + HISTORY_DAYS * DAY
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def demo_candidate(now):
    account = rows("auth_db", DEMO_CANDIDATE)
    if not account:
        return []
    key = account[0]["id"]
    profile = rows("user_db", f"select first_name, last_name, location, array(select skills from candidate_skills s where s.candidate_id = p.id order by position) as skills from candidate_profiles p where id = '{key}'")
    if not profile:
        return []
    found = profile[0]
    return [{"id": key, "email": account[0]["email"], "trade": "java", "years": 3, "created": now - 90 * DAY, "city": found["location"] or "Tunis", "name": f"{found['first_name']} {found['last_name']}",
             "cv": {"skills": [*found["skills"], "Java", "Spring Boot"]}}]


def main():
    started = time.time()
    if sys.argv[1:] == ["--supprimer"]:
        remove()
        return
    if sys.argv[1:] == ["--entretien"]:
        if not open_live_room():
            sys.exit("entretien de démonstration introuvable : lancez d'abord ce script sans option, après seed_demo.py")
        return
    if sys.argv[1:]:
        sys.exit(__doc__)
    wait_for_services()
    now, names = anchor(), Names()
    print("préparation des données", flush=True)
    companies = make_companies(now, names)
    jobs = make_jobs(now, companies)
    candidates = make_candidates(now, names, collections.Counter(job["trade"] for job in jobs))
    for person in candidates:
        person["pdf"] = cv_pdf(person)
    known, demo = existing_jobs(now), demo_candidate(now)
    jobs += live_coding_jobs(now, known)
    applications = make_applications(now, jobs + known, candidates)
    extra = live_coding_applications(now, [j for j in jobs if j.get("live")], demo)
    print(f"calcul de {len(applications)} scores par les règles du service IA (aucun appel payant)", flush=True)
    scores = ask_ai({"step": "score", "pairs": [(a["person"]["id"], a["job"]["id"]) for a in applications + extra],
                     "candidates": [{"id": p["id"], "sha": hashlib.sha256(p["pdf"]).hexdigest(), "parsedAt": p["created"], "cv": p["cv"], "skills": p["skills"], "languages": p["languages"]} for p in candidates],
                     "jobs": [{"id": j["id"], "title": j["title"], "description": j["description"], "skills": j["skills"], "languages": j["languages"], "minEducation": j["education"], "analyzedAt": j["published"],
                               "facts": {"contractType": j["contract"], "workMode": j["mode"], "location": j["location"], "salaryMin": j["pay"][0], "salaryMax": j["pay"][1]}} for j in jobs if j["status"] != "DRAFT"]})
    for application, score in zip(applications + extra, scores, strict=True):
        application["score"] = score
    applications = progress(now, applications) + extra
    setups, found = first_interviews(applications, jobs, now)
    topics = [[{"criterion": q["criterion"], "turns": [{"question": e["text"], "answer": e["answer"], "followUp": e["followUp"]} for e in item["exchanges"] if e["question"] == rank]} for rank, q in enumerate(INTERVIEW_QUESTIONS)]
              for item in found if item["status"] == "COMPLETED" and item["ai"]]
    notes = ask_ai({"step": "interviews", "interviews": topics, "practices": practices(applications, now),
                    "answers": [[a[0].replace("{mission}", "améliorer le suivi des demandes") for a in tx.ANSWERS], [a[1] for a in tx.ANSWERS]]})

    auth, users, jobs_db, main_db, audit = (Load(name) for name in ("auth_db", "user_db", "job_db", "application_db", "dashboard_db"))
    load_people(auth, users, companies, candidates, now)
    load_jobs(jobs_db, jobs, now)
    load_applications(main_db, audit, applications, jobs, now)
    recruiters = {m["id"]: f"{m['first']} {m['last']}" for c in companies for m in c["team"]}
    if known:
        recruiters |= {r["id"]: r["name"] for r in rows("user_db", f"select id, first_name || ' ' || last_name as name from recruiter_profiles where id in ({quoted({j['author']['id'] for j in known})})")}
    to_sign = load_offers(main_db, audit, applications, recruiters, now)
    load_first_interviews(main_db, setups, found, notes, now)
    load_life(users, jobs_db, main_db, audit, companies, candidates, jobs, applications, now)
    load_tracker(main_db, candidates, demo, now)
    if known:  # une offre créée aujourd'hui ne peut pas avoir reçu de candidature la semaine dernière
        first = {}
        for application in applications:
            if application["job"].get("existing"):
                first[application["job"]["id"]] = min(first.get(application["job"]["id"], now), application["job"]["published"])
        jobs_db.sql += [f"update jobs set published_at = '{at.isoformat()}', updated_at = now() where id = '{key}' and published_at > '{at.isoformat()}';" for key, at in first.items()]
    print("écriture dans PostgreSQL", flush=True)
    for load, table in ((auth, "accounts"), (users, "candidate_profiles"), (jobs_db, "jobs"), (main_db, "applications"), (audit, "audit_log_entries")):
        if loaded(load.database, table):
            print(f"  {load.database} : déjà remplie, laissée telle quelle", flush=True)
        else:
            load.write()
    upload_cvs(candidates)
    sign_offers(to_sign, now)
    forget_sessions(candidates)

    states = collections.Counter(a["status"] for a in applications)
    print(f"\n{len(companies)} entreprises, {len(recruiters)} recruteurs, {len(jobs)} offres (dont {sum(j['status'] == 'PUBLISHED' for j in jobs)} en ligne), {len(candidates)} candidats, "
          f"{len(applications)} candidatures ({states['ACCEPTED']} embauches, {states['INTERVIEW']} en entretien), {len(found)} premiers entretiens, {len(to_sign)} propositions signées, en {round(time.time() - started)} s")
    print("Mot de passe de tous les comptes : celui de seed_demo.py, rappelé en tête de ce script")
    print(f"  recruteuse ou recruteur : {companies[4]['team'][0]['email']} ({companies[4]['name']}), {companies[7]['team'][0]['email']} ({companies[7]['name']})")
    active = collections.Counter(a["person"]["email"] for a in applications if (now - a["applied"]).days < 60)
    print(f"  candidate ou candidat : {', '.join(email for email, _ in active.most_common(2))}")
    open_live_room()


if __name__ == "__main__":
    main()
