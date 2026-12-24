"""Jeu de données de démonstration : entreprises, offres, candidats avec CV PDF, candidatures.

Passe uniquement par l'API du gateway (les CV sont analysés par le service IA, comme en usage réel).
Rejouable : un compte, une entreprise ou une offre déjà présents est réutilisé, pas dupliqué.

    pip install -r e2e/requirements.txt
    python backend/seed/seed_demo.py                 # gateway sur http://localhost:8080
    GATEWAY=http://localhost:8080 python backend/seed/seed_demo.py

Tous les comptes ont le mot de passe `Motdepasse123`.
Les adresses sont vérifiées (BE-AUTH-08) avec le lien reçu dans MailHog (http://localhost:8025, variable MAILHOG_URL),
démarré par docker compose ; sans MailHog, lancer la stack avec EMAIL_VERIFICATION_REQUIRED=false.
Le script attend que les services soient démarrés. La limite de connexions (10 par 5 minutes) est remise à zéro dans le Redis de
docker compose quand elle est atteinte (REDIS_CONTAINER= pour ne pas y toucher : il faut alors plus de 20 minutes).
"""

import datetime as dt
import io
import os
import random
import subprocess
import sys
import time

import httpx
from PIL import Image, ImageDraw  # installé avec reportlab
from reportlab.pdfgen import canvas

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "e2e"))
import mailhog  # noqa: E402  (backend/e2e/mailhog.py)

GW = os.environ.get("GATEWAY", "http://localhost:8080") + "/api/v1"
ADMIN = (os.environ.get("ADMIN_EMAIL", "admin@smartrecruit.local"), os.environ.get("ADMIN_PASSWORD", "Admin-Dev-2026!"))
PASSWORD = "Motdepasse123"
LOCAL = httpx.URL(GW).host in ("localhost", "127.0.0.1")
REDIS_CONTAINER = os.environ.get("REDIS_CONTAINER", "smartrecruit-redis-1" if LOCAL else "")
rng = random.Random(42)
http = httpx.Client(timeout=60)


def reset_rate_limit():
    """Oublie les connexions déjà comptées par le gateway ; False si le Redis de docker compose n'est pas accessible."""
    if not REDIS_CONTAINER:
        return False
    script = 'export REDISCLI_AUTH="$REDIS_PASSWORD"; redis-cli --scan --pattern "rate-limit:*" | xargs -r redis-cli del'
    try:
        return subprocess.run(["docker", "exec", REDIS_CONTAINER, "sh", "-c", script], capture_output=True, timeout=20).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def call(method, path, **kwargs):
    """Requête avec reprise si le limiteur de débit du gateway répond 429."""
    for attempt in range(8):
        response = http.request(method, f"{GW}{path}", **kwargs)
        if response.status_code != 429:
            return response
        if attempt < 4 and reset_rate_limit():
            continue
        delay = int(response.headers.get("Retry-After", "5"))
        print(f"  limite de connexions atteinte, reprise dans {delay} s", flush=True)
        time.sleep(delay)
    return response


def wait_for_services(timeout=240):
    """Attend que chaque service réponde : juste après « docker compose up », le gateway est prêt avant les autres."""
    nothing = "00000000-0000-0000-0000-000000000000"
    probes = {"user-service": f"/users/companies/{nothing}", "job-service": f"/jobs/{nothing}", "application-service": "/notifications",
              "dashboard-service": "/support/faq", "ai-service": f"/ai/cv-parsing/candidates/{nothing}"}
    deadline, announced = time.time() + timeout, False
    while True:
        try:
            token = call("POST", "/auth/login", json={"email": ADMIN[0], "password": ADMIN[1]})
            headers = {"Authorization": "Bearer " + token.json()["accessToken"]} if token.status_code == 200 else {}
            missing = ["auth-service"] if token.status_code >= 500 else [
                name for name, path in probes.items() if call("GET", path, headers=headers).status_code >= 500]
        except httpx.TransportError:
            missing = ["api-gateway"]
        if not missing:
            return
        if time.time() > deadline:
            sys.exit(f"toujours sans réponse après {timeout} s : {', '.join(missing)}. Voir « docker compose ps -a » et « docker compose logs {missing[0]} » ; "
                     "un service qui s'arrête au démarrage vient souvent d'une base créée par une ancienne version (« docker compose down -v » l'efface).")
        if not announced:
            print(f"attente du démarrage de : {', '.join(missing)}", flush=True)
            announced = True
        time.sleep(3)


def login(email, password=PASSWORD):
    response = call("POST", "/auth/login", json={"email": email, "password": password})
    return {"Authorization": "Bearer " + response.json()["accessToken"]} if response.status_code == 200 else None


def verify_email(email, headers):
    """BE-AUTH-08 : ouvre le lien de vérification reçu dans MailHog ; s'il n'est plus valable, en redemande un."""
    if not mailhog.available():
        sys.exit(f"vérification de {email} impossible : MailHog injoignable ({mailhog.MAILHOG}). "
                 "Démarrer la stack avec docker compose, ou avec EMAIL_VERIFICATION_REQUIRED=false.")
    message = mailhog.wait_for(email, mailhog.VERIFY_SUBJECT, timeout=15)
    for _ in range(2):
        token = mailhog.token_in(message, "verify-email")
        if token and call("POST", "/auth/verify-email", json={"token": token}).status_code == 204:
            return
        received = mailhog.count(email, mailhog.VERIFY_SUBJECT)
        call("POST", "/auth/verify-email/resend", headers=headers, json={})
        message = mailhog.wait_for(email, mailhog.VERIFY_SUBJECT, newer_than=received)
    sys.exit(f"vérification de {email} impossible : aucun lien valable reçu dans MailHog.")


def account(email, role):
    """Crée le compte (ou le retrouve), vérifie son adresse et renvoie ses en-têtes d'authentification."""
    response = call("POST", "/auth/register", json={"email": email, "password": PASSWORD, "role": role})
    if response.status_code not in (201, 409):
        sys.exit(f"inscription de {email} refusée : {response.status_code} {response.text[:200]}")
    headers = login(email)
    if headers is None:
        sys.exit(f"connexion de {email} impossible")
    if call("GET", "/auth/me", headers=headers).json().get("emailVerified") is False:
        verify_email(email, headers)
        headers = login(email)  # nouveau jeton : emailVerified=true
    return headers


# --------------------------------------------------------------------------- entreprises et offres

COMPANIES = [
    {"email": "recruteur@smartrecruit.test", "name": "Acme Tech", "sector": "Édition de logiciels",
     "description": "Éditeur de solutions de gestion pour PME, équipes produit à Tunis et Sfax.",
     "benefits": ["Mutuelle", "Tickets restaurant", "Télétravail", "Horaires flexibles", "Formation"]},
    {"email": "recruteur2@smartrecruit.test", "name": "Medina Systems", "sector": "Services numériques",
     "description": "Société de conseil et d'intégration, projets bancaires et télécoms.",
     "benefits": ["Mutuelle", "Transport", "Prime annuelle", "Formation"]},
    {"email": "recruteur3@smartrecruit.test", "name": "Carthage Digital", "sector": "Agence web et mobile",
     "description": "Agence qui conçoit des sites, applications mobiles et plateformes e-commerce.",
     "benefits": ["Tickets restaurant", "Horaires flexibles", "Télétravail", "Salle de sport"]},
    {"email": "recruteur4@smartrecruit.test", "name": "Sahara Analytics", "sector": "Données et IA",
     "description": "Cabinet spécialisé en ingénierie de données, tableaux de bord et modèles prédictifs.",
     "benefits": ["Mutuelle", "Télétravail", "Congés supplémentaires", "Formation"]},
    {"email": "recruteur5@smartrecruit.test", "name": "Zitouna Cloud", "sector": "Infrastructure et cloud",
     "description": "Hébergement, automatisation et supervision pour des clients publics et privés.",
     "benefits": ["Mutuelle", "Transport", "Prime annuelle", "Crèche"]},
]


# BE-COMP-11 à 16 : (slogan, couleur, effectif, année, valeurs, technologies, sites, témoignage), dans l'ordre de COMPANIES
COMPANY_PAGES = [
    ("La gestion simple, pour les PME qui avancent.", "#1a73e8", "51-200", 2011, ["Écouter avant de coder", "Livrer petit et souvent"],
     ["java", "spring boot", "react", "postgresql", "docker"], [("Siège", "12 rue du Lac Léman", "Tunis"), ("Agence", "Route de Tunis, km 4", "Sfax")],
     ("Ines", "Développeuse backend", "On met en production chaque semaine, et chaque revue m'apprend quelque chose.")),
    ("Des projets solides, des équipes qui restent.", "#8a4b08", "201-1000", 2004, ["Tenir ses engagements", "Transmettre"],
     ["java", "kafka", "kubernetes", "angular", "oracle"], [("Siège", "Avenue Habib Bourguiba, 45", "Tunis")],
     ("Mehdi", "Architecte", "Chaque débutant a un référent pendant un an : c'est ce qui m'a fait rester.")),
    ("Des interfaces que l'on a envie d'utiliser.", "#c2185b", "11-50", 2016, ["Soigner les détails", "Dire non quand il le faut"],
     ["php", "laravel", "flutter", "javascript"], [("Studio", "Rue de Marseille, 8", "Sousse")],
     ("Yasmine", "Designer", "Les designers et les développeurs partagent la même table, et les mêmes objectifs.")),
    ("Faire parler les données, sans jargon.", "#f2a900", "11-50", 2018, ["Expliquer ses résultats", "Rester curieux"],
     ["python", "spark", "postgresql", "docker"], [("Siège", "Technopole El Ghazala", "Ariana")],
     ("Walid", "Data engineer", "On prend le temps de comprendre le métier du client avant d'ouvrir un notebook.")),
    ("Votre infrastructure, surveillée jour et nuit.", "#00796b", "51-200", 2013, ["Automatiser", "Prévenir plutôt que réparer"],
     ["linux", "docker", "kubernetes", "terraform"], [("Centre de données", "Zone industrielle Charguia 2", "Tunis")],
     ("Amal", "Ingénieure SRE", "Les astreintes sont rares, payées, et chaque incident donne une amélioration.")),
]


def company_extras(spec):
    """BE-COMP-11 à 16 : avantages, bannière (photo libre de picsum.photos, toujours la même pour un nom donné) et page entreprise."""
    slug = spec["name"].lower().replace(" ", "-")
    tagline, color, size, year, values, technologies, _, (name, job_title, text) = COMPANY_PAGES[COMPANIES.index(spec)]
    return {"benefits": spec["benefits"], "bannerUrl": f"https://picsum.photos/seed/{slug}/1200/320", "tagline": tagline,
            "brandColor": color, "size": size, "foundedYear": year, "website": f"https://{slug}.example.com",
            "socialLinks": {"linkedin": f"https://www.linkedin.com/company/{slug}"}, "values": values,
            "testimonials": [{"name": name, "jobTitle": job_title, "text": text}], "technologies": technologies}


def seed_company_sites(spec, company, headers):
    """BE-COMP-13 : sites, une seule fois."""
    if not company.get("sites"):
        for name, address, city in COMPANY_PAGES[COMPANIES.index(spec)][6]:
            call("POST", f"/users/companies/{company['id']}/sites", headers=headers, json={"name": name, "address": address, "city": city})


# (entreprise, titre, contrat, ville, niveau, compétences, description)
JOBS = [
    (0, "Développeur Java Backend", "CDI", "Tunis", "INTERMEDIATE", ["Java", "Spring Boot", "PostgreSQL", "Docker"],
     "Vous concevez des microservices Spring Boot et des API REST pour notre ERP. Environnement : Java, Spring Boot, PostgreSQL, Docker, Git. 3 ans d'expérience minimum."),
    (0, "Développeur React Frontend", "CDD", "Sfax", "INTERMEDIATE", ["React", "TypeScript", "CSS", "Git"],
     "Vous construisez l'interface de notre application web avec React et TypeScript, en lien avec les designers. Tests avec Jest. 2 ans d'expérience."),
    (0, "Ingénieur DevOps", "CDI", "Tunis", "SENIOR", ["Docker", "Kubernetes", "CI/CD", "Linux", "Terraform"],
     "Vous industrialisez nos déploiements : pipelines CI/CD, conteneurs Docker, clusters Kubernetes, infrastructure avec Terraform sur Linux. 5 ans d'expérience requis."),
    (0, "Stage PFE – Développement Full Stack", "STAGE", "Tunis", "JUNIOR", ["JavaScript", "Node.js", "React", "MongoDB"],
     "Stage de fin d'études de 6 mois : développement d'un module de reporting avec Node.js, React et MongoDB. Profil débutant accepté."),
    (0, "Testeur QA automatisation", "CDI", "Ariana", "INTERMEDIATE", ["Selenium", "Cypress", "Jira", "Postman"],
     "Vous automatisez les tests de non-régression avec Selenium et Cypress, rédigez les plans de test dans Jira et validez les API avec Postman. 3 ans d'expérience."),
    (1, "Architecte Java / Microservices", "CDI", "Tunis", "LEAD", ["Java", "Spring Boot", "Microservices", "Kafka", "Kubernetes"],
     "Vous encadrez une équipe de 6 développeurs et définissez l'architecture microservices de nos plateformes bancaires : Java, Spring Boot, Kafka, Kubernetes. 8 ans d'expérience."),
    (1, "Développeur .NET", "CDI", "Sousse", "INTERMEDIATE", [".NET", "C#", "SQL Server", "Azure"],
     "Développement d'applications métier en C# et .NET sur SQL Server, déployées sur Azure. 3 ans d'expérience en environnement Agile et Scrum."),
    (1, "Consultant Oracle / PL-SQL", "CDI", "Tunis", "SENIOR", ["Oracle", "PL/SQL", "SQL", "Linux"],
     "Vous optimisez et faites évoluer des bases Oracle de production, écrivez des procédures PL/SQL et assurez le support N3. 6 ans d'expérience."),
    (1, "Développeur Angular", "CDD", "Tunis", "INTERMEDIATE", ["Angular", "TypeScript", "REST", "Git"],
     "Intégration d'interfaces Angular consommant des API REST pour un client télécoms. 2 ans d'expérience, TypeScript indispensable."),
    (1, "Alternance – Développeur Java", "ALTERNANCE", "Tunis", "JUNIOR", ["Java", "Spring Boot", "SQL", "Git"],
     "Alternance de 12 mois : participation au développement d'une application Spring Boot, avec tutorat par un développeur senior. Profil débutant."),
    (2, "Développeur Laravel / PHP", "CDI", "Sousse", "INTERMEDIATE", ["PHP", "Laravel", "MySQL", "JavaScript"],
     "Vous développez des plateformes e-commerce en PHP et Laravel avec MySQL. 3 ans d'expérience, bonne connaissance de JavaScript."),
    (2, "Développeur Mobile Flutter", "CDI", "Monastir", "INTERMEDIATE", ["Flutter", "Android", "REST", "Git"],
     "Vous créez des applications mobiles Flutter pour Android et iOS qui consomment des API REST. 2 ans d'expérience."),
    (2, "UI Designer / Intégrateur", "FREELANCE", "Nabeul", "INTERMEDIATE", ["Figma", "HTML", "CSS", "JavaScript"],
     "Mission freelance de 4 mois : maquettes Figma puis intégration HTML, CSS et JavaScript d'un site vitrine. 3 ans d'expérience."),
    (2, "Développeur WordPress / PHP", "CDD", "Bizerte", "JUNIOR", ["PHP", "MySQL", "HTML", "CSS"],
     "Création et maintenance de sites WordPress sur mesure en PHP, MySQL, HTML et CSS. Débutant accepté, 1 an d'expérience apprécié."),
    (2, "Lead Developer Node.js", "CDI", "Tunis", "LEAD", ["Node.js", "TypeScript", "MongoDB", "AWS", "Docker"],
     "Vous pilotez l'équipe back-end : API Node.js et TypeScript, MongoDB, déploiements Docker sur AWS. Rôle de référent technique, 8 ans d'expérience."),
    (3, "Data Engineer", "CDI", "Tunis", "SENIOR", ["Python", "Spark", "SQL", "Kafka", "Airflow"],
     "Vous construisez les pipelines de données (Python, Spark, Kafka) qui alimentent nos tableaux de bord. 5 ans d'expérience en ingénierie de données."),
    (3, "Data Analyst", "CDI", "Tunis", "INTERMEDIATE", ["SQL", "Power BI", "Python", "Pandas"],
     "Analyse de données métier, requêtes SQL, tableaux de bord Power BI et scripts Python avec Pandas. 3 ans d'expérience."),
    (3, "Data Scientist Junior", "CDD", "Sfax", "JUNIOR", ["Python", "Machine Learning", "Pandas", "NumPy"],
     "Vous prototypez des modèles de Machine Learning avec Python, Pandas et NumPy. Jeune diplômé ou 1 an d'expérience."),
    (3, "Ingénieur MLOps", "CDI", "Tunis", "SENIOR", ["Python", "Docker", "Kubernetes", "TensorFlow", "CI/CD"],
     "Industrialisation des modèles : conteneurs Docker, Kubernetes, pipelines CI/CD, TensorFlow en production. 5 ans d'expérience."),
    (3, "Stage – BI & Reporting", "STAGE", "Ariana", "JUNIOR", ["SQL", "Power BI", "Excel"],
     "Stage de 4 mois : modélisation de données SQL et tableaux de bord Power BI pour un client industriel. Profil débutant."),
    (4, "Administrateur Systèmes Linux", "CDI", "Tunis", "INTERMEDIATE", ["Linux", "Bash", "Ansible", "Nginx"],
     "Administration de serveurs Linux, scripts Bash, automatisation avec Ansible, exploitation de Nginx. 3 ans d'expérience."),
    (4, "Ingénieur Cloud AWS", "CDI", "Tunis", "SENIOR", ["AWS", "Terraform", "Kubernetes", "Linux", "Docker"],
     "Architecture et exploitation de plateformes AWS avec Terraform et Kubernetes. 5 ans d'expérience, certification AWS appréciée."),
    (4, "Ingénieur Cybersécurité", "CDI", "Tunis", "SENIOR", ["Cybersécurité", "Linux", "Python", "OAuth2"],
     "Audit de sécurité, durcissement des systèmes Linux, scripts Python et intégration OAuth2 pour nos clients. 5 ans d'expérience."),
    (4, "Technicien Supervision", "CDD", "Sousse", "JUNIOR", ["Linux", "Prometheus", "Grafana"],
     "Mise en place de la supervision avec Prometheus et Grafana sur serveurs Linux. Jeune diplômé accepté."),
    (4, "Développeur Go Backend", "CDI", "Tunis", "INTERMEDIATE", ["Go", "PostgreSQL", "Docker", "REST"],
     "Développement d'outils d'infrastructure en Go, API REST, PostgreSQL et Docker. 3 ans d'expérience."),
]

# --------------------------------------------------------------------------- candidats

# (prénom, nom, ville, titre, compétences, [(poste, entreprise, début AAAA-MM, fin|None, mission)], [(diplôme, école, année)], langues)
CANDIDATES = [
    ("Sami", "Ben Ali", "Tunis", "Ingénieur logiciel Java", ["Java", "Spring Boot", "PostgreSQL", "Docker", "Git", "REST"],
     [("Backend Developer", "Acme Tech", "2022-01", None, "Développement de microservices Spring Boot et API REST"),
      ("Stagiaire Java", "Beta Soft", "2021-06", "2021-09", "Développement d'un module de facturation Java")],
     [("Master Génie Logiciel", "ESPRIT", 2021), ("Licence Informatique", "ISI", 2019)], ["Français", "Anglais"]),
    ("Yasmine", "Trabelsi", "Sfax", "Développeuse front-end", ["React", "TypeScript", "JavaScript", "CSS", "HTML", "Git", "Jest"],
     [("Développeuse Front-end", "Carthage Digital", "2021-03", None, "Interfaces React et TypeScript pour des sites e-commerce"),
      ("Intégratrice web", "Pixel Studio", "2019-09", "2021-02", "Intégration HTML, CSS et JavaScript de maquettes Figma")],
     [("Licence Informatique", "ISET Sfax", 2019)], ["Français", "Anglais", "Arabe"]),
    ("Mehdi", "Jebali", "Tunis", "Ingénieur DevOps", ["Docker", "Kubernetes", "CI/CD", "Linux", "Terraform", "Jenkins", "AWS"],
     [("Ingénieur DevOps", "Zitouna Cloud", "2019-02", None, "Pipelines CI/CD Jenkins, clusters Kubernetes et infrastructure Terraform sur AWS"),
      ("Administrateur Linux", "Telnet", "2016-09", "2019-01", "Administration de serveurs Linux et scripts Bash")],
     [("Diplôme d'ingénieur en informatique", "INSAT", 2016)], ["Français", "Anglais"]),
    ("Ines", "Gharbi", "Tunis", "Data engineer", ["Python", "Spark", "SQL", "Kafka", "Airflow", "Pandas", "Docker"],
     [("Data Engineer", "Sahara Analytics", "2020-05", None, "Pipelines Python et Spark, ingestion Kafka vers l'entrepôt de données"),
      ("Ingénieure BI", "Medina Systems", "2018-01", "2020-04", "Requêtes SQL et tableaux de bord Power BI")],
     [("Master Data Science", "ENIT", 2017)], ["Français", "Anglais"]),
    ("Amine", "Khelifi", "Sousse", "Développeur PHP Laravel", ["PHP", "Laravel", "MySQL", "JavaScript", "HTML", "CSS", "Git"],
     [("Développeur PHP", "Carthage Digital", "2020-10", None, "Plateformes e-commerce en PHP et Laravel avec MySQL"),
      ("Développeur WordPress", "Webline", "2019-01", "2020-09", "Sites WordPress sur mesure en PHP")],
     [("Licence Informatique", "ISSAT Sousse", 2018)], ["Français", "Arabe"]),
    ("Rania", "Mansouri", "Tunis", "Développeuse mobile", ["Flutter", "Android", "Kotlin", "REST", "Git", "Figma"],
     [("Développeuse Mobile", "Carthage Digital", "2021-09", None, "Applications Flutter pour Android et iOS consommant des API REST"),
      ("Développeuse Android", "Appwork", "2020-01", "2021-08", "Application Android en Kotlin")],
     [("Master Génie Logiciel", "ESPRIT", 2019)], ["Français", "Anglais"]),
    ("Karim", "Chaabane", "Tunis", "Architecte logiciel", ["Java", "Spring Boot", "Microservices", "Kafka", "Kubernetes", "AWS", "Docker", "Oracle"],
     [("Architecte logiciel", "Medina Systems", "2017-03", None, "Encadrement d'une équipe de 6 développeurs, architecture microservices Java et Kafka"),
      ("Développeur Java senior", "Banque de Tunisie", "2012-09", "2017-02", "Applications bancaires Java et Oracle")],
     [("Diplôme d'ingénieur en informatique", "ENSI", 2012)], ["Français", "Anglais", "Allemand"]),
    ("Salma", "Ben Youssef", "Ariana", "Testeuse QA", ["Selenium", "Cypress", "Jira", "Postman", "JUnit", "Agile"],
     [("Ingénieure QA", "Acme Tech", "2020-02", None, "Automatisation des tests avec Selenium et Cypress, plans de test Jira"),
      ("Testeuse junior", "Vermeg", "2018-09", "2020-01", "Tests manuels et API avec Postman")],
     [("Licence Informatique", "ISI", 2018)], ["Français", "Anglais"]),
    ("Walid", "Haddad", "Monastir", "Étudiant ingénieur", ["JavaScript", "Node.js", "React", "MongoDB", "Git"],
     [("Stagiaire développeur web", "Webline", "2025-07", "2025-09", "Développement d'une application React avec une API Node.js")],
     [("Cycle ingénieur informatique", "ENIM", 2026)], ["Français", "Anglais", "Arabe"]),
    ("Nour", "Zouari", "Tunis", "Data analyst", ["SQL", "Power BI", "Python", "Pandas", "Excel"],
     [("Data Analyst", "Sahara Analytics", "2021-06", None, "Tableaux de bord Power BI et analyses SQL pour des clients industriels"),
      ("Stagiaire BI", "Medina Systems", "2021-01", "2021-05", "Modélisation de données SQL")],
     [("Master Business Intelligence", "IHEC Carthage", 2021)], ["Français", "Anglais"]),
    ("Hatem", "Bouzid", "Tunis", "Développeur .NET", [".NET", "C#", "SQL Server", "Azure", "Scrum", "Git"],
     [("Développeur .NET", "Medina Systems", "2019-04", None, "Applications métier C# et .NET sur SQL Server, déploiement Azure"),
      ("Développeur C#", "Soft Engineering", "2017-10", "2019-03", "Applications desktop C#")],
     [("Licence Informatique", "ISG Tunis", 2017)], ["Français", "Anglais"]),
    ("Emna", "Dridi", "Sfax", "Développeuse Angular", ["Angular", "TypeScript", "JavaScript", "REST", "Git", "Sass"],
     [("Développeuse Angular", "Medina Systems", "2022-02", None, "Interfaces Angular consommant des API REST pour un client télécoms")],
     [("Licence Informatique", "FSEGS Sfax", 2021)], ["Français", "Anglais"]),
    ("Oussama", "Lakhal", "Tunis", "Administrateur systèmes", ["Linux", "Bash", "Ansible", "Nginx", "Prometheus", "Grafana", "Docker"],
     [("Administrateur systèmes", "Zitouna Cloud", "2021-01", None, "Exploitation Linux, automatisation Ansible, supervision Prometheus et Grafana"),
      ("Technicien support", "Tunisie Telecom", "2018-10", "2020-12", "Support N2 et administration Linux")],
     [("Licence Réseaux", "ISET Com", 2018)], ["Français", "Anglais", "Arabe"]),
    ("Aya", "Ferchichi", "Tunis", "Jeune diplômée Python", ["Python", "Machine Learning", "Pandas", "NumPy", "SQL", "TensorFlow"],
     [("Stagiaire Data Science", "Sahara Analytics", "2025-02", "2025-07", "Modèle de prédiction avec Python, Pandas et NumPy")],
     [("Master Data Science", "ESPRIT", 2025)], ["Français", "Anglais"]),
    ("Fares", "Marzouki", "Tunis", "Développeur Node.js senior", ["Node.js", "TypeScript", "MongoDB", "AWS", "Docker", "REST", "GraphQL", "Redis"],
     [("Lead Developer Node.js", "Zitouna Cloud", "2018-06", None, "Encadrement de l'équipe back-end, API Node.js et TypeScript déployées sur AWS"),
      ("Développeur Node.js", "Carthage Digital", "2014-09", "2018-05", "API Node.js et MongoDB")],
     [("Diplôme d'ingénieur en informatique", "INSAT", 2014)], ["Français", "Anglais"]),
    ("Chaima", "Rekik", "Bizerte", "Développeuse web", ["PHP", "MySQL", "HTML", "CSS", "JavaScript", "WordPress"],
     [("Développeuse web", "Webline", "2024-09", None, "Sites WordPress sur mesure en PHP et MySQL")],
     [("Licence Informatique", "ISSAT Mateur", 2024)], ["Français", "Arabe"]),
    ("Bilel", "Saidi", "Tunis", "Développeur Go", ["Go", "PostgreSQL", "Docker", "REST", "Linux", "Git"],
     [("Développeur Go", "Zitouna Cloud", "2021-11", None, "Outils d'infrastructure en Go, API REST et PostgreSQL"),
      ("Développeur backend", "Appwork", "2019-09", "2021-10", "API Python et PostgreSQL")],
     [("Master Génie Logiciel", "ESPRIT", 2019)], ["Français", "Anglais"]),
    ("Lamia", "Ben Salah", "Tunis", "Ingénieure cybersécurité", ["Cybersécurité", "Linux", "Python", "OAuth2", "Docker", "Bash"],
     [("Ingénieure cybersécurité", "Medina Systems", "2019-09", None, "Audits de sécurité, durcissement Linux et intégration OAuth2"),
      ("Analyste SOC", "Tunisie Telecom", "2017-02", "2019-08", "Supervision de la sécurité et réponse aux incidents")],
     [("Diplôme d'ingénieur en télécommunications", "SUP'COM", 2017)], ["Français", "Anglais"]),
    ("Taher", "Slimani", "Sousse", "Consultant Oracle", ["Oracle", "PL/SQL", "SQL", "Linux", "Java"],
     [("Consultant Oracle", "Medina Systems", "2016-03", None, "Optimisation de bases Oracle et procédures PL/SQL en production"),
      ("Développeur PL/SQL", "Poulina", "2013-10", "2016-02", "Procédures PL/SQL pour l'ERP interne")],
     [("Licence Informatique", "ISIMS", 2013)], ["Français", "Anglais"]),
]


# Comptes de démonstration faciles à retenir (les autres sont prenom.nom@smartrecruit.test).
DEMO_EMAILS = {("Sami", "Ben Ali"): "candidat@smartrecruit.test"}


def month_label(value):
    year, month = value.split("-")
    names = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
    return f"{names[int(month) - 1].capitalize()} {year}"


def cv_pdf(first, last, city, title, skills, experiences, education, languages) -> bytes:
    slug = f"{first}.{last}".lower().replace(" ", "")  # adresse du CV, indépendante du compte
    lines = [f"{first} {last}", f"{title} - {city}", f"{slug}@smartrecruit.test", "",
             "Compétences", f"Techniques : {', '.join(skills)}", "", "Expérience professionnelle"]
    for role, company, start, end, mission in experiences:
        lines += [f"{role} - {company}", f"{month_label(start)} - {month_label(end) if end else 'Présent'}", f"- {mission}"]
    lines += ["", "Formation"] + [f"{degree} - {school}, {year}" for degree, school, year in education]
    lines += ["", "Langues", ", ".join(languages)]
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer)
    y = 800
    for line in lines:
        pdf.setFont("Helvetica-Bold" if line in ("Compétences", "Expérience professionnelle", "Formation", "Langues") else "Helvetica", 11)
        pdf.drawString(60, y, line)
        y -= 20
    pdf.save()
    return buffer.getvalue()


# Fourchettes de salaire brut mensuel (TND) par niveau ; les stages sont indemnisés.
SALARIES = {"JUNIOR": (1200, 1800), "INTERMEDIATE": (2000, 3200), "SENIOR": (3500, 5000), "LEAD": (5200, 7500)}


def job_skills(skills):
    """BE-JOB-18 : la première compétence pèse le plus ; sur une longue liste, la dernière n'est que souhaitée."""
    return [{"name": s, "mandatory": len(skills) < 4 or i < len(skills) - 1, "weight": 5 if i == 0 else 3}
            for i, s in enumerate(skills)]


def job_extras(title, contract, level):
    """Champs EXT-JOB-01 déterministes par offre : mode de travail, salaire, date limite, postes."""
    r = random.Random(title)
    low, high = (400, 700) if contract == "STAGE" else SALARIES[level]
    salary_min = r.randrange(low, high, 100)
    with_salary = r.random() < 0.8
    deadline = None
    if r.random() < 0.6:
        # Quelques offres arrivent à échéance dans la semaine (indicateur « bientôt clôturées »).
        days = r.randint(2, 6) if r.random() < 0.3 else r.randint(10, 60)
        deadline = (dt.datetime.now(dt.timezone.utc).date() + dt.timedelta(days=days)).isoformat()
    return {
        "workMode": r.choices(["ON_SITE", "HYBRID", "REMOTE"], weights=[5, 4, 2])[0],
        "salaryMin": salary_min if with_salary else None,
        "salaryMax": salary_min + r.randrange(300, 1200, 100) if with_salary else None,
        "applicationDeadline": deadline,
        "positions": r.choices([1, 2, 3], weights=[6, 3, 1])[0],
    }


# BE-JOB-22 : mots-clés par offre ; la catégorie est IT, sauf celles de CATEGORIES et de Sahara Analytics (DATA).
CATEGORIES = {"UI Designer / Intégrateur": "DESIGN"}
TAGS = {
    "Développeur Java Backend": ["Backend", "API", "ERP"], "Développeur React Frontend": ["Frontend", "Web"],
    "Ingénieur DevOps": ["DevOps", "Cloud", "Automatisation"], "Stage PFE – Développement Full Stack": ["PFE", "Full stack", "Web"],
    "Testeur QA automatisation": ["Qualité", "Tests"], "Architecte Java / Microservices": ["Architecture", "Banque", "Management"],
    "Développeur .NET": ["Backend", "Microsoft"], "Consultant Oracle / PL-SQL": ["Base de données", "Support N3"],
    "Développeur Angular": ["Frontend", "Télécoms"], "Alternance – Développeur Java": ["Backend", "Alternance"],
    "Développeur Laravel / PHP": ["E-commerce", "Web"], "Développeur Mobile Flutter": ["Mobile", "iOS", "Android"],
    "UI Designer / Intégrateur": ["UI", "Maquettes", "Web"], "Développeur WordPress / PHP": ["Web", "CMS"],
    "Lead Developer Node.js": ["Backend", "Management", "Cloud"], "Data Engineer": ["Big Data", "ETL"],
    "Data Analyst": ["BI", "Tableaux de bord"], "Data Scientist Junior": ["IA", "Machine Learning"],
    "Ingénieur MLOps": ["IA", "DevOps"], "Stage – BI & Reporting": ["PFE", "BI"],
    "Administrateur Systèmes Linux": ["Infrastructure", "Automatisation"], "Ingénieur Cloud AWS": ["Cloud", "Infrastructure"],
    "Ingénieur Cybersécurité": ["Sécurité", "Audit"], "Technicien Supervision": ["Infrastructure", "Monitoring"],
    "Développeur Go Backend": ["Backend", "API"],
}
DURATIONS = {"Stage PFE – Développement Full Stack": 6, "Alternance – Développeur Java": 12, "Stage – BI & Reporting": 4}  # mois
ENGLISH = {"JUNIOR": "B1", "INTERMEDIATE": "B2", "SENIOR": "B2", "LEAD": "C1"}
EDUCATION = {"JUNIOR": "BAC_3", "INTERMEDIATE": "BAC_3", "SENIOR": "BAC_5", "LEAD": "BAC_5"}


def recruitment_steps(level):
    """BE-JOB-21 : sans phase, la première étape est « en étude », la dernière « acceptée », les autres « entretien »."""
    steps = [("Étude du dossier", "1 semaine"), ("Échange téléphonique", "20 min")]
    if level != "JUNIOR":
        steps.append(("Entretien technique", "1 h"))
    if level in ("SENIOR", "LEAD"):
        steps.append(("Rencontre avec la direction", "45 min"))
    return [{"name": name, "duration": duration} for name, duration in steps + [("Proposition d'embauche", "3 jours")]]


def job_enrichment(company, title, contract, level):
    """Champs BE-JOB-19 à BE-JOB-23, déterministes par offre (tirage à part : job_extras garde ses valeurs)."""
    r = random.Random("enrichissement " + title)
    languages = [{"language": "Français", "minLevel": "B2"}]
    if r.random() < 0.7:
        languages.append({"language": "Anglais", "minLevel": ENGLISH[level]})
    start = dt.datetime.now(dt.timezone.utc).date() + dt.timedelta(days=r.randint(30, 120))
    return {
        "requiredLanguages": languages, "minEducation": EDUCATION[level],
        "startDate": start.replace(day=1).isoformat() if r.random() < 0.8 else None,
        "durationMonths": DURATIONS.get(title, r.choice([6, 12, 18])) if contract in ("CDD", "STAGE", "ALTERNANCE") else None,
        "recruitmentSteps": recruitment_steps(level),
        "category": CATEGORIES.get(title, "DATA" if company == 3 else "IT"), "tags": TAGS[title],
        # Une offre sur quatre a ses propres avantages ; les autres héritent de ceux de l'entreprise.
        "benefits": ["Télétravail", "Prime annuelle", "Formation"] if r.random() < 0.25 else [],
    }


COVER_COLORS = {"IT": ((30, 64, 175), (56, 189, 248)), "DATA": ((6, 95, 70), (52, 211, 153)), "DESIGN": ((157, 23, 77), (251, 146, 60))}


def cover_png(title, category):
    """Couverture 1200 × 400 : dégradé aux couleurs de la catégorie et quelques cercles propres à l'offre."""
    r = random.Random(title)
    dark, light = COVER_COLORS[category]
    image = Image.composite(Image.new("RGB", (1200, 400), light), Image.new("RGB", (1200, 400), dark),
                            Image.linear_gradient("L").rotate(90).resize((1200, 400)))
    circles = Image.new("RGBA", image.size, (255, 255, 255, 0))
    draw = ImageDraw.Draw(circles)
    for _ in range(6):
        x, y, radius = r.randint(0, 1200), r.randint(0, 400), r.randint(40, 180)
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=(255, 255, 255, 28))
    buffer = io.BytesIO()
    Image.alpha_composite(image.convert("RGBA"), circles).convert("RGB").save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


def seed_cover(index, title, category, job_id, headers):
    """BE-JOB-23 : deux offres sur trois ont une couverture ; les autres montrent la bannière de l'entreprise."""
    if index % 3 == 2:
        return
    response = call("PUT", f"/jobs/{job_id}/cover", headers=headers,
                    files={"file": ("couverture.png", cover_png(title, category), "image/png")})
    assert response.status_code == 200, (title, response.text[:200])


def seed_companies_and_jobs():
    owners = []
    for spec in COMPANIES:
        headers = account(spec["email"], "RECRUITER")
        mine = call("GET", "/users/companies/me", headers=headers)
        if mine.status_code != 200:
            mine = call("POST", "/users/companies", headers=headers,
                        json={k: spec[k] for k in ("name", "sector", "description")} | {"logoUrl": None} | company_extras(spec))
            assert mine.status_code == 201, mine.text
        elif not mine.json().get("tagline"):  # base créée avant BE-COMP-11 à 16
            call("PATCH", f"/users/companies/{mine.json()['id']}", headers=headers, json=company_extras(spec))
        # BE-SUB-01 : les entreprises de démonstration publient plus de 3 offres.
        call("PUT", f"/users/companies/{mine.json()['id']}/plan", headers=headers, json={"plan": "PREMIUM"})
        seed_company_sites(spec, mine.json(), headers)
        owners.append((headers, mine.json()))

    existing = {}
    for index, (headers, _) in enumerate(owners):
        page = call("GET", "/jobs", headers=headers, params={"companyId": "me", "size": 50}).json()  # 50 = maximum de l'API
        existing[index] = {job["title"]: job for job in page.get("content", [])}

    job_ids = {}
    for index, (company, title, contract, city, level, skills, description) in enumerate(JOBS):
        extras = job_extras(title, contract, level)
        enrichment = job_enrichment(company, title, contract, level)
        if title in existing[company]:
            job = existing[company][title]
            job_ids[title] = job["id"]
            # Base créée avant EXT-JOB-01 : on complète les nouveaux champs des offres encore modifiables.
            if job.get("salaryMin") is None and job.get("applicationDeadline") is None and job["status"] in ("DRAFT", "PUBLISHED"):
                call("PATCH", f"/jobs/{job['id']}", headers=owners[company][0], json=extras)
            # De même pour une base créée avant BE-JOB-19 à BE-JOB-23.
            if job.get("category") is None and job["status"] in ("DRAFT", "PUBLISHED"):
                call("PATCH", f"/jobs/{job['id']}", headers=owners[company][0], json=enrichment)
                seed_cover(index, title, enrichment["category"], job["id"], owners[company][0])
            continue
        response = call("POST", "/jobs", headers=owners[company][0], json={
            "title": title, "missions": description, "requiredSkills": job_skills(skills), "experienceLevel": level,
            "contractType": contract, "location": city} | extras | enrichment)
        assert response.status_code == 201, (title, response.text[:200])
        job_ids[title] = response.json()["id"]
        seed_cover(index, title, enrichment["category"], job_ids[title], owners[company][0])
    return owners, job_ids


def seed_candidates():
    result = []
    for first, last, city, title, skills, experiences, education, languages in CANDIDATES:
        email = DEMO_EMAILS.get((first, last)) or f"{first}.{last}".lower().replace(" ", "") + "@smartrecruit.test"
        headers = account(email, "CANDIDATE")
        profile = call("GET", "/users/candidates/me", headers=headers).json()
        if profile.get("cvAnalysisStatus") != "DONE":
            pdf = cv_pdf(first, last, city, title, skills, experiences, education, languages)
            call("PUT", "/users/candidates/me", headers=headers, json={
                "firstName": first, "lastName": last, "email": email, "phone": f"+216 {rng.randint(20, 99)} {rng.randint(100, 999)} {rng.randint(100, 999)}",
                "location": city, "skills": skills[:3], "experiences": [], "education": [], "languages": languages})
            call("POST", "/users/candidates/me/cv", headers=headers, files={"file": ("cv.pdf", io.BytesIO(pdf), "application/pdf")})
            for _ in range(40):
                profile = call("GET", "/users/candidates/me", headers=headers).json()
                if profile.get("cvAnalysisStatus") in ("DONE", "FAILED"):
                    break
                time.sleep(1)
            suggestions = call("GET", "/users/candidates/me/cv-suggestions", headers=headers)
            if suggestions.status_code == 200:
                s = suggestions.json()
                call("PUT", "/users/candidates/me", headers=headers, json={
                    "firstName": first, "lastName": last, "email": email, "phone": profile.get("phone") or "+216 20 000 000",
                    "location": city, "skills": s["skills"], "experiences": s["experiences"],
                    "education": s["education"], "languages": s["languages"]})
        result.append((email, headers, set(skills)))
    return result


# --------------------------------------------------------------------------- profils recruteurs (BE-COMP-08)

RECRUITER_PROFILES = [
    ("Nadia", "Karray", "Responsable recrutement", "+216 71 800 101"),
    ("Mehdi", "Jebali", "Talent acquisition manager", "+216 71 800 102"),
    ("Salma", "Bouzid", "Chargée de recrutement", None),
    ("Karim", "Triki", "Head of Data", "+216 74 800 104"),
    ("Leila", "Mansour", "DRH", None),
]


def seed_recruiter_profiles(owners):
    for (headers, _), (first, last, job_title, phone) in zip(owners, RECRUITER_PROFILES):
        slug = f"{first}-{last}".lower()
        response = call("PUT", "/users/recruiters/me", headers=headers, json={
            "firstName": first, "lastName": last, "jobTitle": job_title, "phone": phone, "photoUrl": None,
            "linkedinUrl": f"https://www.linkedin.com/in/{slug}-demo",
            "bio": f"{job_title} : je suis vos candidatures de bout en bout."})
        assert response.status_code in (200, 201), response.text[:200]


# --------------------------------------------------------------------------- préférences des candidats (BE-USER-13)

AVAILABILITIES = ["ACTIVE", "OPEN", "ACTIVE", "NOT_AVAILABLE", "OPEN"]


def seed_preferences(candidates):
    """Déterministe (sans rng) : n'altère pas le tirage des candidatures qui suit."""
    for index, ((_, headers, _), spec) in enumerate(zip(candidates, CANDIDATES)):
        city, title = spec[2], spec[3]
        call("PUT", "/users/candidates/me/preferences", headers=headers, json={
            "targetTitles": [title], "contractTypes": ["CDI"] if index % 3 else ["CDI", "FREELANCE"],
            "expectedSalary": 2000 + 250 * (index % 8), "remote": [["ON_SITE"], ["HYBRID"], ["HYBRID", "REMOTE"]][index % 3],
            "locations": [city], "willingToRelocate": index % 4 == 0,
            "availability": AVAILABILITIES[index % len(AVAILABILITIES)],
            "availableFrom": None, "noticePeriodWeeks": [0, 4, 8, 12][index % 4]})


# --------------------------------------------------------------------------- niveaux (BE-USER-10, BE-USER-11)

SKILL_LEVEL_CYCLE = ["EXPERT", "ADVANCED", "ADVANCED", "INTERMEDIATE", "INTERMEDIATE", "BEGINNER"]
LANGUAGE_LEVELS = {"arabe": "NATIVE", "français": "C1", "francais": "C1", "anglais": "B2"}


def seed_skill_levels(candidates):
    """Niveaux déterministes : les compétences de la liste du candidat reçoivent un niveau et des années
    (la première est sa spécialité), celles ajoutées depuis le CV restent « à confirmer » ; les langues
    reçoivent un niveau CECRL (arabe langue maternelle, français C1, anglais B2, autres B1)."""
    for (_, headers, _), spec in zip(candidates, CANDIDATES):
        rank = {skill.lower(): i for i, skill in enumerate(spec[4])}
        profile = call("GET", "/users/candidates/me", headers=headers).json()
        skills = []
        for skill in profile.get("skills", []):
            name = skill["name"] if isinstance(skill, dict) else skill
            i = rank.get(name.lower())
            skills.append({"name": name, "level": None if i is None else SKILL_LEVEL_CYCLE[min(i, len(SKILL_LEVEL_CYCLE) - 1)],
                           "years": None if i is None else max(1, 6 - i)})
        languages = []
        for language in profile.get("languages", []):
            name = language["language"] if isinstance(language, dict) else language
            languages.append({"language": name, "level": LANGUAGE_LEVELS.get(name.lower(), "B1")})
        body = {key: profile.get(key) for key in ("firstName", "lastName", "email", "phone", "location", "experiences", "education")}
        response = call("PUT", "/users/candidates/me", headers=headers, json=body | {"skills": skills, "languages": languages})
        assert response.status_code == 200, response.text[:200]


# --------------------------------------------------------------------------- profil enrichi (BE-USER-09, 12, 14, 15)

SOFT_SKILLS = ["Rigueur", "Écoute", "Autonomie", "Esprit d'équipe", "Créativité", "Organisation", "Pédagogie"]
INTERESTS = ["Randonnée", "Échecs", "Photographie", "Football", "Lecture", "Cuisine"]
PORTRAIT_COLORS = ["#2f5d62", "#7a4b2a", "#3d4f7d", "#6b3a5b", "#4a6b2f"]


def portrait(index):
    """Silhouette neutre sur un fond uni : aucune vraie personne."""
    image = Image.new("RGB", (600, 600), PORTRAIT_COLORS[index % len(PORTRAIT_COLORS)])
    draw = ImageDraw.Draw(image)
    draw.ellipse((200, 130, 400, 350), fill="#f1e4d3")
    draw.ellipse((90, 390, 510, 900), fill="#f1e4d3")
    output = io.BytesIO()
    image.save(output, "PNG")
    return output.getvalue()


def seed_rich_profiles(candidates):
    """Déterministe ; PATCH, donc sans toucher au reste du profil. Une photo sur deux candidats."""
    for index, ((_, headers, _), spec) in enumerate(zip(candidates, CANDIDATES)):
        title, skill = spec[3], spec[4][0]
        response = call("PATCH", "/users/candidates/me", headers=headers, json={
            "headline": f"{title}, spécialiste {skill}",
            "about": f"Je travaille avec {skill} au quotidien et j'aime les équipes qui livrent souvent.",
            "certifications": [{"name": f"Certification {skill}", "issuer": "Organisme de démonstration", "issuedAt": "2022-06-15",
                                "expiresAt": "2024-06-15" if index % 4 == 0 else None}] if index % 2 == 0 else [],
            "softSkills": [SOFT_SKILLS[(index + i) % len(SOFT_SKILLS)] for i in range(3)],
            "interests": [INTERESTS[(index + i) % len(INTERESTS)] for i in range(2)]})
        assert response.status_code == 200, response.text[:200]
        if index % 2 == 0:
            response = call("PUT", "/users/candidates/me/photo", headers=headers, files={"file": ("photo.png", portrait(index), "image/png")})
            assert response.status_code == 200, response.text[:200]
        # Deux candidats sur trois acceptent d'être trouvés dans la CVthèque (BE-USER-06).
        shown = index % 5 != 0
        call("PUT", "/users/candidates/me/visibility", headers=headers, json={"phone": shown, "location": True, "expectedSalary": shown, "searchable": index % 3 != 0})


COVER_LETTERS = [
    "Bonjour,\n\nVotre offre correspond exactement au poste que je recherche. J'ai mené des projets similaires "
    "et je serais ravi d'en discuter lors d'un entretien.\n\nCordialement",
    "Madame, Monsieur,\n\nPassionné par votre secteur, je souhaite mettre mes compétences au service de votre "
    "équipe. Je suis disponible rapidement.\n\nBien à vous",
    "Bonjour,\n\nJe suis votre entreprise depuis longtemps et ce poste est l'occasion idéale d'y contribuer. "
    "Mon CV détaille les technologies que j'utilise au quotidien.",
]

DECISION_MESSAGES = {
    "IN_REVIEW": "Votre profil a retenu notre attention, nous étudions votre dossier.",
    "INTERVIEW": "Nous souhaitons vous rencontrer : les détails de l'entretien sont ci-dessous.",
    "ACCEPTED": "Félicitations ! Votre candidature est retenue, nous vous contactons pour la proposition.",
    "REJECTED": "Merci pour votre intérêt. Nous avons retenu un profil plus expérimenté sur l'architecture du projet.",
}

TEAM_NOTES = [
    ("Bon échange technique, solides bases sur le back-end.", 4),
    ("Profil intéressant mais peu d'expérience en production.", 3),
    ("Très motivé, à revoir avec le responsable technique.", None),
    ("Excellent entretien, recommandé pour la suite.", 5),
]


def interview_slot():
    """Entretien dans 2 à 15 jours, en semaine, entre 9 h et 16 h (UTC)."""
    day = dt.datetime.now(dt.timezone.utc).date() + dt.timedelta(days=rng.randint(2, 15))
    while day.weekday() >= 5:
        day += dt.timedelta(days=1)
    mode = rng.choice(["VIDEO", "ON_SITE", "PHONE"])
    # BE-INT-05 : en visio, l'entretien a lieu dans SmartRecruit, sans lien.
    location = {"VIDEO": None, "ON_SITE": "Siège, Les Berges du Lac, Tunis", "PHONE": None}[mode]
    return {"scheduledAt": f"{day.isoformat()}T{rng.randint(9, 16):02d}:00:00Z",
            "durationMinutes": rng.choice([30, 45, 60, 90]), "mode": mode, "type": rng.choice(["HR", "TECHNICAL", "MANAGER"]),
            "location": location}


def seed_applications(job_ids, candidates, owners):
    jobs_by_id = {}
    for company, title, _, _, _, skills, _ in JOBS:
        jobs_by_id[job_ids[title]] = (company, set(skills))

    applications = []  # (headers du recruteur, id candidature)
    for email, headers, skills in candidates:
        if call("GET", "/applications/me", headers=headers).json():
            continue  # déjà candidaté lors d'une exécution précédente
        ranked = sorted(jobs_by_id.items(), key=lambda item: (-len(item[1][1] & skills), rng.random()))
        for job_id, (company, _) in [pair for pair in ranked if pair[1][1] & skills][: rng.randint(2, 4)]:
            body = {"jobId": job_id}
            if rng.random() < 0.6:
                body["coverLetter"] = rng.choice(COVER_LETTERS)
            response = call("POST", "/applications", headers=headers, json=body)
            if response.status_code == 201:
                applications.append((owners[company][0], response.json()["id"], headers))

    # Avancement des dossiers : répartition réaliste des statuts
    paths = [[], [], [], ["IN_REVIEW"], ["IN_REVIEW"], ["IN_REVIEW", "INTERVIEW"],
             ["IN_REVIEW", "INTERVIEW", "ACCEPTED"], ["IN_REVIEW", "INTERVIEW", "REJECTED"], ["WITHDRAW"]]
    for recruiter, application_id, candidate in applications:
        for step in rng.choice(paths):
            if step == "WITHDRAW":
                call("DELETE", f"/applications/{application_id}", headers=candidate)
            else:
                change = {"status": step}
                if step != "IN_REVIEW" or rng.random() < 0.5:
                    change["message"] = DECISION_MESSAGES[step]
                if step == "INTERVIEW":
                    change["interview"] = interview_slot()
                call("PATCH", f"/applications/{application_id}/status", headers=recruiter, json=change)
        # Notes d'équipe sur une partie des dossiers (jamais visibles du candidat)
        if rng.random() < 0.4:
            content, rating = rng.choice(TEAM_NOTES)
            call("POST", f"/applications/{application_id}/notes", headers=recruiter,
                 json={"content": content} | ({"rating": rating} if rating else {}))
    return len(applications)


def seed_saved_jobs(job_ids, candidates):
    """Le candidat de démonstration garde quelques offres en favoris (EXT-SAVED-01)."""
    demo = next(headers for email, headers, _ in candidates if email == "candidat@smartrecruit.test")
    for title in ("Ingénieur DevOps", "Data Engineer", "Lead Developer Node.js"):
        call("PUT", f"/jobs/{job_ids[title]}/saved", headers=demo)


REVIEWS = [
    ("Réponse en quelques jours et échanges clairs à chaque étape.", {"PROCESS": 5, "COMMUNICATION": 5, "TRANSPARENCY": 4, "WELCOME": 5}),
    ("Entretien intéressant, mais la réponse finale s'est fait attendre.", {"PROCESS": 3, "COMMUNICATION": 2, "TRANSPARENCY": 3, "WELCOME": 4}),
    ("On m'a dit franchement ce qui manquait à mon profil. J'ai apprécié.", {"PROCESS": 4, "COMMUNICATION": 4, "TRANSPARENCY": 5, "WELCOME": 4}),
]


def seed_reviews(candidates):
    """BE-COMP-06 : avis sur les candidatures terminées ; le dernier déposé reste à modérer."""
    admin = login(*ADMIN)
    posted = []
    for _, headers, _ in candidates:
        for application in call("GET", "/applications/me", headers=headers).json():
            if application["status"] in ("ACCEPTED", "REJECTED"):
                comment, ratings = REVIEWS[len(posted) % len(REVIEWS)]
                response = call("POST", f"/applications/{application['id']}/review", headers=headers, json={"ratings": ratings, "comment": comment})
                if response.status_code == 201:  # 409 : avis déjà donné lors d'une exécution précédente
                    posted.append(response.json()["id"])
    for review_id in posted[:-1] if admin else []:
        call("PATCH", f"/applications/reviews/{review_id}/moderation", headers=admin, json={"status": "PUBLISHED"})
    return len(posted)


def seed_admin_actions(owners, job_ids):
    admin = login(*ADMIN)
    if admin is None:
        return
    title = "Technicien Supervision"
    reason = "Annonce signalée : description trop vague sur le périmètre du poste."
    call("PATCH", f"/dashboard/admin/jobs/{job_ids[title]}/moderation", headers=admin, json={"reason": reason})
    # Une offre clôturée côté recruteur
    call("PATCH", f"/jobs/{job_ids['Développeur WordPress / PHP']}/status", headers=owners[2][0], json={"status": "CLOSED"})


if __name__ == "__main__":
    wait_for_services()
    owners, job_ids = seed_companies_and_jobs()
    print(f"{len(owners)} entreprises, {len(job_ids)} offres", flush=True)
    seed_recruiter_profiles(owners)
    candidates = seed_candidates()
    print(f"{len(candidates)} candidats avec CV analysé", flush=True)
    seed_preferences(candidates)
    seed_skill_levels(candidates)
    seed_rich_profiles(candidates)
    print(f"{seed_applications(job_ids, candidates, owners)} candidatures créées", flush=True)
    print(f"{seed_reviews(candidates)} avis déposés", flush=True)
    seed_saved_jobs(job_ids, candidates)
    seed_admin_actions(owners, job_ids)
    print(f"Comptes : candidat@ et recruteur[2-5]@ smartrecruit.test, prenom.nom@smartrecruit.test ; mot de passe {PASSWORD}")
