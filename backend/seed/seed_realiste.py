"""Simule une plateforme déjà en service : 8 entreprises, leurs équipes, 44 offres, 48 candidats et plusieurs mois d'activité.

Complète seed_demo.py en remplissant aussi : messagerie, évaluations d'entretien, tests techniques et badges, événements, vivier,
cooptation, alertes, favoris, signalements, portfolios, modèles de messages, FAQ et demandes de support.
Tout passe par l'API du gateway ; seules les dates sont ensuite étalées en SQL (l'API date tout du jour), pour ces entreprises
uniquement. Rejouable : ce qui existe déjà est réutilisé.

    python backend/seed/seed_realiste.py            # variables : voir seed_demo.py
    PG_CONTAINER= python backend/seed/seed_realiste.py   # sans étaler les dates (base hors docker compose)

Entreprises, personnes et adresses sont fictives. Mot de passe de tous les comptes : `Motdepasse123`.
"""

import datetime as dt
import io
import os
import random
import re
import subprocess
import sys
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor

import seed_demo as demo
from seed_demo import account, call, login, mailhog

PG_CONTAINER = os.environ.get("PG_CONTAINER", "smartrecruit-postgres-1")
rng = random.Random(2026)
refused = []


def send(method, path, headers, expected=(200, 201, 204), known=(409,), **kwargs):
    """Appel dont un refus est signalé à la fin sans arrêter le reste ; 409 = déjà fait lors d'une exécution précédente."""
    response = call(method, path, headers=headers, **kwargs)
    if response.status_code not in expected + known:
        refused.append(f"{method} {re.sub(r'[0-9a-f-]{36}', ':id', path)} -> {response.status_code} {response.text[:200]}")
    return response


def slug(text):
    text = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", ".", text).strip(".")


# --------------------------------------------------------------------------- entreprises

# (nom, secteur, description, avantages, page entreprise au format de seed_demo.COMPANY_PAGES, recruteurs : (prénom, nom, fonction))
COMPANIES = [
    ("Nejma Santé", "E-santé", "Nejma Santé édite un dossier patient partagé utilisé par des cliniques et des cabinets. Nos équipes travaillent avec des soignants, sur des données sensibles, avec une exigence forte de qualité.",
     ["Mutuelle", "Télétravail", "Formation", "Horaires flexibles"],
     ("Le bon dossier, au bon moment.", "#0f766e", "51-200", 2014, ["Le patient d'abord", "Prouver, puis publier"], ["java", "spring boot", "react", "postgresql", "kafka"],
      [("Siège", "Rue du Lac Biwa, Les Berges du Lac", "Tunis"), ("Centre produit", "Avenue Majida Boulila", "Sfax")],
      ("Olfa", "Développeuse full stack", "Je sais à quoi sert ce que je code : nous passons une journée par trimestre en clinique.")),
     [("Nadia", "Karray", "Responsable recrutement"), ("Skander", "Mejri", "Directeur technique")]),
    ("Mirsal Paiement", "Fintech", "Mirsal Paiement fournit aux commerçants une solution d'encaissement en ligne et en magasin. Plus de 3 000 commerces l'utilisent chaque jour.",
     ["Mutuelle", "Prime annuelle", "Tickets restaurant", "Télétravail"],
     ("Encaisser devrait prendre une seconde.", "#4338ca", "51-200", 2017, ["Fiabilité avant vitesse", "Dire les choses"], ["go", "kubernetes", "postgresql", "react", "kafka"],
      [("Siège", "Centre urbain nord, immeuble Le Prisme", "Tunis")],
      ("Hichem", "Ingénieur backend", "Les incidents sont analysés sans chercher de coupable, et on en tire toujours quelque chose.")),
     [("Rym", "Belhadj", "Talent acquisition manager"), ("Anis", "Gharsalli", "Responsable ingénierie")]),
    ("Kerkouane Logistique", "Transport et logistique", "Kerkouane Logistique organise le transport et l'entreposage de marchandises entre Radès, Sfax et l'Europe, et modernise ses outils de suivi.",
     ["Mutuelle", "Transport", "Prime annuelle"],
     ("Suivre chaque colis, du quai à la porte.", "#b45309", "201-1000", 1998, ["Sécurité", "Parole tenue"], ["java", "angular", "oracle", "power bi"],
      [("Plateforme", "Zone portuaire, quai 4", "Radès"), ("Entrepôt", "Route de Gabès, km 7", "Sfax")],
      ("Moncef", "Responsable d'exploitation", "Entré comme agent de quai, je dirige aujourd'hui une équipe de trente personnes.")),
     [("Leila", "Mansour", "DRH")]),
    ("Atelier Jasmin", "Design et marketing digital", "Atelier Jasmin conçoit des identités, des sites et des campagnes pour des marques tunisiennes et européennes. Studio de 25 personnes à La Marsa.",
     ["Horaires flexibles", "Télétravail", "Salle de sport", "Tickets restaurant"],
     ("Des marques qu'on reconnaît sans lire le nom.", "#be185d", "11-50", 2015, ["Oser une idée", "Soigner la fin"], ["figma", "javascript", "react", "tailwind css"],
      [("Studio", "Rue Mongi Slim, 14", "La Marsa")],
      ("Farah", "Directrice artistique", "On présente deux pistes, jamais dix. Ça change tout pour la qualité.")),
     [("Salma", "Bouzid", "Chargée de recrutement")]),
    ("Hannibal Conseil IT", "Services numériques", "Hannibal Conseil IT accompagne banques, assurances et opérateurs dans leurs projets : développement, cloud, données et cybersécurité.",
     ["Mutuelle", "Formation", "Prime annuelle", "Télétravail"],
     ("Des consultants qu'on rappelle.", "#1d4ed8", "201-1000", 2006, ["Transmettre", "Tenir ses engagements"], ["java", ".net", "azure", "docker", "angular"],
      [("Siège", "Technopole El Ghazala, bâtiment B", "Ariana"), ("Agence", "Boulevard du 14 Janvier", "Sousse")],
      ("Ghassen", "Consultant cloud", "Deux certifications par an sont payées, et le temps pour les préparer aussi.")),
     [("Karim", "Triki", "Responsable des carrières"), ("Dorra", "Hamdi", "Chargée de recrutement")]),
    ("Zarbia Voyages", "Tourisme en ligne", "Zarbia Voyages vend en ligne des séjours et des circuits en Tunisie. Notre plateforme relie voyageurs, guides et maisons d'hôtes.",
     ["Horaires flexibles", "Télétravail", "Congés supplémentaires"],
     ("La Tunisie, racontée par ceux qui y vivent.", "#c2410c", "11-50", 2019, ["Accueillir", "Rester simple"], ["php", "laravel", "vue.js", "mysql"],
      [("Bureau", "Avenue de la République", "Hammamet")],
      ("Ilyes", "Développeur web", "Une petite équipe où l'on voit le résultat de son travail dès la semaine suivante.")),
     [("Hela", "Ayadi", "Directrice des opérations")]),
    ("Chams Énergie", "Énergies renouvelables", "Chams Énergie conçoit et supervise des centrales solaires pour l'industrie et l'agriculture. 60 sites sont suivis en temps réel.",
     ["Mutuelle", "Transport", "Formation", "Prime annuelle"],
     ("Produire là où l'on consomme.", "#15803d", "51-200", 2012, ["Mesurer", "Durer"], ["python", "postgresql", "grafana", "docker"],
      [("Siège", "Zone industrielle Sidi Abdelhamid", "Sousse"), ("Base technique", "Route de Tozeur", "Gafsa")],
      ("Mourad", "Ingénieur de supervision", "Voir une centrale démarrer après six mois de travail, je ne m'en lasse pas.")),
     [("Wafa", "Chebbi", "Responsable RH")]),
    ("Dataria", "Données et IA", "Dataria aide les entreprises à fiabiliser leurs données et à en tirer des décisions : plateformes de données, tableaux de bord et modèles prédictifs.",
     ["Mutuelle", "Télétravail", "Formation", "Horaires flexibles", "Congés supplémentaires"],
     ("Des chiffres que l'on peut défendre.", "#7c3aed", "11-50", 2018, ["Expliquer ses résultats", "Rester curieux"], ["python", "spark", "airflow", "power bi", "docker"],
      [("Siège", "Rue de l'Euro, Les Berges du Lac 2", "Tunis")],
      ("Sirine", "Data scientist", "Aucun modèle ne part en production tant qu'on ne sait pas l'expliquer au client.")),
     [("Yassine", "Ourari", "Head of Data")]),
]

# (entreprise, titre, contrat, ville, niveau, catégorie, mots-clés, compétences, missions, profil)
JOBS = [
    (0, "Développeur Java Spring Boot – dossier patient", "CDI", "Tunis", "INTERMEDIATE", "IT", ["Backend", "Santé"], ["Java", "Spring Boot", "PostgreSQL", "Docker", "Git"],
     "Concevoir les API du dossier patient partagé, garantir la traçabilité des accès et améliorer les performances des requêtes PostgreSQL.", "3 ans d'expérience en Java et Spring Boot. Vous écrivez des tests sans qu'on vous le demande."),
    (0, "Développeuse ou développeur React – espace soignant", "CDI", "Sfax", "INTERMEDIATE", "IT", ["Frontend", "Accessibilité"], ["React", "TypeScript", "CSS", "Jest"],
     "Construire l'espace utilisé par les soignants : ordonnances, comptes rendus, prise de rendez-vous. Travailler l'accessibilité et le temps de chargement.", "2 ans d'expérience avec React et TypeScript."),
    (0, "Ingénieur QA – logiciel de santé", "CDI", "Tunis", "INTERMEDIATE", "IT", ["Qualité", "Tests"], ["Selenium", "Cypress", "Postman", "Jira"],
     "Automatiser les tests de non-régression, tenir le plan de tests réglementaire et valider chaque livraison avec les équipes produit.", "3 ans d'expérience en test logiciel, dont une partie automatisée."),
    (0, "Chef de projet technique e-santé", "CDI", "Tunis", "SENIOR", "IT", ["Gestion de projet", "Santé"], ["Agile", "Scrum", "Jira", "SQL"],
     "Piloter le déploiement du logiciel dans les cliniques partenaires : planning, formation des utilisateurs, suivi des anomalies.", "5 ans d'expérience en gestion de projets logiciels. Un vrai goût du terrain."),
    (0, "Stage PFE – interopérabilité des données de santé", "STAGE", "Tunis", "JUNIOR", "IT", ["PFE", "Santé"], ["Java", "REST", "PostgreSQL"],
     "Développer une passerelle d'échange de données entre notre plateforme et les logiciels des laboratoires.", "Dernière année d'école d'ingénieurs ou de master en informatique."),
    (1, "Ingénieur backend Go – paiements", "CDI", "Tunis", "SENIOR", "IT", ["Backend", "Paiement"], ["Go", "PostgreSQL", "Kafka", "Kubernetes", "Docker"],
     "Développer le cœur des transactions : idempotence, réconciliation, très haute disponibilité. Participer aux revues d'architecture.", "5 ans d'expérience en développement backend, dont 2 en Go."),
    (1, "Ingénieur DevOps / SRE", "CDI", "Tunis", "SENIOR", "IT", ["DevOps", "Cloud"], ["Kubernetes", "Terraform", "AWS", "Prometheus", "CI/CD", "Linux"],
     "Exploiter nos clusters, automatiser les déploiements et faire progresser la supervision. Astreinte une semaine sur six, payée.", "5 ans d'expérience en exploitation et automatisation."),
    (1, "Analyste cybersécurité", "CDI", "Tunis", "INTERMEDIATE", "IT", ["Sécurité", "Conformité"], ["Cybersécurité", "Linux", "Python", "OAuth2"],
     "Surveiller les alertes, conduire les tests d'intrusion internes et préparer les audits de conformité du paiement.", "3 ans d'expérience en sécurité opérationnelle."),
    (1, "Développeur mobile Flutter", "CDI", "Tunis", "INTERMEDIATE", "IT", ["Mobile", "iOS", "Android"], ["Flutter", "Android", "REST", "Git"],
     "Faire évoluer l'application d'encaissement utilisée en magasin, y compris hors connexion.", "3 ans d'expérience mobile, au moins une application publiée."),
    (1, "Product designer", "CDI", "Tunis", "INTERMEDIATE", "DESIGN", ["UX", "Produit"], ["Figma", "HTML", "CSS"],
     "Mener les entretiens utilisateurs avec les commerçants, concevoir les parcours et entretenir le design system.", "3 ans d'expérience en conception d'interfaces."),
    (1, "Comptable – flux de paiement", "CDI", "Tunis", "INTERMEDIATE", "FINANCE", ["Comptabilité", "Réconciliation"], ["Comptabilité générale", "Excel", "Sage", "SQL"],
     "Rapprocher chaque jour les flux des commerçants et des banques, préparer les clôtures mensuelles.", "Diplôme en comptabilité et 3 ans d'expérience."),
    (2, "Développeur Java / Oracle – suivi des expéditions", "CDI", "Radès", "INTERMEDIATE", "IT", ["Backend", "Logistique"], ["Java", "Oracle", "PL/SQL", "Spring Boot"],
     "Moderniser l'application de suivi des expéditions et reprendre les traitements PL/SQL existants.", "3 ans d'expérience en Java, une bonne lecture du SQL."),
    (2, "Responsable d'exploitation logistique", "CDI", "Sfax", "SENIOR", "LOGISTICS", ["Entrepôt", "Management"], ["Gestion des stocks", "Management d'équipe", "Excel"],
     "Encadrer 25 personnes, organiser les réceptions et les expéditions, suivre les indicateurs de qualité.", "5 ans d'expérience en entrepôt, dont 2 en encadrement."),
    (2, "Data analyst transport", "CDI", "Radès", "INTERMEDIATE", "DATA", ["BI", "Tableaux de bord"], ["SQL", "Power BI", "Excel", "Python"],
     "Construire les tableaux de bord de ponctualité et de coûts, les présenter chaque mois aux directions.", "2 ans d'expérience en analyse de données."),
    (2, "Développeur Angular", "CDD", "Radès", "INTERMEDIATE", "IT", ["Frontend", "Logistique"], ["Angular", "TypeScript", "REST", "Git"],
     "Développer le portail où les clients suivent leurs marchandises en temps réel.", "2 ans d'expérience avec Angular."),
    (2, "Gestionnaire de paie", "CDI", "Radès", "INTERMEDIATE", "HR", ["Paie", "RH"], ["Paie", "Droit du travail", "Excel"],
     "Établir les bulletins de 320 salariés, déclarer les cotisations et répondre aux questions des équipes.", "3 ans d'expérience en paie."),
    (3, "UI/UX designer", "CDI", "La Marsa", "INTERMEDIATE", "DESIGN", ["UI", "UX", "Web"], ["Figma", "HTML", "CSS", "JavaScript"],
     "Concevoir des sites et des applications, de l'atelier avec le client jusqu'au prototype testé.", "3 ans d'expérience et un portfolio dont vous êtes fier."),
    (3, "Développeur front-end créatif", "CDI", "La Marsa", "INTERMEDIATE", "IT", ["Frontend", "Animation"], ["JavaScript", "React", "Tailwind CSS", "CSS"],
     "Donner vie aux maquettes : intégration soignée, animations sobres, performances irréprochables.", "2 ans d'expérience en intégration avancée."),
    (3, "Chargée ou chargé de marketing digital", "CDI", "La Marsa", "INTERMEDIATE", "MARKETING", ["Campagnes", "Réseaux sociaux"], ["Marketing digital", "Google Analytics", "Rédaction"],
     "Préparer et suivre les campagnes de six clients, rédiger les contenus et présenter les résultats.", "2 ans d'expérience en agence ou chez l'annonceur."),
    (3, "Designer motion – mission de 4 mois", "FREELANCE", "Tunis", "SENIOR", "DESIGN", ["Motion", "Vidéo"], ["Figma", "Motion design"],
     "Réaliser une série de douze animations courtes pour le lancement d'une marque.", "5 ans d'expérience, bande démo demandée."),
    (3, "Alternance – intégration web", "ALTERNANCE", "La Marsa", "JUNIOR", "IT", ["Web", "Alternance"], ["HTML", "CSS", "JavaScript"],
     "Intégrer des pages, corriger les défauts d'affichage et apprendre avec un développeur référent.", "Étudiante ou étudiant en informatique ou multimédia."),
    (4, "Architecte Java microservices", "CDI", "Ariana", "LEAD", "IT", ["Architecture", "Banque"], ["Java", "Spring Boot", "Microservices", "Kafka", "Kubernetes"],
     "Définir l'architecture d'une plateforme bancaire, encadrer huit développeurs et garantir la qualité technique.", "8 ans d'expérience, dont 2 en architecture."),
    (4, "Développeur .NET / Azure", "CDI", "Ariana", "INTERMEDIATE", "IT", ["Backend", "Microsoft"], [".NET", "C#", "Azure", "SQL Server"],
     "Développer des applications métier pour un assureur et les déployer sur Azure.", "3 ans d'expérience en C#."),
    (4, "Consultant cloud AWS", "CDI", "Ariana", "SENIOR", "IT", ["Cloud", "Conseil"], ["AWS", "Terraform", "Docker", "Linux", "Kubernetes"],
     "Accompagner les clients dans leur migration vers le cloud : cadrage, construction, transfert de compétences.", "5 ans d'expérience, à l'aise à l'oral."),
    (4, "Développeur full stack Angular / Java", "CDI", "Sousse", "INTERMEDIATE", "IT", ["Full stack"], ["Java", "Angular", "Spring Boot", "PostgreSQL"],
     "Rejoindre une équipe de cinq personnes sur le portail client d'un opérateur télécoms.", "3 ans d'expérience côté serveur et côté navigateur."),
    (4, "Ingénieur cybersécurité – audit", "CDI", "Ariana", "SENIOR", "IT", ["Sécurité", "Audit"], ["Cybersécurité", "Linux", "Python", "JWT"],
     "Conduire des audits techniques et organisationnels, rédiger les rapports et suivre les plans d'action.", "5 ans d'expérience en audit de sécurité."),
    (4, "Développeur Java junior", "CDI", "Ariana", "JUNIOR", "IT", ["Backend", "Premier emploi"], ["Java", "Spring Boot", "SQL", "Git"],
     "Six semaines de formation puis une première mission avec un référent.", "Jeune diplômée ou jeune diplômé en informatique."),
    (4, "Commercial grands comptes IT", "CDI", "Ariana", "SENIOR", "SALES", ["Vente", "Banque"], ["Négociation", "Prospection", "CRM"],
     "Développer un portefeuille de douze clients dans la banque et l'assurance.", "5 ans d'expérience de la vente de services."),
    (5, "Développeur Laravel", "CDI", "Hammamet", "INTERMEDIATE", "IT", ["Backend", "E-commerce"], ["PHP", "Laravel", "MySQL", "REST"],
     "Faire évoluer le moteur de réservation et connecter de nouveaux partenaires.", "3 ans d'expérience en PHP et Laravel."),
    (5, "Développeur Vue.js", "CDD", "Hammamet", "INTERMEDIATE", "IT", ["Frontend", "Tourisme"], ["Vue.js", "JavaScript", "CSS", "Git"],
     "Refondre le parcours de réservation sur mobile, avec des tests auprès de voyageurs.", "2 ans d'expérience avec Vue.js."),
    (5, "Responsable relation client", "CDI", "Hammamet", "INTERMEDIATE", "SALES", ["Service client", "Tourisme"], ["Relation client", "Anglais", "Excel"],
     "Encadrer quatre conseillers, traiter les demandes sensibles et améliorer les réponses types.", "3 ans d'expérience en relation client, anglais courant."),
    (5, "Stage – marketing de contenu", "STAGE", "Hammamet", "JUNIOR", "MARKETING", ["Contenu", "Stage"], ["Rédaction", "Marketing digital"],
     "Écrire des guides de voyage et suivre leur référencement.", "Étudiante ou étudiant en marketing ou en lettres."),
    (6, "Développeur Python – supervision solaire", "CDI", "Sousse", "INTERMEDIATE", "IT", ["IoT", "Énergie"], ["Python", "PostgreSQL", "Docker", "Grafana"],
     "Collecter les mesures de 60 centrales, détecter les pannes et alerter les techniciens.", "3 ans d'expérience en Python."),
    (6, "Ingénieur électrique – centrales solaires", "CDI", "Sousse", "SENIOR", "ENGINEERING", ["Solaire", "Chantier"], ["Électrotechnique", "AutoCAD", "Gestion de projet"],
     "Dimensionner les installations, suivre les chantiers et valider les mises en service.", "5 ans d'expérience, permis B."),
    (6, "Data engineer – séries temporelles", "CDI", "Sousse", "INTERMEDIATE", "DATA", ["Big Data", "Énergie"], ["Python", "SQL", "Kafka", "Airflow"],
     "Construire la plateforme qui stocke et prépare les mesures de production.", "3 ans d'expérience en ingénierie de données."),
    (6, "Technicien de maintenance solaire", "CDI", "Gafsa", "JUNIOR", "PRODUCTION", ["Maintenance", "Terrain"], ["Électricité", "Maintenance"],
     "Assurer les visites préventives et les dépannages sur les sites du Sud.", "Formation technique en électricité, permis B."),
    (6, "Administrateur systèmes et réseaux", "CDI", "Sousse", "INTERMEDIATE", "IT", ["Infrastructure"], ["Linux", "Ansible", "Nginx", "Prometheus"],
     "Administrer les serveurs de supervision et sécuriser les liaisons avec les sites.", "3 ans d'expérience en administration Linux."),
    (7, "Data scientist", "CDI", "Tunis", "INTERMEDIATE", "DATA", ["IA", "Modélisation"], ["Python", "Machine Learning", "Pandas", "SQL"],
     "Construire des modèles de prévision de la demande et les expliquer aux métiers.", "3 ans d'expérience, à l'aise avec la statistique."),
    (7, "Data engineer senior", "CDI", "Tunis", "SENIOR", "DATA", ["Big Data", "ETL"], ["Python", "Spark", "Airflow", "Kafka", "SQL"],
     "Concevoir les plateformes de données de nos clients et accompagner les profils plus jeunes.", "5 ans d'expérience en ingénierie de données."),
    (7, "Consultante ou consultant Power BI", "CDI", "Tunis", "INTERMEDIATE", "DATA", ["BI", "Conseil"], ["Power BI", "SQL", "Excel"],
     "Recueillir les besoins, modéliser les données et livrer des tableaux de bord utilisés.", "2 ans d'expérience en informatique décisionnelle."),
    (7, "Ingénieur MLOps", "CDI", "Tunis", "SENIOR", "DATA", ["IA", "DevOps"], ["Python", "Docker", "Kubernetes", "TensorFlow", "CI/CD"],
     "Mettre les modèles en production, les surveiller et automatiser leur mise à jour.", "4 ans d'expérience entre données et exploitation."),
    (7, "Stage PFE – détection d'anomalies", "STAGE", "Tunis", "JUNIOR", "DATA", ["PFE", "IA"], ["Python", "Machine Learning", "Pandas"],
     "Comparer plusieurs méthodes de détection d'anomalies sur des données industrielles.", "Dernière année de master ou d'école d'ingénieurs."),
    (7, "Développeur full stack Python / React", "CDI", "Tunis", "INTERMEDIATE", "IT", ["Full stack", "Produit"], ["Python", "FastAPI", "React", "PostgreSQL"],
     "Construire l'application qui présente nos modèles aux clients.", "3 ans d'expérience en développement web."),
    (7, "Office manager", "CDI", "Tunis", "JUNIOR", "HR", ["Organisation", "Accueil"], ["Organisation", "Excel", "Anglais"],
     "Faire vivre le bureau : accueil, fournisseurs, déplacements, événements internes.", "1 an d'expérience, sens du service."),
]

# --------------------------------------------------------------------------- candidats

# métier -> (compétences, missions possibles, diplômes)
TRADES = {
    "Développeur Java": (["Java", "Spring Boot", "PostgreSQL", "Docker", "Git", "REST", "Microservices", "Kafka", "Hibernate"],
                         ["Développement d'API REST avec Java et Spring Boot", "Découpage d'une application Java en microservices", "Optimisation de requêtes PostgreSQL et revue de code"], "Génie logiciel"),
    "Développeur front-end": (["React", "TypeScript", "JavaScript", "CSS", "HTML", "Jest", "Tailwind CSS", "Vue.js", "Git"],
                              ["Développement d'interfaces React et TypeScript", "Refonte responsive et accessible d'un site", "Mise en place de tests Jest"], "Informatique"),
    "Développeur Angular": (["Angular", "TypeScript", "Java", "Spring Boot", "REST", "Git", "PostgreSQL"],
                            ["Portail client en Angular et TypeScript", "API Spring Boot consommées par Angular"], "Informatique"),
    "Data engineer": (["Python", "SQL", "Spark", "Airflow", "Kafka", "Docker", "PostgreSQL"],
                      ["Pipelines de données Python et Airflow", "Ingestion Kafka et traitements Spark"], "Ingénierie des données"),
    "Data scientist": (["Python", "Machine Learning", "Pandas", "SQL", "NumPy", "TensorFlow"],
                       ["Modèles de prévision avec Python et Pandas", "Segmentation de clients par Machine Learning"], "Data science"),
    "Data analyst": (["SQL", "Power BI", "Excel", "Python", "Pandas"],
                     ["Tableaux de bord Power BI pour la direction", "Analyses SQL et automatisation de rapports Excel"], "Business intelligence"),
    "Ingénieur DevOps": (["Docker", "Kubernetes", "Terraform", "CI/CD", "Linux", "AWS", "Prometheus", "Ansible"],
                         ["Déploiements Kubernetes et pipelines CI/CD", "Infrastructure AWS avec Terraform", "Supervision Prometheus"], "Réseaux et systèmes"),
    "Ingénieur cybersécurité": (["Cybersécurité", "Linux", "Python", "OAuth2", "JWT", "Bash"],
                                ["Audits de sécurité et tests d'intrusion", "Intégration OAuth2 et durcissement Linux"], "Sécurité des systèmes"),
    "Développeur PHP": (["PHP", "Laravel", "MySQL", "JavaScript", "Vue.js", "REST", "Git"],
                        ["Boutiques en ligne avec Laravel et MySQL", "Maintenance d'applications PHP"], "Informatique"),
    "Développeur mobile": (["Flutter", "Android", "Kotlin", "REST", "Git", "Figma"],
                           ["Applications Flutter publiées sur les stores", "Application Android en Kotlin"], "Génie logiciel"),
    "Designer UX/UI": (["Figma", "HTML", "CSS", "JavaScript"],
                       ["Conception de parcours et de maquettes Figma", "Création d'un design system"], "Design d'interaction"),
    "Ingénieur QA": (["Selenium", "Cypress", "Postman", "Jira", "JUnit", "Agile", "SQL"],
                     ["Automatisation de tests avec Selenium et Cypress", "Plans de tests et suivi Jira"], "Informatique"),
    "Développeur .NET": ([".NET", "C#", "Azure", "SQL Server", "Scrum", "Git"],
                         ["Applications métier C# et .NET", "Migration vers Azure"], "Génie logiciel"),
    "Développeur Go": (["Go", "PostgreSQL", "Docker", "Kubernetes", "Kafka", "REST"],
                       ["Services Go à fort trafic", "API REST et PostgreSQL"], "Génie logiciel"),
}
PEOPLE = """Amira Trabelsi|Mohamed Sassi|Yosra Hammami|Firas Jlassi|Mariem Khemiri|Aymen Bouaziz|Sarra Mhiri|Hamza Feki
Asma Ben Romdhane|Zied Gargouri|Ghada Zribi|Marwen Ayari|Khouloud Selmi|Achref Mathlouthi|Imen Dhouib|Houssem Baccar
Nesrine Cherif|Seif Bougatef|Wiem Jaziri|Rami Kammoun|Hajer Tlili|Bassem Oueslati|Siwar Mabrouk|Nizar Ghannouchi
Abir Louati|Malek Chaouch|Rahma Guesmi|Tarek Belkhiria|Eya Snoussi|Slim Abidi|Azza Kallel|Montassar Rezgui
Molka Ferjani|Jihed Sfar|Takwa Hadded|Aziz Letaief|Chiraz Boughanmi|Wassim Ghorbel|Donia Mzoughi|Helmi Arfaoui
Fatma Kraiem|Oussema Jemai|Lina Souissi|Kais Maaloul|Maha Bchir|Iheb Nasri|Rim Laabidi|Sofien Turki""".replace("\n", "|").split("|")
CITIES = ["Tunis", "Tunis", "Tunis", "Ariana", "Sfax", "Sousse", "La Marsa", "Nabeul", "Monastir", "Bizerte"]
EMPLOYERS = ["Nejma Santé", "Mirsal Paiement", "Hannibal Conseil IT", "Dataria", "Atelier Jasmin", "Pixel Studio", "Beta Soft", "Webline", "Appwork", "Soft Engineering"]
SCHOOLS = ["ESPRIT", "INSAT", "ENSI", "ISI", "ENIT", "ISET Sfax", "ISSAT Sousse", "FST"]


def candidate_specs():
    """Même format que seed_demo.CANDIDATES ; déterministe. L'année d'expérience va de 0 à 12 ans."""
    result, trades = [], list(TRADES)
    for index, person in enumerate(PEOPLE):
        r = random.Random(person)
        first, last = person.split(" ", 1)
        trade = trades[index % len(trades)]
        pool, missions, field = TRADES[trade]
        years = [0, 2, 3, 4, 5, 7, 9, 12][index % 8]
        skills = pool[:3] + r.sample(pool[3:], min(len(pool) - 3, r.randint(1, 4)))
        jobs, end, left = [], None, years
        for position, mission in enumerate(missions):
            if left <= 0:
                break
            span = left if position == len(missions) - 1 else min(left, r.randint(2, 4))
            year_end = 2026 - (years - left)
            jobs.append((trade, r.choice(EMPLOYERS), f"{year_end - span}-{r.randint(1, 9):02d}", end, mission))
            end, left = f"{year_end - span}-01", left - span
        if not jobs:
            jobs = [(f"{trade} (stage)", r.choice(EMPLOYERS), "2026-02", "2026-07", missions[0])]
        title = trade if years < 7 else f"{trade} senior"
        degree = "Licence" if index % 3 == 0 else "Master" if index % 3 == 1 else "Diplôme d'ingénieur"
        result.append((first, last, r.choice(CITIES), title, skills, jobs, [(f"{degree} {field}", r.choice(SCHOOLS), 2026 - years)],
                       ["Français", "Anglais"] + (["Arabe"] if index % 2 else [])))
    return result


def email_of(spec):
    return f"{slug(spec[0])}.{slug(spec[1])}@smartrecruit.test"


def create_candidate(spec):
    """Compte, profil, CV analysé par l'IA puis repris dans le profil, comme le ferait le candidat."""
    first, last, city, title, skills, experiences, education, languages = spec
    email, r = email_of(spec), random.Random(spec[1])
    headers = account(email, "CANDIDATE")
    if call("GET", "/users/candidates/me", headers=headers).json().get("cvAnalysisStatus") != "DONE":
        body = {"firstName": first, "lastName": last, "email": email, "location": city, "languages": languages,
                "phone": f"+216 {r.randint(20, 58)} {r.randint(100, 999)} {r.randint(100, 999)}"}
        send("PUT", "/users/candidates/me", headers, json=body | {"skills": skills, "experiences": [], "education": []})
        pdf = demo.cv_pdf(first, last, city, title, skills, experiences, education, languages)
        send("POST", "/users/candidates/me/cv", headers, expected=(200, 201, 202), files={"file": ("cv.pdf", io.BytesIO(pdf), "application/pdf")})
        for _ in range(60):
            if call("GET", "/users/candidates/me", headers=headers).json().get("cvAnalysisStatus") in ("DONE", "FAILED"):
                break
            time.sleep(1)
        suggestions = send("GET", "/users/candidates/me/cv-suggestions", headers)
        if suggestions.status_code == 200:
            read = suggestions.json()
            send("PUT", "/users/candidates/me", headers, json=body | {key: read[key] for key in ("skills", "experiences", "education", "languages")})
    return email, headers, set(skills)


# --------------------------------------------------------------------------- textes

COVER_LETTERS = demo.COVER_LETTERS + [
    "Bonjour,\n\nCe qui m'attire dans ce poste, c'est la responsabilité d'un produit de bout en bout. Dans mon poste actuel, j'ai réduit de moitié "
    "le temps de réponse de notre service principal et je serais heureux de vous expliquer comment.\n\nCordialement",
    "Bonjour,\n\nJ'ai lu les témoignages de votre équipe et je me reconnais dans votre façon de travailler. Je cherche un poste stable, "
    "où continuer à apprendre et transmettre à mon tour.\n\nBien cordialement",
]
CONVERSATIONS = [
    [(False, "Bonjour, merci pour votre candidature. Seriez-vous disponible pour un premier échange de 20 minutes cette semaine ?"),
     (True, "Bonjour, merci pour votre retour ! Je suis disponible jeudi après 16 h ou vendredi matin."),
     (False, "Parfait, disons vendredi à 10 h. Je vous appellerai au numéro indiqué dans votre profil."), (True, "C'est noté, à vendredi.")],
    [(False, "Bonjour, votre profil nous intéresse. Pouvez-vous nous préciser votre préavis actuel ?"),
     (True, "Bonjour, mon préavis est de deux mois, négociable à un mois selon la passation."), (False, "Merci, c'est compatible avec notre calendrier.")],
    [(True, "Bonjour, je me permets de vous relancer : avez-vous une idée du calendrier pour ce poste ?"),
     (False, "Bonjour, nous terminons l'étude des dossiers cette semaine. Vous aurez une réponse avant lundi."), (True, "Merci beaucoup pour cette réponse rapide.")],
]
OPINIONS = [
    ((5, 4, 5, 4), "Très bonne maîtrise technique, exemples concrets et questions pertinentes sur l'équipe.", "FAVORABLE"),
    ((4, 4, 4, 5), "Raisonnement clair, reconnaît ce qu'il reste à apprendre. S'intégrerait bien.", "FAVORABLE"),
    ((3, 4, 5, 4), "Motivation évidente, mais expérience encore courte en production. À revoir avec l'équipe.", "RESERVE"),
    ((2, 3, 3, 3), "Les bases sont là, le niveau attendu sur ce poste ne l'est pas encore.", "DEFAVORABLE"),
]
TEMPLATES = [
    ("Premier contact", "Bonjour,\n\nVotre candidature a retenu notre attention. Seriez-vous disponible cette semaine pour un échange de 20 minutes ?\n\nBien cordialement"),
    ("Demande de précisions", "Bonjour,\n\nPouvez-vous nous indiquer votre préavis et vos prétentions salariales ?\n\nMerci d'avance"),
    ("Réponse négative", "Bonjour,\n\nMerci du temps que vous nous avez accordé. Nous avons retenu un profil plus proche du poste. Nous gardons votre dossier avec votre accord.\n\nBien cordialement"),
]
FAQ = [
    ("Comment mon score de compatibilité est-il calculé ?", "Le score sur 100 compare votre CV à l'offre selon trois critères : compétences, expérience et formation. Ouvrez une offre puis « Voir mon score » pour lire le détail et ce qui manque."),
    ("Qui peut voir mon profil ?", "Les recruteurs des offres auxquelles vous postulez. Si vous activez la CVthèque dans votre profil, les autres recruteurs peuvent aussi vous trouver ; chaque consultation est enregistrée."),
    ("Puis-je retirer une candidature ?", "Oui, depuis « Mes candidatures », tant que le recruteur n'a pas pris sa décision."),
    ("Comment supprimer mon compte et mes données ?", "Dans « Mon profil », rubrique « Mes données » : vous pouvez télécharger vos données ou supprimer définitivement votre compte."),
    ("Mon CV n'a pas été bien lu, que faire ?", "Préférez un PDF avec du texte sélectionnable. Vous pouvez toujours corriger les informations proposées avant de les enregistrer."),
    ("Combien d'offres puis-je publier ?", "Trois offres en ligne avec l'offre Gratuite, sans limite avec l'offre Premium. Voir « Abonnement »."),
    ("Comment inviter un collègue recruteur ?", "Ouvrez « Équipe » puis « Inviter ». Votre collègue reçoit un e-mail avec un lien valable quelques jours."),
    ("Comment se passe un entretien en visio ?", "Il a lieu dans SmartRecruit, sans logiciel à installer. Le bouton « Rejoindre l'entretien » s'active 15 minutes avant l'heure."),
]
SUPPORT = [
    ("Je ne retrouve pas mon ancienne candidature", "Bonjour, j'ai postulé en début d'année et je ne vois plus ma candidature. Est-ce normal ?", "RESOLVED", "Bonjour, l'offre a été clôturée : votre candidature reste visible dans « Mes candidatures », avec le filtre « Toutes »."),
    ("Changer mon adresse e-mail", "Bonjour, je change d'opérateur et je voudrais utiliser une autre adresse. Comment faire ?", "IN_PROGRESS", "Bonjour, nous vérifions votre demande et revenons vers vous sous 48 h."),
    ("Mon CV reste en cours d'analyse", "Bonjour, l'analyse de mon CV n'a pas abouti hier soir. Dois-je le déposer à nouveau ?", "OPEN", None),
    ("Facture pour l'offre Premium", "Bonjour, pouvez-vous m'indiquer où télécharger la facture de notre abonnement ?", "OPEN", None),
]
REVIEWS = demo.REVIEWS + [
    ("Une équipe accueillante, et un exercice technique proche du vrai travail.", {"PROCESS": 5, "COMMUNICATION": 4, "TRANSPARENCY": 5, "WELCOME": 5}),
    ("Processus un peu long, quatre étapes pour un poste junior.", {"PROCESS": 2, "COMMUNICATION": 4, "TRANSPARENCY": 4, "WELCOME": 4}),
]
# offre -> (compétence, questions : (texte, bonne réponse, autres réponses))
TESTS = {
    "Développeur Java Spring Boot – dossier patient": ("Java", [
        ("Quelle annotation déclare un contrôleur REST avec Spring ?", "@RestController", ["@Service", "@Entity"]),
        ("Que garantit le mot-clé « final » sur une variable locale ?", "Elle n'est affectée qu'une fois", ["Son contenu est immuable", "Elle est partagée entre threads"]),
        ("Quelle collection n'accepte pas de doublon ?", "Set", ["List", "Deque"]),
        ("Quel code HTTP signale une création réussie ?", "201", ["200", "409"]),
        ("Que fait @Transactional en cas d'exception non vérifiée ?", "Elle annule la transaction", ["Elle valide la transaction", "Elle relance la méthode"])]),
    "Développeuse ou développeur React – espace soignant": ("React", [
        ("À quoi sert la propriété « key » dans une liste ?", "À identifier chaque élément entre deux rendus", ["À trier la liste", "À styliser l'élément"]),
        ("Quand s'exécute un effet dont le tableau de dépendances est vide ?", "Après le premier rendu", ["À chaque rendu", "Jamais"]),
        ("Quel type TypeScript refuse toute opération avant vérification ?", "unknown", ["any", "void"]),
        ("Quel élément HTML convient à une action ?", "button", ["div", "span"])]),
    "Data scientist": ("Python", [
        ("Que mesure le rappel ?", "La part des vrais positifs retrouvés", ["La part d'erreurs", "Le temps de calcul"]),
        ("Pourquoi séparer un jeu de test ?", "Pour mesurer la généralisation", ["Pour accélérer l'apprentissage", "Pour équilibrer les classes"]),
        ("Quelle méthode Pandas regroupe des lignes ?", "groupby", ["pivot", "melt"]),
        ("Quel phénomène décrit un modèle qui apprend le bruit ?", "Le surapprentissage", ["La régularisation", "La convergence"])]),
    "Ingénieur DevOps / SRE": ("Kubernetes", [
        ("Quel objet Kubernetes maintient un nombre de pods ?", "Deployment", ["Service", "ConfigMap"]),
        ("À quoi sert une readinessProbe ?", "À ne router du trafic que vers un pod prêt", ["À redémarrer le nœud", "À chiffrer le trafic"]),
        ("Quelle commande Terraform montre les changements à venir ?", "terraform plan", ["terraform init", "terraform fmt"]),
        ("Que désigne un SLO ?", "Un objectif de niveau de service", ["Un journal système", "Un type de volume"])]),
}
USUAL_APPLICATIONS = [
    ("Développeur Java Spring Boot – dossier patient", ["IN_REVIEW", "INTERVIEW"]), ("Développeur full stack Angular / Java", ["IN_REVIEW"]),
    ("Développeur Java / Oracle – suivi des expéditions", []), ("Architecte Java microservices", ["IN_REVIEW", "INTERVIEW", "REJECTED"])]
EVENTS = [
    (0, "Job dating e-santé", 9, 14, "Siège, Les Berges du Lac, Tunis", None, 40, "Dix minutes avec chaque équipe, puis une visite du plateau. Venez avec vos questions, pas forcément avec un CV."),
    (1, "Meetup : construire un paiement fiable", 16, 17, None, "https://visio.example.com/mirsal-meetup", 120, "Trois ingénieurs racontent leur dernier incident et ce qu'ils ont changé ensuite. Échanges ouverts."),
    (4, "Journée portes ouvertes à Ariana", 23, 9, "Technopole El Ghazala, bâtiment B", None, 60, "Présentation des missions, rencontre avec les consultants et entretiens sur place."),
    (7, "Atelier données : du notebook à la production", 30, 15, "Les Berges du Lac 2, Tunis", None, 25, "Un atelier pratique de deux heures, ouvert aux étudiants et aux personnes en reconversion."),
]

# --------------------------------------------------------------------------- remplissage


def configure_demo():
    """Donne ces entreprises et ces offres aux fonctions de seed_demo, qui savent déjà les créer."""
    demo.COMPANIES[:] = [{"email": f"{slug(team[0][0])}.{slug(team[0][1])}@{slug(name).replace('.', '-')}.test", "name": name, "sector": sector,
                          "description": text, "benefits": benefits} for name, sector, text, benefits, _, team in COMPANIES]
    demo.COMPANY_PAGES[:] = [company[4] for company in COMPANIES]
    demo.JOBS[:] = [(company, title, contract, city, level, skills, missions) for company, title, contract, city, level, _, _, skills, missions, _ in JOBS]
    demo.CATEGORIES.update({job[1]: job[5] for job in JOBS})
    demo.TAGS.update({job[1]: job[6] for job in JOBS})
    for category in ("MARKETING", "SALES", "FINANCE", "HR", "ENGINEERING", "PRODUCTION", "LOGISTICS"):
        demo.COVER_COLORS.setdefault(category, ((124, 45, 18), (253, 186, 116)))
    demo.RECRUITER_PROFILES[:] = [(*company[5][0], f"+216 71 900 {100 + i}") for i, company in enumerate(COMPANIES)]
    demo.COVER_LETTERS[:] = COVER_LETTERS
    demo.CANDIDATES[:] = candidate_specs()


def seed_offer_details(owners, job_ids):
    offer = "Contrat stable, matériel au choix, budget de formation annuel et deux jours de télétravail quand le poste le permet."
    for company, title, *_, profile in JOBS:
        send("PATCH", f"/jobs/{job_ids[title]}", owners[company][0], json={"profile": profile, "offer": offer})


def seed_teams(owners):
    """Collègues recruteurs, rattachés par le lien d'invitation reçu par e-mail."""
    teams = []
    for (headers, company), spec in zip(owners, COMPANIES):
        members = [headers]
        for first, last, job_title in spec[5][1:]:
            email = f"{slug(first)}.{slug(last)}@{slug(spec[0]).replace('.', '-')}.test"
            colleague = account(email, "RECRUITER")
            if call("GET", "/users/companies/me", headers=colleague).status_code != 200:
                send("POST", f"/users/companies/{company['id']}/invitations", headers, json={"email": email})
                token = mailhog.token_in(mailhog.wait_for(email, mailhog.INVITATION_SUBJECT), "accept-invitation")
                send("POST", "/users/companies/invitations/accept", colleague, json={"token": token})
            send("PUT", "/users/recruiters/me", colleague, json={"firstName": first, "lastName": last, "jobTitle": job_title, "phone": None, "photoUrl": None,
                                                               "linkedinUrl": None, "bio": f"{job_title} chez {spec[0]}."})
            members.append(colleague)
        teams.append(members)
        existing = {t["name"] for t in send("GET", "/applications/message-templates", headers).json()}
        for name, content in TEMPLATES:
            if name not in existing:
                send("POST", "/applications/message-templates", headers, json={"name": name, "content": content})
        send("PUT", "/users/recruiters/me/settings", headers, json={
            "signature": f"{spec[5][0][0]} {spec[5][0][1]}\n{spec[5][0][2]}, {spec[0]}", "mutedInApp": [], "mutedEmail": [], "language": "fr", "timeZone": "Africa/Tunis",
            "availability": [{"day": day, "start": "09:00", "end": "12:00"} for day in (1, 2, 4)] + [{"day": 3, "start": "14:00", "end": "17:00"}]})
    return teams


def seed_tests(owners, job_ids):
    by_title = {job[1]: job for job in JOBS}
    for title, (skill, questions) in TESTS.items():
        headers = owners[by_title[title][0]][0]
        if call("GET", f"/jobs/{job_ids[title]}/test", headers=headers).status_code == 200:
            continue
        send("PUT", f"/jobs/{job_ids[title]}/test", headers, json={"durationMinutes": 20, "passScore": 60, "skill": skill, "questions": [
            {"text": text, "options": sorted([right, *wrong]), "correct": sorted([right, *wrong]).index(right)} for text, right, wrong in questions]})


def take_tests(applications, job_ids):
    """Les candidats passent le test de l'offre ; deux sur trois connaissent presque toutes les réponses."""
    rights = {text: right for _, questions in TESTS.values() for text, right, _ in questions}
    tested = {job_ids[title] for title in TESTS}
    taken = 0
    for index, (_, application, candidate) in enumerate(applications):
        if application["jobId"] not in tested or application["status"] == "WITHDRAWN" or index % 5 == 0:
            continue
        started = send("POST", f"/jobs/{application['jobId']}/test/start", candidate)
        if started.status_code != 200:
            continue
        luck = 0.92 if index % 3 else 0.45
        answers = {}
        for question in started.json()["questions"]:
            right = question["options"].index(rights[question["text"]])
            answers[question["id"]] = right if rng.random() < luck else (right + 1) % len(question["options"])
        taken += send("POST", f"/jobs/{application['jobId']}/test/submit", candidate, json={"answers": answers}).status_code == 200
    return taken


def all_applications(candidates, job_ids):
    """[(entreprise, candidature, en-têtes du candidat)] des offres de ce script, toujours dans le même ordre : la suite choisit par rang."""
    companies = {job_ids[job[1]]: job[0] for job in JOBS}
    rank = {job_ids[job[1]]: position for position, job in enumerate(JOBS)}
    return [(companies[a["jobId"]], a, headers) for _, headers, _ in candidates
            for a in sorted((a for a in call("GET", "/applications/me", headers=headers).json() if a["jobId"] in companies), key=lambda a: rank[a["jobId"]])]


def seed_exchanges(teams, applications):
    """Messagerie, puis avis de l'équipe sur les entretiens."""
    messages = evaluations = 0
    for index, (company, application, candidate) in enumerate(applications):
        url, team = f"/applications/{application['id']}", teams[company]
        if application["status"] in ("IN_REVIEW", "INTERVIEW", "ACCEPTED") and index % 3 != 1:
            thread = call("GET", f"{url}/messages", headers=candidate).json()
            if not (thread.get("messages", thread.get("content")) if isinstance(thread, dict) else thread):
                for from_candidate, content in CONVERSATIONS[index % len(CONVERSATIONS)]:
                    messages += send("POST", f"{url}/messages", candidate if from_candidate else team[0], json={"content": content}).status_code in (200, 201)
        if application["status"] in ("INTERVIEW", "ACCEPTED"):
            for position, member in enumerate(team):
                pick = 0 if application["status"] == "ACCEPTED" else (index + position) % len(OPINIONS)
                scores, opinion, recommendation = OPINIONS[pick]
                evaluations += send("PUT", f"{url}/evaluations/me", member, json={
                    "scores": dict(zip(("TECHNICAL_SKILLS", "COMMUNICATION", "MOTIVATION", "CULTURE_FIT"), scores)),
                    "opinion": opinion, "recommendation": recommendation}).status_code in (200, 201)
    return messages, evaluations


def seed_candidate_activity(candidates, job_ids, owners):
    jobs = list(demo.JOBS)
    for index, ((email, headers, skills), spec) in enumerate(zip(candidates, demo.CANDIDATES)):
        close = [job for job in jobs if set(job[5]) & skills]
        r = random.Random(email)  # même tirage à chaque exécution
        for job in r.sample(close, min(len(close), r.randint(1, 4))):
            send("PUT", f"/jobs/{job_ids[job[1]]}/saved", headers)
        if index % 2 == 0 and not call("GET", "/jobs/alerts", headers=headers).json():
            send("POST", "/jobs/alerts", headers, json={"name": f"{spec[4][0]} à {spec[2]}", "location": spec[2], "skills": [spec[4][0]]})
        if index % 3 == 0:
            name = slug(f"{spec[0]} {spec[1]}").replace(".", "-")
            send("PUT", "/users/candidates/me/portfolio", headers, json={
                "slug": name, "published": True, "githubUrl": f"https://github.com/{name}-demo", "linkedinUrl": f"https://www.linkedin.com/in/{name}-demo", "websiteUrl": None,
                "projects": [{"title": f"Projet {spec[4][0]}", "description": f"{spec[5][0][4]}. Projet mené de la conception à la mise en ligne.", "url": None, "technologies": spec[4][:4]}],
                "sections": ["ABOUT", "SKILLS", "EXPERIENCES", "EDUCATION", "LANGUAGES"]})
    for (_, headers, _), title, reason, comment in (
            (candidates[5], "Commercial grands comptes IT", "MISLEADING", "La rémunération annoncée au téléphone n'est pas celle de l'offre."),
            (candidates[9], "Office manager", "DISCRIMINATION", "Le texte laisse entendre une préférence d'âge.")):
        send("POST", f"/jobs/{job_ids[title]}/reports", headers, json={"reason": reason, "comment": comment})


def seed_sourcing(teams, job_ids):
    """Vivier, invitations à postuler et cooptations."""
    for company, team in enumerate(teams):
        headers = team[0]
        lists = {x["name"]: x["id"] for x in send("GET", "/users/talent-lists", headers).json()}
        for name in ("À recontacter au printemps", "Profils seniors"):
            if name not in lists:
                lists[name] = send("POST", "/users/talent-lists", headers, json={"name": name}).json().get("id")
        title = next(job[1] for job in JOBS if job[0] == company)
        found = send("GET", f"/jobs/{job_ids[title]}/recommended-candidates", headers)
        people = found.json() if found.status_code == 200 else []
        people = people.get("content", people.get("candidates", [])) if isinstance(people, dict) else people
        ids = [p.get("candidateId") or p.get("id") or p.get("candidate", {}).get("id") for p in people][:5]
        for position, candidate_id in enumerate(filter(None, ids)):
            target = lists["Profils seniors" if position % 2 else "À recontacter au printemps"]
            send("PUT", f"/users/talent-lists/{target}/candidates/{candidate_id}", headers, json={"tags": [["Disponible", "Bon échange"], ["À relancer"]][position % 2]})
            if position < 2:
                send("PUT", f"/jobs/{job_ids[title]}/invitations/{candidate_id}", headers)
        send("POST", "/applications/referrals", team[-1], json={"jobId": job_ids[title], "email": f"ancien.collegue{company}@smartrecruit.test",
                                                              "message": "Nous avons travaillé ensemble deux ans, ce poste est fait pour toi."})


def seed_events(owners, job_ids, candidates):
    for company, title, days, hour, location, url, capacity, text in EVENTS:
        headers = owners[company][0]
        mine = send("GET", "/events/company", headers).json()
        mine = mine.get("content", []) if isinstance(mine, dict) else mine
        event = next((e for e in mine if e["title"] == title), None)
        if event is None:
            day = dt.datetime.now(dt.timezone.utc).date() + dt.timedelta(days=days)
            event = send("POST", "/events", headers, json={"title": title, "description": text, "startsAt": f"{day}T{hour:02d}:00:00Z", "location": location, "onlineUrl": url,
                                                          "capacity": capacity, "jobIds": [job_ids[j[1]] for j in JOBS if j[0] == company][:4]}).json()
        for _, candidate, _ in random.Random(title).sample(candidates, min(capacity - 5, 18)):
            send("PUT", f"/events/{event['id']}/registration", candidate)


def seed_usual_accounts():
    """Comptes de seed_demo.py, s'ils existent : Premium et profil recruteur ; pour le candidat, profil complet."""
    names = [("Nadia", "Karray"), ("Mehdi", "Jebali"), ("Salma", "Bouzid"), ("Karim", "Triki"), ("Leila", "Mansour")]
    for index, (first, last) in enumerate(names):
        headers = login(f"recruteur{index + 1 if index else ''}@smartrecruit.test")
        company = call("GET", "/users/companies/me", headers=headers) if headers else None
        if company is not None and company.status_code == 200:
            send("PUT", f"/users/companies/{company.json()['id']}/plan", headers, json={"plan": "PREMIUM"})
            if call("GET", "/users/recruiters/me", headers=headers).status_code == 404:
                send("PUT", "/users/recruiters/me", headers, json={"firstName": first, "lastName": last, "jobTitle": "Responsable recrutement", "phone": None,
                                                                 "photoUrl": None, "linkedinUrl": None, "bio": "Je suis vos candidatures de bout en bout."})
    headers = login("candidat@smartrecruit.test")
    if headers is None:
        return
    if not call("GET", "/users/candidates/me", headers=headers).json().get("headline"):
        send("PATCH", "/users/candidates/me", headers, json={
            "headline": "Ingénieur logiciel Java, spécialiste Spring Boot", "about": "Quatre ans de microservices Java, du modèle de données à la mise en production.",
            "softSkills": ["Rigueur", "Écoute", "Autonomie"], "interests": ["Randonnée", "Échecs"],
            "certifications": [{"name": "Certification Java", "issuer": "Organisme de démonstration", "issuedAt": "2025-03-10", "expiresAt": None}]})
        send("PUT", "/users/candidates/me/photo", headers, files={"file": ("photo.png", demo.portrait(2), "image/png")})
        send("PUT", "/users/candidates/me/preferences", headers, json={
            "targetTitles": ["Développeur Java"], "contractTypes": ["CDI"], "expectedSalary": 3000, "remote": ["HYBRID", "REMOTE"], "locations": ["Tunis"],
            "willingToRelocate": False, "availability": "ACTIVE", "availableFrom": None, "noticePeriodWeeks": 8})


def seed_support(admin, candidates, owners):
    known = {a["question"] for a in send("GET", "/support/faq", admin).json()}
    for question, answer in FAQ:
        if question not in known:
            send("POST", "/support/faq", admin, json={"question": question, "answer": answer})
    authors = [candidates[3][1], candidates[11][1], candidates[20][1], owners[3][0]]
    for headers, (subject, message, status, reply) in zip(authors, SUPPORT):
        mine = send("GET", "/support/requests/me", headers).json()
        if any(r["subject"] == subject for r in (mine.get("content", []) if isinstance(mine, dict) else mine)):
            continue
        request = send("POST", "/support/requests", headers, json={"subject": subject, "message": message})
        if status != "OPEN" and request.status_code in (200, 201):
            send("PATCH", f"/support/requests/{request.json()['id']}", admin, json={"status": status, "reply": reply})


def seed_reviews(admin, applications):
    posted = []
    for _, application, headers in applications:
        if application["status"] in ("ACCEPTED", "REJECTED"):
            comment, ratings = REVIEWS[len(posted) % len(REVIEWS)]
            response = send("POST", f"/applications/{application['id']}/review", headers, json={"ratings": ratings, "comment": comment})
            if response.status_code == 201:
                posted.append(response.json()["id"])
    for review_id in posted[:-3]:  # les derniers attendent l'administrateur
        send("PATCH", f"/applications/reviews/{review_id}/moderation", admin, json={"status": "PUBLISHED"})
    return len(posted)


# --------------------------------------------------------------------------- dates


def spread_dates(company_ids, emails):
    """Étale l'activité du jour sur trois mois. Ne touche que ces entreprises et ces comptes, et seulement ce qui date de moins d'un jour."""
    ids = ",".join(f"'{i}'" for i in company_ids)
    mails = ",".join(f"'{e}'" for e in emails)
    h = "abs(hashtext({}::text))".format
    run = lambda database, sql: subprocess.run(  # noqa: E731
        ["docker", "exec", "-i", PG_CONTAINER, "psql", "-U", "smartrecruit", "-d", database, "-v", "ON_ERROR_STOP=1", "-qAt"],
        input=sql, text=True, encoding="utf-8", capture_output=True, check=True).stdout.strip()
    # Une candidature avancée a au moins 20 jours : chaque étape a pris de 2 à 6 jours.
    run("application_db", f"""begin;
        create temp table moved as select id, now() - interval '1 day' * (case when status in ('RECEIVED','WITHDRAWN') then 1 + {h('id')} % 24 else 20 + {h('id')} % 65 end)
            - interval '1 minute' * ({h('job_id')} % 600) as started from applications where company_id in ({ids}) and applied_at > now() - interval '1 day';
        update applications a set applied_at = m.started from moved m where a.id = m.id;
        update application_status_history s set changed_at = least(now() - interval '2 hours', m.started + interval '1 day' * s.position * (2 + {h('m.id')} % 5)) from moved m where s.application_id = m.id;
        update applications a set interview_scheduled_at = (select max(changed_at) from application_status_history s where s.application_id = a.id) - interval '1 day'
            from moved m where a.id = m.id and a.status in ('ACCEPTED','REJECTED') and a.interview_scheduled_at is not null;
        create temp table mine as select id, applied_at as started from applications where company_id in ({ids});
        create temp table talks as select application_id, min(sent_at) as first from application_messages
            where application_id in (select id from mine) group by 1 having min(sent_at) > now() - interval '1 day';
        update application_messages x set sent_at = least(now() - interval '1 hour', m.started + interval '2 days') + (x.sent_at - t.first) * 60
            from mine m, talks t where x.application_id = m.id and t.application_id = m.id;
        update application_notes x set created_at = m.started + interval '3 days'
            from mine m where x.application_id = m.id and x.created_at > now() - interval '1 day' and m.started < now() - interval '3 days';
        update interview_evaluations x set created_at = m.started + interval '15 days', updated_at = m.started + interval '15 days'
            from mine m where x.application_id = m.id and x.created_at > now() - interval '1 day';
        update company_reviews x set created_at = now() - interval '1 day' * (1 + {h('x.id')} % 12), moderated_at = moderated_at - interval '5 hours'
            from mine m where x.application_id = m.id and x.created_at > now() - interval '1 day';
        commit;""")
    oldest = run("application_db", f"select job_id || ',' || min(applied_at) from applications where company_id in ({ids}) group by job_id").splitlines()
    values = ",".join("('{}'::uuid,'{}'::timestamptz)".format(*line.split(",", 1)) for line in oldest) or "(null::uuid,null::timestamptz)"
    # updated_at = maintenant : l'index de recherche relit les offres modifiées.
    run("job_db", f"""update jobs j set published_at = coalesce((select f.first from (values {values}) f(id, first) where f.id = j.id), now()) - interval '1 day' * (2 + {h('j.id')} % 12),
        updated_at = now() where company_id in ({ids}) and published_at > now() - interval '1 day';""")
    run("auth_db", f"update accounts set created_at = now() - interval '1 day' * (100 + {h('id')} % 200) where email in ({mails}) and created_at > now() - interval '1 day'")
    run("user_db", f"""update candidate_profiles set created_at = now() - interval '1 day' * (100 + {h('id')} % 200) where email in ({mails}) and created_at > now() - interval '1 day';
        update companies set plan_since = now() - interval '1 day' * (120 + {h('id')} % 200) where id in ({ids}) and plan_since > now() - interval '1 day'""")


def main():
    demo.wait_for_services()
    admin = login(*demo.ADMIN) or sys.exit("connexion administrateur impossible : renseigner ADMIN_EMAIL et ADMIN_PASSWORD")
    configure_demo()
    owners, job_ids = demo.seed_companies_and_jobs()
    demo.seed_recruiter_profiles(owners)
    seed_offer_details(owners, job_ids)
    teams = seed_teams(owners)
    seed_tests(owners, job_ids)
    print(f"{len(owners)} entreprises, {sum(map(len, teams))} recruteurs, {len(job_ids)} offres", flush=True)

    with ThreadPoolExecutor(4) as pool:
        candidates = list(pool.map(create_candidate, demo.CANDIDATES))
    demo.seed_preferences(candidates)
    demo.seed_skill_levels(candidates)
    demo.seed_rich_profiles(candidates)
    print(f"{len(candidates)} candidats avec CV analysé", flush=True)

    usual = login("candidat@smartrecruit.test")  # le candidat habituel postule aussi à ces offres
    if usual and not all_applications([("", usual, set())], job_ids):
        for title, steps in USUAL_APPLICATIONS:
            created = send("POST", "/applications", usual, json={"jobId": job_ids[title], "coverLetter": COVER_LETTERS[3]})
            company = next(job[0] for job in JOBS if job[1] == title)
            for step in steps if created.status_code == 201 else []:
                send("PATCH", f"/applications/{created.json()['id']}/status", owners[company][0], json={"status": step, "message": demo.DECISION_MESSAGES[step]}
                     | ({"interview": demo.interview_slot()} if step == "INTERVIEW" else {}))
    print(f"{demo.seed_applications(job_ids, candidates, owners)} candidatures", flush=True)
    candidates += [("candidat@smartrecruit.test", usual, {"Java", "Spring Boot"})] if usual else []
    applications = all_applications(candidates, job_ids)
    print("{} messages, {} évaluations d'entretien".format(*seed_exchanges(teams, applications)), flush=True)
    print(f"{take_tests(applications, job_ids)} tests techniques passés, {seed_reviews(admin, applications)} avis", flush=True)
    seed_candidate_activity(candidates, job_ids, owners)
    seed_sourcing(teams, job_ids)
    seed_events(owners, job_ids, candidates)
    seed_support(admin, candidates, owners)
    seed_usual_accounts()
    if PG_CONTAINER:
        recruiters = [f"{slug(f)}.{slug(n)}@{slug(c[0]).replace('.', '-')}.test" for c in COMPANIES for f, n, _ in c[5]]
        spread_dates([company["id"] for _, company in owners], [email for email, _, _ in candidates] + recruiters)
    print(f"{len(refused)} appel(s) refusé(s)")
    for line in sorted(set(refused)):
        print("  ", line)
    print(f"Recruteur : {demo.COMPANIES[0]['email']} ; candidat : {candidates[0][0]} ; mot de passe : voir l'en-tête de ce script")


if __name__ == "__main__":
    main()
