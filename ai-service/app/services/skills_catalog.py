"""Catalogue de compétences : nom canonique -> variantes d'écriture.

Sert au moteur à règles (réponse instantanée, sans LLM) : une compétence n'est reconnue
que si l'une de ses variantes figure dans le texte source, donc rien n'est inventé.
"""

import re
import unicodedata

from app.services.grounding import dedupe, normalize

CATALOG: dict[str, tuple[str, ...]] = {
    # Langages
    "Java": ("java", "jdk", "j2ee", "jee"),
    "JavaScript": ("javascript", "JS", "ecmascript", "es6"),
    "TypeScript": ("typescript", "TS"),
    "Python": ("python", "python3"),
    "C++": ("c++", "cpp"),
    "C#": ("c#", "csharp"),
    "PHP": ("php",),
    "Go": ("golang", "Go"),
    "Kotlin": ("kotlin",),
    "Swift": ("swift",),
    "Rust": ("rust",),
    "Ruby": ("ruby",),
    "SQL": ("sql",),
    "PL/SQL": ("pl/sql", "plsql"),
    "HTML": ("html", "html5"),
    "CSS": ("css", "css3"),
    "Bash": ("bash", "shell"),
    # Web / backend
    "Spring Boot": ("spring boot", "springboot"),
    "Spring": ("spring", "spring framework", "spring mvc"),
    "Hibernate": ("hibernate", "jpa"),
    "Node.js": ("node.js", "nodejs", "node js", "Node"),
    "Express": ("express.js", "expressjs", "express"),
    "NestJS": ("nestjs", "nest.js"),
    "Django": ("django",),
    "Flask": ("flask",),
    "FastAPI": ("fastapi",),
    "Laravel": ("laravel",),
    "Symfony": ("symfony",),
    ".NET": (".net", "dotnet", "asp.net"),
    "REST": ("REST", "restful", "api rest", "rest api"),
    "GraphQL": ("graphql",),
    "Microservices": ("microservices", "microservice", "microservices architecture"),
    # Front
    "React": ("react", "react.js", "reactjs"),
    "Angular": ("angular", "angularjs"),
    "Vue.js": ("vue.js", "vuejs", "vue"),
    "Next.js": ("next.js", "nextjs"),
    "Redux": ("redux",),
    "Tailwind CSS": ("tailwind", "tailwindcss", "tailwind css"),
    "Sass": ("sass", "scss"),
    "Flutter": ("flutter",),
    "React Native": ("react native",),
    "Android": ("android",),
    # Données
    "PostgreSQL": ("postgresql", "postgres", "psql"),
    "MySQL": ("mysql", "mariadb"),
    "MongoDB": ("mongodb", "mongo"),
    "Oracle": ("oracle",),
    "SQL Server": ("sql server", "mssql"),
    "Redis": ("redis",),
    "Elasticsearch": ("elasticsearch", "elastic search", "elk"),
    "Kafka": ("kafka", "apache kafka"),
    "RabbitMQ": ("rabbitmq",),
    "Pandas": ("pandas",),
    "NumPy": ("numpy",),
    "Machine Learning": ("machine learning", "apprentissage automatique", "ML"),
    "Deep Learning": ("deep learning", "apprentissage profond"),
    "TensorFlow": ("tensorflow",),
    "PyTorch": ("pytorch",),
    "Power BI": ("power bi", "powerbi"),
    "Talend": ("talend",),
    "Spark": ("apache spark", "spark", "pyspark"),
    # DevOps / cloud
    "Docker": ("docker", "dockerfile", "docker compose"),
    "Kubernetes": ("kubernetes", "k8s"),
    "Git": ("git", "github", "gitlab"),
    "CI/CD": ("ci/cd", "cicd", "ci cd", "integration continue", "intégration continue"),
    "Jenkins": ("jenkins",),
    "GitHub Actions": ("github actions",),
    "Terraform": ("terraform",),
    "Ansible": ("ansible",),
    "Linux": ("linux", "unix", "ubuntu", "debian"),
    "AWS": ("aws", "amazon web services"),
    "Azure": ("azure",),
    "GCP": ("gcp", "google cloud"),
    "Nginx": ("nginx",),
    "Maven": ("maven",),
    "Gradle": ("gradle",),
    "Prometheus": ("prometheus",),
    "Grafana": ("grafana",),
    # Qualité / méthodes
    "JUnit": ("junit",),
    "Selenium": ("selenium",),
    "Cypress": ("cypress",),
    "Jest": ("jest",),
    "Postman": ("postman",),
    "SonarQube": ("sonarqube", "sonar"),
    "Scrum": ("scrum",),
    "Agile": ("agile", "méthodes agiles", "methodes agiles"),
    "Jira": ("jira",),
    "UML": ("uml",),
    "Figma": ("figma",),
    "Cybersécurité": ("cybersécurité", "cybersecurite", "cyber sécurité", "sécurité informatique"),
    "OAuth2": ("oauth2", "oauth"),
    "JWT": ("jwt",),
    "Airflow": ("airflow", "apache airflow"),
    # Bureautique et outils de gestion. « excel » seul, en minuscules, est aussi un verbe anglais.
    "Excel": ("Excel", "EXCEL", "microsoft excel", "ms excel"),
    "Word": ("Word", "microsoft word", "ms word"),
    "PowerPoint": ("powerpoint",),
    "Pack Office": ("pack office", "microsoft office", "ms office", "suite office"),
    "SAP": ("SAP",),
    "Sage": ("Sage", "sage 100", "sage comptabilité", "sage paie"),
    "Odoo": ("odoo",),
    "ERP": ("ERP",),
    "CRM": ("CRM",),
    "Salesforce": ("salesforce",),
    "HubSpot": ("hubspot",),
    # Comptabilité et finance
    "Comptabilité": ("comptabilité", "comptabilité générale", "comptable", "accounting"),
    "Comptabilité analytique": ("comptabilité analytique",),
    "Contrôle de gestion": ("contrôle de gestion", "contrôleur de gestion", "contrôleuse de gestion"),
    "Analyse financière": ("analyse financière", "financial analysis"),
    "Audit financier": ("audit financier", "audit comptable", "audit interne", "commissariat aux comptes"),
    "Fiscalité": ("fiscalité", "déclarations fiscales"),
    "Trésorerie": ("trésorerie",),
    "Rapprochement bancaire": ("rapprochement bancaire", "rapprochements bancaires"),
    "Recouvrement": ("recouvrement",),
    "IFRS": ("ifrs",),
    # Ressources humaines. « recrutement » seul est dans presque toutes les annonces.
    "Paie": ("paie", "gestion de la paie", "gestionnaire de paie", "bulletins de paie", "payroll"),
    "Droit du travail": ("droit du travail", "droit social", "législation du travail"),
    "Administration du personnel": ("administration du personnel", "gestion administrative du personnel"),
    "Gestion des recrutements": ("gestion des recrutements", "chargé de recrutement", "chargée de recrutement",
                                 "talent acquisition", "sourcing de candidats"),
    "GPEC": ("gpec", "gestion prévisionnelle des emplois"),
    # Vente et relation client
    "Négociation": ("négociation", "négociation commerciale", "négociations commerciales"),
    "Prospection": ("prospection", "prospection commerciale", "prospection téléphonique"),
    "Techniques de vente": ("techniques de vente", "vente b2b", "vente b2c"),
    "Relation client": ("relation client", "relation clients", "relation clientèle", "customer care"),
    "Gestion de portefeuille clients": ("gestion de portefeuille clients", "portefeuille clients", "portefeuille client"),
    # Marketing et communication
    "Marketing digital": ("marketing digital", "marketing numérique", "webmarketing", "digital marketing"),
    "SEO": ("SEO", "référencement naturel"),
    "SEA": ("SEA", "référencement payant"),
    "Google Ads": ("google ads", "google adwords"),
    "Google Analytics": ("google analytics", "GA4"),
    "Réseaux sociaux": ("réseaux sociaux", "community management", "community manager", "social media"),
    "E-mailing": ("e-mailing", "emailing", "mailchimp"),
    "Rédaction web": ("rédaction web", "rédaction de contenu", "rédaction de contenus", "copywriting"),
    "Étude de marché": ("étude de marché", "études de marché"),
    # Création
    "Photoshop": ("photoshop",),
    "Illustrator": ("Illustrator", "adobe illustrator"),
    "InDesign": ("indesign",),
    "Adobe XD": ("adobe xd",),
    "After Effects": ("after effects",),
    "Premiere Pro": ("premiere pro",),
    "Motion design": ("motion design", "motion designer"),
    # Logistique et achats
    "Gestion des stocks": ("gestion des stocks", "gestion de stock", "gestion de stocks", "gestionnaire de stock"),
    "Gestion d'entrepôt": ("gestion d'entrepôt", "WMS"),
    "Supply chain": ("supply chain", "chaîne logistique"),
    "Achats": ("gestion des achats", "politique d'achat", "acheteur", "acheteuse"),
    "Approvisionnement": ("approvisionnement", "approvisionnements"),
    "Import-export": ("import-export", "import export", "import/export"),
    "CACES": ("caces",),
    # Ingénierie, production et bâtiment
    "AutoCAD": ("autocad",),
    "SolidWorks": ("solidworks",),
    "CATIA": ("catia",),
    "Revit": ("revit",),
    "Électricité": ("électricité", "électricien", "électricienne", "habilitation électrique"),
    "Électrotechnique": ("électrotechnique",),
    "Automatisme": ("automatisme", "automatismes", "automates programmables"),
    "Maintenance industrielle": ("maintenance industrielle", "maintenance préventive", "maintenance curative",
                                 "technicien de maintenance", "technicienne de maintenance"),
    "GMAO": ("gmao",),
    "Lean": ("lean manufacturing", "lean management", "six sigma"),
    "QHSE": ("QHSE", "HSE"),
    "ISO 9001": ("iso 9001",),
    # Santé
    "Soins infirmiers": ("soins infirmiers", "infirmier", "infirmière"),
    # Transverse
    "Gestion de projet": ("gestion de projet", "gestion de projets", "conduite de projet", "project management",
                          "chef de projet", "cheffe de projet"),
    "Management d'équipe": ("management d'équipe", "gestion d'équipe", "encadrement d'équipe", "team management"),
}

_BOUNDARY_BEFORE = r"(?<![0-9A-Za-zÀ-ÿ+#.])"
_BOUNDARY_AFTER = r"(?![0-9A-Za-zÀ-ÿ+#])"


def _pattern(alias: str) -> re.Pattern:
    body = re.escape(alias).replace(r"\ ", r"\s+").replace("'", "['’]")
    # Une variante écrite avec une majuscule (« Go », « JS », « REST ») n'est reconnue qu'à l'identique.
    flags = 0 if alias != alias.lower() else re.IGNORECASE
    return re.compile(f"{_BOUNDARY_BEFORE}{body}{_BOUNDARY_AFTER}", flags)


def _spellings(aliases: tuple[str, ...]) -> list[str]:
    """Variantes et leur forme sans accents (« Trésorerie » s'écrit aussi « TRESORERIE »), la plus longue d'abord."""
    plain = ("".join(c for c in unicodedata.normalize("NFKD", a) if not unicodedata.combining(c)) for a in aliases)
    return sorted({*aliases, *plain}, key=len, reverse=True)


# (canonique, motif) trié par variante la plus longue d'abord, pour que « Spring Boot »
# soit reconnu avant « Spring ».
_PATTERNS: list[tuple[str, re.Pattern]] = [
    (canonical, _pattern(alias))
    for canonical, aliases in CATALOG.items()
    for alias in _spellings(aliases)
]

_KEY_TO_CANONICAL: dict[str, str] = {
    normalize(alias): canonical for canonical, aliases in CATALOG.items() for alias in (canonical, *aliases)
}


def skill_key(skill: str) -> str:
    """Clé de comparaison d'une compétence : « Postgres » et « PostgreSQL » donnent la même."""
    key = normalize(skill)
    canonical = _KEY_TO_CANONICAL.get(key)
    return normalize(canonical) if canonical else key


def canonical_skills(skills: list[str]) -> list[str]:
    """Nom du catalogue pour chaque compétence connue, nom saisi sinon ; ordre conservé, sans doublon."""
    return dedupe([_KEY_TO_CANONICAL.get(normalize(skill), skill) for skill in skills])


def extract_skills(text: str) -> list[str]:
    """Compétences du catalogue présentes dans `text`, dans l'ordre d'apparition, sans doublon.

    Une compétence incluse dans une autre déjà reconnue au même endroit (« Spring » dans
    « Spring Boot ») n'est pas comptée à part.
    """
    found: list[tuple[int, int, str]] = []
    for canonical, pattern in _PATTERNS:
        for match in pattern.finditer(text):
            found.append((match.start(), match.end(), canonical))
    found.sort(key=lambda item: (item[0], -(item[1] - item[0])))

    result: list[str] = []
    last_end = -1
    for start, end, canonical in found:
        if start < last_end:
            continue
        last_end = end
        if canonical not in result:
            result.append(canonical)
    return result
