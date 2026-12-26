"""Vocabulaire de seed_masse.py : métiers, secteurs, entreprises, prénoms, phrases. Tout est fictif."""

WOMEN = """Amira Yosra Mariem Sarra Asma Ghada Khouloud Imen Nesrine Wiem Hajer Siwar Abir Rahma Eya Azza Molka Takwa Chiraz Donia Fatma Lina Maha Rim
Ines Nour Salma Rania Emna Aya Chaima Lamia Olfa Syrine Meriem Hela Dorra Leila Wafa Nadia Sonia Samia Hanen Sana Amel Rihab Marwa Oumaima Ibtissem Jihene
Cyrine Farah Malak Yasmine Manel Nada Sabrine Ons Feryel Hiba""".split()
MEN = """Mohamed Firas Aymen Hamza Zied Marwen Achref Houssem Seif Rami Bassem Nizar Malek Tarek Slim Montassar Jihed Aziz Wassim Helmi Oussema Kais Iheb Sofien
Sami Mehdi Amine Karim Walid Hatem Oussama Fares Bilel Taher Skander Anis Yassine Moncef Ghassen Ilyes Mourad Hichem Khalil Nader Lotfi Riadh Fedi Skouri Adem
Rayen Youssef Ahmed Anouar Chiheb Elyes Haythem Majdi Nabil Raouf Wael""".replace("Skouri ", "").split()
FAMILY_NAMES = """Trabelsi Sassi Hammami Jlassi Khemiri Bouaziz Mhiri Feki Gargouri Zribi Ayari Selmi Mathlouthi Dhouib Baccar Cherif Bougatef Jaziri Kammoun Tlili
Oueslati Mabrouk Ghannouchi Louati Chaouch Guesmi Belkhiria Snoussi Abidi Kallel Rezgui Ferjani Sfar Hadded Letaief Boughanmi Ghorbel Mzoughi Arfaoui Kraiem Jemai
Souissi Maaloul Bchir Nasri Laabidi Turki Gharbi Khelifi Mansouri Chaabane Haddad Zouari Bouzid Dridi Lakhal Ferchichi Marzouki Rekik Saidi Slimani Karray Mejri
Belhadj Gharsalli Triki Hamdi Ayadi Chebbi Ourari Jebali Boukadida Zghal Ellouze Masmoudi Chtourou Abdelkefi Fourati Bahri Miled Nefzi Riahi Brahmi Hajji Amri
Bouslama Chouchane Essid Fekih Ghazouani Issaoui Jendoubi Kefi Lahmar Messaoudi Naffeti Rahmouni Saadi Tounsi Yahyaoui Zaidi Mbarek Hidri Bejaoui Ouni""".split()

# ville -> poids
CITIES = {"Tunis": 30, "Ariana": 12, "Sfax": 14, "Sousse": 12, "La Marsa": 6, "Ben Arous": 7, "Monastir": 5, "Nabeul": 5, "Bizerte": 4, "Gabès": 3, "Kairouan": 2, "Gafsa": 2, "Mahdia": 2}
SCHOOLS = {"IT": ["ESPRIT", "INSAT", "ENSI", "ISI", "ISET Sfax", "ISSAT Sousse", "FST", "ENIS"], "ENG": ["ENIT", "ENIS", "ENIM", "ESPRIT", "ISET Nabeul", "INSAT"],
           "BIZ": ["IHEC Carthage", "ISG Tunis", "FSEG Tunis", "ESSEC Tunis", "FSEGS Sfax", "ISET Radès"], "HUM": ["FSJPS Tunis", "ISLT", "FLSH Sousse", "ISEFC", "IPSI La Manouba"],
           "CARE": ["ISSTE Tunis", "ISSI Sousse", "ISSI Sfax", "ISTMT"]}


def _t(cat, m, f, school, degree, skills, missions, pay=1.0):
    return {"cat": cat, "m": m, "f": f, "school": school, "degree": degree, "skills": [s.strip() for s in skills.split(",")], "missions": missions, "pay": pay}


# métier -> catégorie, intitulés, école, diplôme, compétences (les 4 premières sont le cœur du métier), missions, niveau de salaire
TRADES = {
    "java": _t("IT", "Développeur Java", "Développeuse Java", "IT", "Génie logiciel", "Java, Spring Boot, PostgreSQL, Docker, Git, REST, Microservices, Kafka, Hibernate, JUnit",
               ["Concevoir et maintenir des API REST en Java et Spring Boot", "Découper une application existante en microservices", "Améliorer les temps de réponse des requêtes PostgreSQL", "Écrire les tests automatisés et participer aux revues de code"], 1.15),
    "front": _t("IT", "Développeur front-end React", "Développeuse front-end React", "IT", "Informatique", "React, TypeScript, JavaScript, CSS, HTML, Jest, Tailwind CSS, Git, REST",
                ["Construire des interfaces React et TypeScript accessibles", "Refondre les parcours sur mobile avec les designers", "Réduire le temps de chargement des pages", "Entretenir la bibliothèque de composants et ses tests"], 1.1),
    "fullstack": _t("IT", "Développeur full stack", "Développeuse full stack", "IT", "Informatique", "Node.js, React, TypeScript, MongoDB, Docker, Git, REST, PostgreSQL, JavaScript",
                    ["Développer des fonctionnalités de bout en bout, de l'API à l'écran", "Automatiser les déploiements et les tests", "Recueillir les retours des utilisateurs et corriger vite", "Documenter les choix techniques de l'équipe"], 1.1),
    "php": _t("IT", "Développeur PHP Laravel", "Développeuse PHP Laravel", "IT", "Informatique", "PHP, Laravel, MySQL, JavaScript, Vue.js, REST, Git, HTML, CSS",
              ["Faire évoluer des plateformes de vente en ligne sous Laravel", "Connecter les partenaires de paiement et de livraison", "Maintenir et sécuriser les applications existantes"], 0.95),
    "mobile": _t("IT", "Développeur mobile Flutter", "Développeuse mobile Flutter", "IT", "Génie logiciel", "Flutter, Android, REST, Git, Kotlin, Figma, iOS",
                 ["Développer l'application mobile pour Android et iOS", "Gérer le fonctionnement hors connexion", "Publier les versions sur les stores et suivre les incidents"], 1.1),
    "devops": _t("IT", "Ingénieur DevOps", "Ingénieure DevOps", "IT", "Réseaux et systèmes", "Docker, Kubernetes, CI/CD, Linux, Terraform, AWS, Prometheus, Ansible, Grafana, Jenkins",
                 ["Exploiter les clusters Kubernetes et automatiser les déploiements", "Décrire l'infrastructure avec Terraform", "Mettre en place la supervision et réduire les incidents", "Accompagner les équipes de développement"], 1.3),
    "qa": _t("IT", "Ingénieur QA", "Ingénieure QA", "IT", "Informatique", "Selenium, Cypress, Postman, Jira, JUnit, Agile, SQL",
             ["Automatiser les tests de non-régression", "Tenir le plan de tests et valider chaque livraison", "Analyser les anomalies avec les développeurs"], 1.0),
    "cyber": _t("IT", "Ingénieur cybersécurité", "Ingénieure cybersécurité", "IT", "Sécurité des systèmes", "Cybersécurité, Linux, Python, OAuth2, Bash, JWT, Docker",
                ["Conduire des audits et des tests d'intrusion internes", "Surveiller les alertes et traiter les incidents", "Sensibiliser les équipes et suivre les plans d'action"], 1.3),
    "dotnet": _t("IT", "Développeur .NET", "Développeuse .NET", "IT", "Génie logiciel", ".NET, C#, SQL Server, Azure, Git, Scrum, REST, Angular",
                 ["Développer des applications métier en C# et .NET", "Migrer les applications vers Azure", "Optimiser les traitements SQL Server"], 1.1),
    "pm": _t("IT", "Chef de projet IT", "Cheffe de projet IT", "IT", "Systèmes d'information", "Gestion de projet, Agile, Scrum, Jira, SQL, Conduite du changement",
             ["Cadrer les besoins avec les métiers et tenir le planning", "Animer les rituels de l'équipe", "Suivre le budget et les risques", "Former les utilisateurs au moment du déploiement"], 1.3),
    "support": _t("IT", "Technicien support informatique", "Technicienne support informatique", "IT", "Réseaux informatiques", "Support utilisateur, Windows, Linux, Réseaux, Active Directory, Bash",
                  ["Répondre aux demandes des utilisateurs et les résoudre", "Préparer et entretenir le parc informatique", "Tenir à jour la base de connaissances"], 0.7),
    "dataeng": _t("DATA", "Data engineer", "Data engineer", "IT", "Ingénierie des données", "Python, SQL, Spark, Airflow, Kafka, Docker, PostgreSQL",
                  ["Construire et surveiller les chaînes de traitement de données", "Garantir la qualité des données livrées", "Préparer les données pour les analystes"], 1.25),
    "analyst": _t("DATA", "Data analyst", "Data analyst", "IT", "Business intelligence", "SQL, Power BI, Excel, Python, Pandas",
                  ["Construire les tableaux de bord suivis par la direction", "Analyser les écarts et présenter les résultats", "Automatiser les rapports récurrents"], 1.0),
    "scientist": _t("DATA", "Data scientist", "Data scientist", "IT", "Data science", "Python, Machine Learning, Pandas, SQL, NumPy, TensorFlow, Docker",
                    ["Construire des modèles de prévision et les expliquer aux métiers", "Mesurer la qualité des modèles en production", "Explorer de nouvelles sources de données"], 1.25),
    "ux": _t("DESIGN", "Designer UX/UI", "Designer UX/UI", "IT", "Design d'interaction", "Figma, Prototypage, HTML, CSS, Recherche utilisateur, Design system",
             ["Mener les entretiens utilisateurs et en tirer des parcours", "Concevoir les maquettes et les prototypes", "Entretenir le design system avec les développeurs"], 1.0),
    "marketing": _t("MARKETING", "Chargé de marketing digital", "Chargée de marketing digital", "BIZ", "Marketing", "Marketing digital, Google Analytics, SEO, Rédaction, Emailing, Réseaux sociaux",
                    ["Préparer et suivre les campagnes en ligne", "Rédiger les contenus et améliorer le référencement", "Présenter les résultats et proposer des ajustements"], 0.8),
    "sales": _t("SALES", "Commercial B2B", "Commerciale B2B", "BIZ", "Commerce", "Négociation, Prospection, CRM, Relation client, Excel, Anglais commercial",
                ["Développer un portefeuille de clients professionnels", "Préparer les offres et négocier les contrats", "Tenir les prévisions de vente à jour dans le CRM"], 0.95),
    "client": _t("CUSTOMER_SERVICE", "Conseiller clientèle", "Conseillère clientèle", "BIZ", "Commerce", "Relation client, Écoute active, CRM, Gestion des réclamations, Excel",
                 ["Répondre aux clients par téléphone, message et e-mail", "Traiter les réclamations jusqu'à leur résolution", "Signaler les problèmes récurrents aux équipes"], 0.55),
    "accountant": _t("FINANCE", "Comptable", "Comptable", "BIZ", "Comptabilité", "Comptabilité générale, Sage, Excel, Fiscalité, Rapprochement bancaire",
                     ["Tenir la comptabilité générale et auxiliaire", "Préparer les déclarations fiscales et sociales", "Participer aux clôtures mensuelles et annuelles"], 0.75),
    "control": _t("FINANCE", "Contrôleur de gestion", "Contrôleuse de gestion", "BIZ", "Contrôle de gestion", "Contrôle de gestion, Excel, Budget, Power BI, SAP, Comptabilité analytique",
                  ["Construire le budget avec les responsables", "Analyser les écarts et alerter la direction", "Suivre les coûts de revient et la rentabilité"], 1.05),
    "hr": _t("HR", "Chargé des ressources humaines", "Chargée des ressources humaines", "BIZ", "Ressources humaines", "Recrutement, Droit du travail, Paie, Formation, Excel",
             ["Mener les recrutements avec les responsables", "Suivre les contrats, les absences et la paie", "Organiser l'accueil et la formation des salariés"], 0.8),
    "legal": _t("LEGAL", "Juriste d'entreprise", "Juriste d'entreprise", "HUM", "Droit des affaires", "Droit des affaires, Rédaction de contrats, Conformité, Droit du travail, Veille juridique",
                ["Rédiger et relire les contrats", "Conseiller les équipes et suivre les litiges", "Assurer la conformité et la protection des données"], 1.0),
    "mech": _t("ENGINEERING", "Ingénieur mécanique", "Ingénieure mécanique", "ENG", "Génie mécanique", "SolidWorks, AutoCAD, Conception mécanique, Calcul de structures, Gestion de projet",
               ["Concevoir des pièces et des outillages", "Suivre les prototypes jusqu'à la série", "Réduire les coûts de fabrication avec la production"], 1.05),
    "elec": _t("ENGINEERING", "Ingénieur électrique", "Ingénieure électrique", "ENG", "Génie électrique", "Électrotechnique, AutoCAD, Automatisme, Habilitation électrique, Gestion de projet",
               ["Dimensionner les installations et rédiger les études", "Suivre les chantiers et la mise en service", "Garantir la sécurité et le respect des normes"], 1.05),
    "civil": _t("ENGINEERING", "Ingénieur génie civil", "Ingénieure génie civil", "ENG", "Génie civil", "AutoCAD, Suivi de chantier, Béton armé, Métré, MS Project",
                ["Préparer les études et les métrés", "Conduire les chantiers et coordonner les sous-traitants", "Contrôler la qualité et les délais"], 1.0),
    "maintenance": _t("PRODUCTION", "Technicien de maintenance", "Technicienne de maintenance", "ENG", "Maintenance industrielle", "Maintenance préventive, Électricité, Hydraulique, GMAO, Automatisme",
                      ["Réaliser la maintenance préventive des machines", "Diagnostiquer et réparer les pannes", "Tenir la GMAO et proposer des améliorations"], 0.65),
    "quality": _t("PRODUCTION", "Responsable qualité production", "Responsable qualité production", "ENG", "Génie industriel", "ISO 9001, Amélioration continue, Audit qualité, Lean, Excel",
                  ["Piloter le système qualité et les audits", "Analyser les non-conformités avec les ateliers", "Animer les chantiers d'amélioration continue"], 1.0),
    "logistics": _t("LOGISTICS", "Responsable logistique", "Responsable logistique", "BIZ", "Logistique et transport", "Gestion des stocks, Excel, SAP, Transport, Management d'équipe",
                    ["Organiser les réceptions et les expéditions", "Encadrer l'équipe de l'entrepôt", "Suivre les stocks et les coûts de transport"], 0.9),
    "nurse": _t("HEALTH", "Infirmier", "Infirmière", "CARE", "Sciences infirmières", "Soins infirmiers, Hygiène hospitalière, Dossier patient, Urgences, Éducation thérapeutique",
                ["Assurer les soins et la surveillance des patients", "Tenir le dossier de soins à jour", "Accompagner les patients et leurs proches"], 0.75),
    "teacher": _t("EDUCATION", "Formateur professionnel", "Formatrice professionnelle", "HUM", "Sciences de l'éducation", "Pédagogie, Animation de groupe, Conception de formation, E-learning, Évaluation",
                  ["Animer des formations en salle et à distance", "Concevoir les supports et les évaluations", "Suivre la progression de chaque participant"], 0.8),
    "assistant": _t("ADMINISTRATION", "Assistant de direction", "Assistante de direction", "BIZ", "Gestion administrative", "Organisation, Excel, Rédaction, Gestion d'agenda, Accueil",
                    ["Gérer l'agenda et les déplacements de la direction", "Préparer les réunions et leurs comptes rendus", "Suivre les dossiers administratifs"], 0.65),
}

# métiers proches : d'où viennent les candidats qui tentent un autre poste
CLOSE = [["java", "dotnet", "php", "fullstack", "front", "mobile", "qa"], ["devops", "cyber", "support", "java"], ["dataeng", "analyst", "scientist", "control"], ["ux", "front", "marketing"],
         ["sales", "client", "marketing", "assistant"], ["accountant", "control", "assistant"], ["hr", "legal", "teacher", "assistant"], ["mech", "elec", "civil", "maintenance", "quality"],
         ["logistics", "quality", "assistant"], ["nurse"], ["pm", "qa", "analyst"]]

# secteur -> (libellé, métiers recherchés, technologies, valeurs, présentations, témoignages : (métier, phrase))
SECTORS = {
    "bank": ("Banque et assurance", "java java analyst control sales client legal cyber accountant pm", ["java", "oracle", "angular", "power bi"], ["Rigueur", "Proximité", "Transparence"],
             "accompagne les particuliers et les entreprises dans leurs projets : crédit, épargne, assurance. Nos agences et nos équipes digitales travaillent main dans la main."),
    "telecom": ("Télécommunications", "devops java support client sales mobile elec pm cyber", ["java", "kubernetes", "linux", "kafka"], ["Fiabilité", "Audace", "Service"],
                "déploie des réseaux fixes et mobiles et des services pour les entreprises. Nos techniciens et nos ingénieurs couvrent tout le pays."),
    "software": ("Édition de logiciels", "java front fullstack devops qa ux sales pm mobile analyst", ["java", "react", "postgresql", "docker"], ["Livrer petit et souvent", "Écouter avant de coder"],
                 "édite des logiciels de gestion utilisés chaque jour par des PME. Une équipe produit stable, des livraisons toutes les deux semaines."),
    "consulting": ("Services numériques", "dotnet java front devops dataeng qa pm hr php sales", ["azure", ".net", "docker", "angular"], ["Transmettre", "Tenir ses engagements"],
                   "réalise des projets sur mesure pour des clients tunisiens et européens, de l'étude à la mise en production."),
    "health": ("Santé", "nurse nurse nurse accountant assistant support logistics hr quality", ["power bi", "sql server"], ["Le patient d'abord", "Respect", "Exigence"],
               "réunit des établissements de soins et un laboratoire d'analyses. Nos équipes accueillent plusieurs centaines de patients par jour."),
    "retail": ("Distribution et commerce", "sales client logistics marketing accountant php analyst hr assistant", ["php", "laravel", "power bi"], ["Le client au centre", "Simplicité"],
               "vend en magasin et en ligne, avec un entrepôt central et des points de retrait dans les grandes villes."),
    "food": ("Agroalimentaire", "quality maintenance logistics mech accountant sales control hr", ["sap", "power bi"], ["Qualité", "Sécurité", "Durabilité"],
             "transforme et conditionne des produits de la terre tunisienne, pour le marché local et l'export."),
    "auto": ("Industrie et composants", "mech quality maintenance elec logistics control hr assistant", ["sap", "autocad"], ["Précision", "Progrès continu"],
             "fabrique des composants et des faisceaux pour des industriels européens. Nos sites travaillent en équipes et investissent dans la formation."),
    "build": ("Bâtiment et travaux publics", "civil civil elec logistics accountant legal assistant mech", ["autocad", "ms project"], ["Sécurité", "Parole tenue"],
              "construit des logements, des écoles et des ouvrages d'art, de l'étude à la livraison."),
    "energy": ("Énergie et environnement", "elec mech maintenance dataeng civil pm quality", ["python", "grafana", "postgresql"], ["Mesurer", "Durer"],
               "étudie, construit et supervise des installations solaires et des réseaux d'eau."),
    "transport": ("Transport et logistique", "logistics logistics java client accountant maintenance analyst sales", ["java", "oracle", "power bi"], ["Ponctualité", "Sécurité"],
                  "organise le transport et l'entreposage de marchandises entre les ports tunisiens et l'Europe."),
    "tourism": ("Tourisme et loisirs", "client marketing sales accountant assistant php maintenance hr", ["php", "vue.js", "mysql"], ["Accueillir", "Surprendre"],
                "conçoit des séjours et gère des maisons d'hôtes et des hôtels de taille humaine."),
    "agency": ("Communication et design", "ux marketing front php sales pm assistant", ["figma", "react", "tailwind css"], ["Oser une idée", "Soigner la fin"],
               "conçoit des marques, des sites et des campagnes. Un studio où designers et développeurs partagent la même table."),
    "data": ("Données et IA", "scientist dataeng analyst devops fullstack sales pm", ["python", "spark", "airflow", "docker"], ["Expliquer ses résultats", "Rester curieux"],
             "aide les entreprises à fiabiliser leurs données et à en tirer des décisions, du tableau de bord au modèle prédictif."),
    "edu": ("Formation et éducation", "teacher teacher marketing support assistant fullstack accountant", ["php", "react"], ["Transmettre", "Bienveillance"],
            "forme chaque année plusieurs milliers de personnes, en salle et à distance, aux métiers qui recrutent."),
}
# (nom, secteur, ville, effectif, création, slogan, couleur)
COMPANIES = [
    ("Byrsa Crédit", "bank", "Tunis", "201-1000", 1994, "Vos projets, bien entourés.", "#1e3a8a"), ("Assurances El Amen Sud", "bank", "Sfax", "201-1000", 1988, "Être là le jour où ça compte.", "#0f766e"),
    ("Dinarys", "bank", "Tunis", "51-200", 2018, "La banque des indépendants.", "#7c3aed"), ("Mutuelle Olivier", "bank", "Sousse", "51-200", 2002, "Protéger sans compliquer.", "#4d7c0f"),
    ("Sirocco Télécom", "telecom", "Tunis", "1000+", 1999, "Le pays, connecté.", "#b91c1c"), ("Fibrelis", "telecom", "Ariana", "51-200", 2013, "La fibre jusqu'au dernier kilomètre.", "#c2410c"),
    ("Antennes du Sahel", "telecom", "Monastir", "11-50", 2009, "Du signal, partout.", "#0369a1"),
    ("Gestium", "software", "Tunis", "51-200", 2010, "La gestion, sans la paperasse.", "#1d4ed8"), ("Kairosoft", "software", "Kairouan", "11-50", 2016, "Des logiciels qui font gagner une heure par jour.", "#9333ea"),
    ("Paieo", "software", "Ariana", "11-50", 2019, "La paie juste, à l'heure.", "#0d9488"), ("Merkato Logiciels", "software", "Sfax", "51-200", 2007, "Le logiciel des commerçants.", "#ea580c"),
    ("Tabletti", "software", "La Marsa", "11-50", 2020, "Le restaurant, de la commande au service.", "#be123c"), ("Orchidée Systèmes", "software", "Tunis", "201-1000", 2001, "Des outils solides pour les grands comptes.", "#6d28d9"),
    ("Numidia Tech", "consulting", "Ariana", "201-1000", 2005, "Vos projets, jusqu'au bout.", "#1e40af"), ("Cap Bon Digital", "consulting", "Nabeul", "11-50", 2015, "Le numérique à taille humaine.", "#0891b2"),
    ("Atlas Ingénierie Logicielle", "consulting", "Tunis", "201-1000", 2008, "L'ingénierie, en équipe.", "#334155"), ("Sahel IT Partners", "consulting", "Sousse", "51-200", 2012, "Des équipes qui restent.", "#0284c7"),
    ("Codex Méditerranée", "consulting", "Tunis", "51-200", 2017, "Deux rives, une équipe.", "#4338ca"),
    ("Clinique Les Jasmins", "health", "Tunis", "201-1000", 1996, "Soigner, écouter, accompagner.", "#0e7490"), ("Polyclinique du Golfe", "health", "Gabès", "201-1000", 2003, "La santé près de chez vous.", "#15803d"),
    ("Laboratoires Alya", "health", "Ben Arous", "51-200", 2006, "Des résultats sûrs, rapidement.", "#a21caf"), ("Centre Médical Hannon", "health", "Bizerte", "51-200", 2011, "Une équipe, un patient.", "#2563eb"),
    ("Souk Express", "retail", "Tunis", "51-200", 2016, "Commandé ce matin, livré ce soir.", "#dc2626"), ("Maison Zellige", "retail", "Sousse", "11-50", 2014, "L'artisanat qui se vit.", "#b45309"),
    ("Magasins Le Phare", "retail", "Sfax", "1000+", 1985, "Le choix, au bon prix.", "#ca8a04"), ("Parapharmacie Myrte", "retail", "Ariana", "51-200", 2009, "Le conseil avant la vente.", "#16a34a"),
    ("Huileries Tanit", "food", "Sfax", "201-1000", 1978, "L'olive, de l'arbre à la table.", "#65a30d"), ("Laiterie du Zaghouan", "food", "Ben Arous", "201-1000", 1991, "Le lait d'ici.", "#0ea5e9"),
    ("Conserverie Harissa Nour", "food", "Nabeul", "51-200", 1983, "Le goût du Cap Bon.", "#b91c1c"), ("Dattes Oasis d'Or", "food", "Gafsa", "51-200", 1999, "Le meilleur du désert.", "#92400e"),
    ("Câblotec Sahel", "auto", "Sousse", "1000+", 2000, "La précision, en série.", "#1f2937"), ("Mécanor", "auto", "Bizerte", "201-1000", 1997, "Des pièces qui tiennent.", "#475569"),
    ("Plastiform Ben Arous", "auto", "Ben Arous", "201-1000", 1990, "Donner forme à vos idées.", "#0f766e"), ("Électra Composants", "auto", "Monastir", "201-1000", 2004, "Au cœur des machines.", "#7e22ce"),
    ("Bâtisseurs de Carthage", "build", "Tunis", "201-1000", 1982, "Construire pour longtemps.", "#a16207"), ("Génie Sud Travaux", "build", "Gabès", "201-1000", 1995, "Des chantiers tenus.", "#c2410c"),
    ("Architectonis", "build", "La Marsa", "11-50", 2013, "Dessiner la ville de demain.", "#57534e"),
    ("Solaria Énergies", "energy", "Sousse", "51-200", 2011, "Le soleil au travail.", "#d97706"), ("Hydralis", "energy", "Tunis", "51-200", 2006, "Chaque goutte compte.", "#0284c7"),
    ("Éoliennes du Cap", "energy", "Nabeul", "11-50", 2017, "Le vent, bien employé.", "#059669"),
    ("Transports Dougga", "transport", "Ben Arous", "201-1000", 1987, "À l'heure, au bon endroit.", "#1d4ed8"), ("Radès Fret", "transport", "Ben Arous", "51-200", 2002, "Du quai à la porte.", "#b45309"),
    ("Colis Médina", "transport", "Tunis", "51-200", 2018, "Votre colis, suivi pas à pas.", "#e11d48"),
    ("Dar Yasmina Hôtels", "tourism", "Nabeul", "201-1000", 1998, "Chez vous, face à la mer.", "#0891b2"), ("Escales Tunisiennes", "tourism", "Tunis", "11-50", 2015, "Voyager autrement.", "#c026d3"),
    ("Djerba Évasion", "tourism", "Gabès", "11-50", 2010, "L'île, à votre rythme.", "#0d9488"),
    ("Studio Mosaïque", "agency", "La Marsa", "11-50", 2014, "Assembler les bonnes idées.", "#db2777"), ("Agence Papyrus", "agency", "Tunis", "11-50", 2011, "Écrire votre histoire.", "#7c2d12"),
    ("Pixel & Henné", "agency", "Sfax", "11-50", 2019, "Le design qui laisse une trace.", "#9d174d"),
    ("Augure Analytics", "data", "Tunis", "11-50", 2018, "Décider avec des chiffres sûrs.", "#5b21b6"), ("Neurilia", "data", "Ariana", "11-50", 2021, "L'IA expliquée, puis appliquée.", "#4f46e5"),
    ("Statera Données", "data", "Sousse", "11-50", 2016, "La juste mesure.", "#0f766e"),
    ("Institut Ibn Khaldoun Formation", "edu", "Tunis", "51-200", 2004, "Apprendre un métier, pour de bon.", "#1e3a8a"), ("Académie Horizon Sfax", "edu", "Sfax", "51-200", 2008, "Un avenir, un métier.", "#c2410c"),
    ("Lingua Centre", "edu", "Sousse", "11-50", 2012, "Parler, enfin.", "#15803d"),
]
BENEFITS = ["Mutuelle", "Tickets restaurant", "Télétravail", "Horaires flexibles", "Formation", "Transport", "Prime annuelle", "Congés supplémentaires", "Salle de sport", "Crèche"]
TESTIMONIALS = ["On me fait confiance, et je sais à qui demander quand je bloque.", "J'ai changé deux fois de poste en quatre ans, sans changer d'entreprise.",
                "Les décisions sont expliquées, même quand elles ne nous plaisent pas.", "Mon premier mois était préparé : un référent, un planning, des accès qui marchent.",
                "On prend le temps de former les débutants, et cela se voit dans la qualité du travail."]
RECRUITER_JOBS = ["Responsable recrutement", "Chargé de recrutement", "Responsable d'équipe", "Directeur technique", "Partenaire RH"]
RECRUITER_JOBS_F = ["Responsable recrutement", "Chargée de recrutement", "Responsable d'équipe", "Directrice technique", "Partenaire RH"]
SETTINGS = ["", "", "", " – équipe projet", " – nouveau site", " – création de poste", " – remplacement", " – grands comptes", " – équipe produit"]
PROFILE_LINES = ["Vous aimez comprendre le besoin avant de proposer une solution.", "Vous savez expliquer simplement et travailler avec d'autres métiers.",
                 "Vous êtes rigoureux et savez dire quand quelque chose bloque.", "Votre autonomie compte autant que vos diplômes."]
OFFER_LINES = ["Une intégration de deux semaines avec un référent, un budget de formation annuel et un matériel récent.", "Un contrat stable, une équipe à taille humaine et des horaires souples.",
               "Une prime annuelle liée aux résultats collectifs, une mutuelle prise en charge et des possibilités d'évolution.", "Deux jours de télétravail quand le poste le permet, et un vrai suivi de votre progression."]
ABOUT = ["{years} de métier et toujours l'envie d'apprendre. J'aime les équipes qui se disent les choses et les projets que l'on mène jusqu'au bout.",
         "Je cherche un poste où mon travail se voit. Mes points forts : {s0} et {s1}. J'apprécie qu'on me confie un sujet et qu'on me laisse le mener.",
         "Curiosité, méthode et bonne humeur : c'est ce que mes collègues citent le plus souvent. Je travaille avec {s0} au quotidien.",
         "Après {years} sur des sujets variés, je souhaite approfondir {s0} dans une équipe expérimentée."]
SOFT_SKILLS = ["Rigueur", "Écoute", "Autonomie", "Esprit d'équipe", "Créativité", "Organisation", "Pédagogie", "Adaptabilité", "Sens du service", "Curiosité"]
INTERESTS = ["Randonnée", "Échecs", "Photographie", "Football", "Lecture", "Cuisine", "Bénévolat", "Musique", "Plongée", "Théâtre", "Course à pied", "Jardinage"]
LETTERS = [
    "Bonjour,\n\nVotre offre de {title} m'a tout de suite parlé. {mission}, c'est ce que je fais aujourd'hui, et j'aimerais le faire à plus grande échelle chez {company}.\n\nJe reste disponible pour un échange.\n\nCordialement,\n{name}",
    "Madame, Monsieur,\n\nJe souhaite rejoindre {company} au poste de {title}. J'ai {years} et une bonne pratique de {s0} et {s1}. Dans mon dernier poste, j'ai appris à tenir les délais sans sacrifier la qualité.\n\nBien cordialement,\n{name}",
    "Bonjour,\n\nJe suis {company} depuis quelque temps et votre façon de présenter le métier me donne envie. Mon parcours est détaillé dans mon CV ; {s0} est la compétence que j'utilise le plus.\n\nMerci pour votre lecture,\n{name}",
    "Bonjour,\n\nJ'habite à {city} et je cherche un poste stable, dans une équipe où je pourrai progresser. Le poste de {title} correspond à ce que je veux faire ces prochaines années.\n\nAu plaisir de vous rencontrer,\n{name}",
    "Bonjour,\n\nCe qui m'attire dans cette offre : la responsabilité d'un sujet de bout en bout. J'ai récemment eu à traiter un cas proche avec {s0}, et je serais heureux de vous en parler.\n\nCordialement,\n{name}",
]
REVIEW_MESSAGES = ["Votre profil a retenu notre attention, nous étudions votre dossier.", None, None, "Merci pour votre candidature. Nous revenons vers vous sous dix jours."]
INTERVIEW_MESSAGES = ["Nous souhaitons vous rencontrer : les détails de l'entretien sont ci-dessous.", "Votre parcours nous intéresse. Nous vous proposons un premier entretien avec l'équipe."]
ACCEPT_MESSAGES = ["Félicitations ! Votre candidature est retenue. Nous vous envoyons notre proposition très vite.", "Toute l'équipe est convaincue : nous serions heureux de travailler avec vous."]
REJECT_MESSAGES = {
    "SKILLS": ["Merci pour votre candidature. Il manque aujourd'hui une partie des compétences demandées ; n'hésitez pas à revenir vers nous.", "Votre dossier est sérieux, mais le poste demande une pratique que nous n'y avons pas trouvée."],
    "EXPERIENCE": ["Nous cherchons un profil plus expérimenté sur ce poste. Votre parcours pourrait convenir à une prochaine offre.", "Merci pour votre intérêt. L'expérience attendue est supérieure à celle de votre dossier."],
    "POSITION_FILLED": ["Le poste est maintenant pourvu. Merci du temps que vous nous avez accordé.", "Nous avons fait notre choix pour ce poste. Nous gardons un bon souvenir de votre candidature."],
    "OTHER": ["Après échange avec l'équipe, nous ne donnons pas suite. Merci pour la qualité de nos discussions.", "Nous avons retenu un profil plus proche du contexte. Merci pour votre temps et votre préparation."]}
CONVERSATIONS = [
    [(0, "Bonjour, merci pour votre candidature. Seriez-vous disponible pour un premier échange de 20 minutes cette semaine ?"), (1, "Bonjour, merci pour votre retour ! Je suis disponible jeudi après 16 h ou vendredi matin."), (0, "Parfait, disons vendredi à 10 h. Je vous appellerai au numéro de votre profil."), (1, "C'est noté, à vendredi.")],
    [(0, "Bonjour, votre profil nous intéresse. Quel est votre préavis actuel ?"), (1, "Bonjour, il est d'un mois, négociable selon la passation."), (0, "Merci, c'est compatible avec notre calendrier.")],
    [(1, "Bonjour, avez-vous une idée du calendrier pour ce poste ?"), (0, "Bonjour, nous terminons l'étude des dossiers cette semaine. Vous aurez une réponse avant lundi."), (1, "Merci beaucoup pour cette réponse rapide.")],
    [(0, "Bonjour, pourriez-vous nous envoyer un exemple de réalisation dont vous êtes fier ?"), (1, "Bonjour, bien sûr. Je vous prépare une courte présentation d'ici demain soir."), (0, "Très bien, merci. Deux pages suffisent.")],
    [(1, "Bonjour, l'entretien peut-il se faire à distance ? Je suis en déplacement cette semaine-là."), (0, "Bonjour, aucun problème, nous passons en visio. Le lien est dans votre espace."), (1, "Parfait, merci pour votre souplesse.")],
    [(0, "Bonjour, le poste demande un déplacement par mois. Est-ce possible pour vous ?"), (1, "Bonjour, oui, sans difficulté si les dates sont connues à l'avance."), (0, "Elles le sont toujours deux semaines avant.")],
]
NOTES = [("Bon échange, exemples concrets. À voir avec le responsable de l'équipe.", 4), ("Profil intéressant mais peu d'expérience sur notre contexte.", 3), ("Très motivé, prétentions un peu au-dessus du budget.", None),
         ("Excellent entretien, je recommande la suite.", 5), ("Disponible rapidement, préavis d'un mois.", None), ("CV clair, compétences principales confirmées au téléphone.", 4), ("Réponses vagues sur ses dernières missions.", 2)]
OPINIONS = {"FAVORABLE": ["Très bonne maîtrise du métier, exemples précis et questions pertinentes sur l'équipe.", "Raisonnement clair, reconnaît ce qu'il reste à apprendre. S'intégrerait bien."],
            "RESERVE": ["Motivation évidente, mais expérience encore courte. À revoir avec l'équipe.", "Bon niveau général, un doute sur l'autonomie en début de poste."],
            "DEFAVORABLE": ["Les bases sont là, mais pas encore le niveau attendu sur ce poste.", "Peu d'exemples concrets malgré plusieurs relances."]}
REVIEWS = [(5, "Des échanges clairs du début à la fin. J'ai su où en était ma candidature à chaque étape."), (4, "Entretien bien préparé, avec des questions proches du vrai travail. Réponse un peu longue à venir."),
           (4, "Accueil chaleureux et visite des locaux. Le salaire est annoncé dès le départ."), (3, "Processus correct, mais trois semaines sans nouvelles entre deux entretiens."),
           (5, "Même avec une réponse négative, j'ai reçu un retour utile sur mes points à améliorer."), (2, "Le poste présenté en entretien ne correspondait pas tout à fait à l'annonce."),
           (4, "Recruteurs à l'écoute, et une vraie rencontre avec la future équipe."), (3, "Beaucoup d'étapes pour un poste débutant, mais des interlocuteurs agréables.")]
HUMAN_REASONS = ["Mon score ne tient pas compte de mes deux dernières missions, qui sont pourtant dans mon CV.", "Je pense que mon expérience à l'étranger n'a pas été lue correctement.", "La compétence indiquée comme manquante figure dans mon projet de fin d'études."]
HUMAN_ANSWERS = [("CONFIRMED", "Nous avons relu votre dossier en entier. Votre expérience est réelle, mais le poste demande une pratique plus longue."),
                 ("SCORE_SET_ASIDE", "Vous avez raison : le score ne reflète pas vos dernières missions. Nous n'en tenons plus compte pour votre candidature."),
                 ("CONFIRMED", "Une personne de l'équipe a repris votre candidature. La décision reste la même, et nous vous expliquons pourquoi dans ce message : le poste demande d'encadrer une équipe.")]
# Premier entretien : réponses par question standard ; {s0} compétence, {mission} mission du métier
ANSWERS = [
    ["Ce qui m'attire dans ce poste, c'est de travailler sur des sujets concrets avec {s0}. Par exemple, chez mon dernier employeur, j'ai suivi un projet pendant huit mois et j'ai aimé voir le résultat utilisé chaque jour. C'est le bon moment : ma mission actuelle se termine et je veux plus de responsabilités.",
     "Je connais votre entreprise par un ancien collègue. Le poste correspond à ce que je sais faire et à ce que je veux apprendre."],
    ["Dans mon dernier poste, j'ai pris en charge ce projet : {mission}. J'ai commencé par rencontrer les utilisateurs, puis j'ai proposé un plan en trois étapes. Résultat : les délais ont été réduits de 30 % en six mois, et la méthode a été reprise par une autre équipe.",
     "J'ai travaillé sur un projet proche avec {s0}. J'étais dans une équipe de quatre personnes et je m'occupais surtout de la partie technique."],
    ["Un jour, un problème bloquait toute l'équipe à deux jours d'une livraison. J'ai d'abord isolé la cause, puis j'ai testé deux solutions avec un collègue. Nous avons livré à l'heure et j'ai écrit une procédure pour que cela n'arrive plus : aucun incident du même type en un an.",
     "Quand je rencontre un problème difficile, je cherche d'abord dans la documentation, puis je demande de l'aide."],
    ["Lors d'un projet, nous n'étions pas d'accord sur la priorité à donner. J'ai proposé de noter les arguments de chacun et de regarder les chiffres ensemble. Par exemple, nous avons vu que 80 % des demandes concernaient un seul sujet : la décision est devenue évidente et la relation est restée bonne.",
     "Dans l'équipe, il y a parfois des désaccords. J'écoute et j'essaie de trouver un compromis."],
]
EVENTS = [("Job dating : dix postes à pourvoir", "Dix minutes avec chaque équipe, puis un échange libre. Venez avec vos questions."), ("Portes ouvertes", "Visite des locaux, présentation des métiers et entretiens sur place."),
          ("Rencontre avec nos équipes", "Trois collègues racontent leur parcours et leur quotidien. Échanges ouverts."), ("Atelier CV et entretien", "Nos recruteurs relisent votre CV et vous entraînent à l'entretien."),
          ("Webinaire : nos métiers en 45 minutes", "Une présentation en ligne, suivie de vos questions.")]
# compétence -> questions : (texte, bonne réponse, mauvaises réponses)
QUIZZES = {
    "Java": [("Quelle annotation déclare un contrôleur REST avec Spring ?", "@RestController", ["@Service", "@Entity"]), ("Quelle collection n'accepte pas de doublon ?", "Set", ["List", "Deque"]), ("Quel code HTTP signale une création réussie ?", "201", ["200", "409"]), ("Que fait @Transactional si une exception non vérifiée est levée ?", "Elle annule la transaction", ["Elle valide la transaction", "Elle relance la méthode"])],
    "React": [("À quoi sert la propriété « key » dans une liste ?", "À identifier chaque élément entre deux rendus", ["À trier la liste", "À styliser l'élément"]), ("Quand s'exécute un effet dont le tableau de dépendances est vide ?", "Après le premier rendu", ["À chaque rendu", "Jamais"]), ("Quel type TypeScript refuse toute opération avant vérification ?", "unknown", ["any", "void"]), ("Quel élément HTML convient à une action ?", "button", ["div", "span"])],
    "Docker": [("Quel objet Kubernetes maintient un nombre de pods ?", "Deployment", ["Service", "ConfigMap"]), ("Quelle commande Terraform montre les changements à venir ?", "terraform plan", ["terraform init", "terraform fmt"]), ("À quoi sert un volume Docker ?", "À conserver des données", ["À limiter la mémoire", "À exposer un port"])],
    "SQL": [("Quelle clause filtre des groupes ?", "HAVING", ["WHERE", "ORDER BY"]), ("Que renvoie une jointure LEFT JOIN sans correspondance à droite ?", "Des valeurs NULL", ["Aucune ligne", "Une erreur"]), ("Quelle fonction compte les lignes ?", "COUNT", ["SUM", "TOTAL"]), ("À quoi sert un index ?", "À accélérer les recherches", ["À trier l'affichage", "À chiffrer la table"])],
    "Python": [("Pourquoi séparer un jeu de test ?", "Pour mesurer la généralisation", ["Pour accélérer l'apprentissage", "Pour équilibrer les classes"]), ("Quelle méthode Pandas regroupe des lignes ?", "groupby", ["pivot", "melt"]), ("Quel type Python n'est pas modifiable ?", "tuple", ["list", "dict"]), ("Quel phénomène décrit un modèle qui apprend le bruit ?", "Le surapprentissage", ["La régularisation", "La convergence"])],
    "Excel": [("Quelle fonction cherche une valeur dans un tableau ?", "RECHERCHEV", ["SOMME.SI", "CONCATENER"]), ("Quel outil résume un grand tableau par catégories ?", "Le tableau croisé dynamique", ["La mise en forme", "Le filtre avancé"]), ("Que fait le signe $ dans $A$1 ?", "Il fige la référence", ["Il affiche une devise", "Il protège la cellule"])],
}
# (question, type, choix, réponse attendue)
SCREENING = [("Avez-vous le droit de travailler en Tunisie ?", "YES_NO", None, "YES"), ("Acceptez-vous des déplacements ponctuels ?", "YES_NO", None, None), ("Quel est votre préavis ?", "CHOICE", ["Disponible tout de suite", "Un mois", "Deux mois ou plus"], None), ("En une phrase, pourquoi ce poste ?", "TEXT", None, None)]
SCREENING_TEXTS = ["Le poste correspond à mon expérience et à la ville où je vis.", "J'ai envie de rejoindre une équipe qui transmet.", "Pour prendre plus de responsabilités sur un métier que j'aime."]
SUPPORT = [("Je ne retrouve pas mon ancienne candidature", "Bonjour, j'ai postulé en début d'année et je ne vois plus ma candidature. Est-ce normal ?", "Bonjour, l'offre a été clôturée : votre candidature reste visible dans « Mes candidatures », avec le filtre « Toutes »."),
           ("Mon CV n'a pas été bien lu", "Bonjour, une de mes expériences n'apparaît pas après l'analyse de mon CV.", "Bonjour, vous pouvez la compléter dans « Mon profil ». Un PDF avec du texte sélectionnable donne de meilleurs résultats."),
           ("Changer mon adresse e-mail", "Bonjour, je voudrais utiliser une autre adresse. Comment faire ?", "Bonjour, nous vérifions votre demande et revenons vers vous sous 48 h."),
           ("Inviter un collègue", "Bonjour, mon collègue n'a pas reçu l'invitation à rejoindre notre équipe.", "Bonjour, l'invitation a expiré. Vous pouvez en envoyer une nouvelle depuis « Équipe »."),
           ("Modifier une offre en ligne", "Bonjour, puis-je changer le salaire d'une offre déjà publiée ?", "Bonjour, oui, depuis la fiche de l'offre. Le score des candidats est recalculé si besoin."),
           ("Je ne reçois plus les alertes", "Bonjour, je n'ai plus reçu d'alerte depuis deux semaines.", "Bonjour, aucune nouvelle offre ne correspondait à votre recherche. Élargissez la ville ou les compétences.")]
OFFER_TEMPLATE = ("Bonjour {candidat},\n\nNous avons le plaisir de vous proposer de rejoindre {entreprise} au poste de {poste}, en {contrat}.\n\nVotre prise de poste est prévue le {debut}, à {lieu}. "
                  "Votre rémunération sera de {salaire}.\n\nMerci de nous répondre au plus tard le {reponse}.\n\nBien cordialement")
MESSAGE_TEMPLATES = [("Premier contact", "Bonjour,\n\nVotre candidature a retenu notre attention. Seriez-vous disponible cette semaine pour un échange de 20 minutes ?\n\nBien cordialement"),
                     ("Demande de précisions", "Bonjour,\n\nPouvez-vous nous indiquer votre préavis et vos prétentions salariales ?\n\nMerci d'avance"),
                     ("Réponse négative", "Bonjour,\n\nMerci du temps que vous nous avez accordé. Nous avons retenu un profil plus proche du poste.\n\nBien cordialement")]
# suivi des offres d'autres sites
SOURCES = ["LinkedIn", "Keejob", "Tanitjobs", "Indeed", "Site de l'entreprise", "Bouche-à-oreille"]
OUTSIDE = ["Groupe Zéphyr", "Maison Cactus", "Alizé Conseil", "Banque du Littoral", "Technopole Services", "Orbite Média", "Clinique du Parc", "Vertigo Studio", "Minaret Consulting", "Usines Réunies du Nord", "Safran & Co Distribution", "Ateliers Bleus"]
TRACK_NOTES = ["Le recruteur rappelle en fin de semaine.", "Préparer un exemple chiffré pour l'entretien.", "Demander le nombre de jours de télétravail.", "Ambiance sympathique au téléphone, équipe de six personnes.", "Relire l'annonce : une compétence demandée est à mettre en avant dans mon CV."]
# Exercices de code (langages exécutés par code-runner). cas : (entrée, sortie attendue, caché) ;
# solutions : langage -> [copies], de la meilleure à la moins bonne.
CODING = {
    "sales": {
        "title": "Total des ventes par ville", "points": 6, "languages": ["PYTHON", "JAVASCRIPT"],
        "statement": "Chaque ligne de l'entrée contient une ville et un montant entier, séparés par un point-virgule.\n\nAffichez le total de chaque ville, une par ligne, sous la forme « ville : total », "
                     "de la plus grande à la plus petite vente. À égalité, suivez l'ordre alphabétique. Une ligne vide est à ignorer.",
        "starters": {"PYTHON": "import sys\n\nlignes = sys.stdin.read().splitlines()\n# À vous\n"},
        "cases": [("Tunis;120\nSfax;80\nTunis;30", "Tunis : 150\nSfax : 80", False), ("Sousse;10\nBizerte;10", "Bizerte : 10\nSousse : 10", False),
                  ("Gabès;5\nTunis;7\nGabès;9\nSfax;14", "Gabès : 14\nSfax : 14\nTunis : 7", True), ("Tunis;1\n\nTunis;2\n", "Tunis : 3", True), ("Sfax;100", "Sfax : 100", True), ("A;3\nB;20\nC;11\nA;9", "B : 20\nA : 12\nC : 11", True)],
        "solutions": {
            "PYTHON": ["import sys\nfrom collections import Counter\n\ntotaux = Counter()\nfor ligne in sys.stdin.read().splitlines():\n    if ligne.strip():\n        ville, montant = ligne.split(\";\")\n        totaux[ville] += int(montant)\n\nfor ville, total in sorted(totaux.items(), key=lambda x: (-x[1], x[0])):\n    print(f\"{ville} : {total}\")\n",
                       "import sys\n\ntotaux = {}\nfor ligne in sys.stdin.read().splitlines():\n    ville, montant = ligne.split(\";\")\n    totaux[ville] = totaux.get(ville, 0) + int(montant)\n\nfor ville in sorted(totaux, key=totaux.get, reverse=True):\n    print(ville, \":\", totaux[ville])\n",
                       "import sys\n\nfor ligne in sys.stdin.read().splitlines():\n    ville, montant = ligne.split(\";\")\n    print(ville + \" : \" + montant)\n"],
            "JAVASCRIPT": ["const lignes = require('fs').readFileSync(0, 'utf8').split('\\n').filter((l) => l.trim());\nconst totaux = new Map();\nfor (const ligne of lignes) {\n  const [ville, montant] = ligne.split(';');\n  totaux.set(ville, (totaux.get(ville) ?? 0) + Number(montant));\n}\n[...totaux]\n  .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))\n  .forEach(([ville, total]) => console.log(`${ville} : ${total}`));\n"]}},
    "brackets": {
        "title": "Parenthèses bien fermées", "points": 5, "languages": ["PYTHON", "JAVASCRIPT"], "starters": {},
        "statement": "L'entrée est une ligne de texte. Affichez « oui » si chaque (, [ et { est fermé par le bon signe et dans le bon ordre, « non » sinon. Les autres caractères ne comptent pas.",
        "cases": [("(a[0] + b)", "oui", False), ("(]", "non", False), ("{[()()]}", "oui", True), ("([)]", "non", True), ("((", "non", True), ("rien à fermer", "oui", True), (")(", "non", True)],
        "solutions": {
            "PYTHON": ["texte = input()\npaires = {\")\": \"(\", \"]\": \"[\", \"}\": \"{\"}\npile = []\ncorrect = True\nfor c in texte:\n    if c in \"([{\":\n        pile.append(c)\n    elif c in paires:\n        if not pile or pile.pop() != paires[c]:\n            correct = False\n            break\nprint(\"oui\" if correct and not pile else \"non\")\n",
                       "texte = input()\nok = True\nfor a, b in [\"()\", \"[]\", \"{}\"]:\n    if texte.count(a) != texte.count(b):\n        ok = False\nprint(\"oui\" if ok else \"non\")\n",
                       "texte = input()\npile = []\nfor c in texte:\n    if c in \"([{\":\n        pile.append(c)\n    if c in \")]}\":\n        pile.pop()\nif pile = []:\n    print(\"oui\")\n"],
            "JAVASCRIPT": ["const texte = require('fs').readFileSync(0, 'utf8');\nconst paires = { ')': '(', ']': '[', '}': '{' };\nconst pile = [];\nlet correct = true;\nfor (const c of texte) {\n  if ('([{'.includes(c)) pile.push(c);\n  else if (paires[c] && pile.pop() !== paires[c]) correct = false;\n}\nconsole.log(correct && pile.length === 0 ? 'oui' : 'non');\n"]}},
    "customers": {
        "title": "Clients sans commande", "points": 5, "languages": ["SQL"], "starters": {"SQL": "SELECT nom\nFROM clients\n-- À vous\n"},
        "statement": "Deux tables sont prêtes : clients(id, nom) et commandes(id, client_id, montant).\n\nAffichez le nom des clients qui n'ont passé aucune commande, par ordre alphabétique.",
        "cases": [("CREATE TABLE clients(id INTEGER, nom TEXT);\nCREATE TABLE commandes(id INTEGER, client_id INTEGER, montant INTEGER);\nINSERT INTO clients VALUES (1,'Amira'),(2,'Bilel'),(3,'Cyrine');\nINSERT INTO commandes VALUES (1,2,40);", "Amira\nCyrine", False),
                  ("CREATE TABLE clients(id INTEGER, nom TEXT);\nCREATE TABLE commandes(id INTEGER, client_id INTEGER, montant INTEGER);\nINSERT INTO clients VALUES (1,'Zied'),(2,'Donia'),(3,'Hatem');\nINSERT INTO commandes VALUES (1,3,10),(2,3,20);", "Donia\nZied", True),
                  ("CREATE TABLE clients(id INTEGER, nom TEXT);\nCREATE TABLE commandes(id INTEGER, client_id INTEGER, montant INTEGER);\nINSERT INTO clients VALUES (1,'Rim'),(2,'Sami');\nINSERT INTO commandes VALUES (1,1,10),(2,NULL,5);", "Sami", True),
                  ("CREATE TABLE clients(id INTEGER, nom TEXT);\nCREATE TABLE commandes(id INTEGER, client_id INTEGER, montant INTEGER);\nINSERT INTO clients VALUES (7,'Olfa'),(8,'Nader');", "Nader\nOlfa", True)],
        "solutions": {"SQL": ["SELECT c.nom\nFROM clients c\nLEFT JOIN commandes o ON o.client_id = c.id\nWHERE o.id IS NULL\nORDER BY c.nom;\n", "SELECT nom\nFROM clients\nWHERE id NOT IN (SELECT client_id FROM commandes)\nORDER BY nom;\n",
                              "SELECT nom FROM clients WHERE commandes = 0;\n"]}},
}
# Verdict et sortie de chaque cas caché, relevés sur code-runner : exercice/langage/rang de la copie.
CODING_RESULTS = {
    "sales/PYTHON/0": [('PASSED', 'Gabès : 14\nSfax : 14\nTunis : 7\n'), ('PASSED', 'Tunis : 3\n'), ('PASSED', 'Sfax : 100\n'), ('PASSED', 'B : 20\nA : 12\nC : 11\n')],
    "sales/PYTHON/1": [('PASSED', 'Gabès : 14\nSfax : 14\nTunis : 7\n'), ('ERROR', 'Traceback (most recent call last):\n  File "/work/main.py", line 5, in <module>\n    ville, montant = ligne.split(";")\n    ^^^^^^^^^^^^^^\nValueError: not enough values to unpack (expected 2, got 1)\n'), ('PASSED', 'Sfax : 100\n'), ('PASSED', 'B : 20\nA : 12\nC : 11\n')],
    "sales/PYTHON/2": [('WRONG', 'Gabès : 5\nTunis : 7\nGabès : 9\nSfax : 14\n'), ('ERROR', 'Traceback (most recent call last):\n  File "/work/main.py", line 4, in <module>\n    ville, montant = ligne.split(";")\n    ^^^^^^^^^^^^^^\nValueError: not enough values to unpack (expected 2, got 1)\n'), ('PASSED', 'Sfax : 100\n'), ('WRONG', 'A : 3\nB : 20\nC : 11\nA : 9\n')],
    "sales/JAVASCRIPT/0": [('PASSED', 'Gabès : 14\nSfax : 14\nTunis : 7\n'), ('PASSED', 'Tunis : 3\n'), ('PASSED', 'Sfax : 100\n'), ('PASSED', 'B : 20\nA : 12\nC : 11\n')],
    "brackets/PYTHON/0": [('PASSED', 'oui\n'), ('PASSED', 'non\n'), ('PASSED', 'non\n'), ('PASSED', 'oui\n'), ('PASSED', 'non\n')],
    "brackets/PYTHON/1": [('PASSED', 'oui\n'), ('WRONG', 'oui\n'), ('PASSED', 'non\n'), ('PASSED', 'oui\n'), ('WRONG', 'oui\n')],
    "brackets/PYTHON/2": [('ERROR', '  File "/work/main.py", line 8\n    if pile = []:\n       ^^^^^^^^^\nSyntaxError: invalid syntax. Maybe you meant \'==\' or \':=\' instead of \'=\'?\n')] * 5,
    "brackets/JAVASCRIPT/0": [('PASSED', 'oui\n'), ('PASSED', 'non\n'), ('PASSED', 'non\n'), ('PASSED', 'oui\n'), ('PASSED', 'non\n')],
    "customers/SQL/0": [('PASSED', 'Donia\nZied\n'), ('PASSED', 'Sami\n'), ('PASSED', 'Nader\nOlfa\n')],
    "customers/SQL/1": [('PASSED', 'Donia\nZied\n'), ('WRONG', ''), ('PASSED', 'Nader\nOlfa\n')],
    "customers/SQL/2": [('ERROR', 'Error: in prepare, no such column: commandes\n   SELECT nom FROM clients WHERE commandes = 0; \n                   error here ---^\n')] * 3,
}
