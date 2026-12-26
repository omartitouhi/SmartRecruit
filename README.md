# SmartRecruit

Plateforme de recrutement assistée par IA : les candidats déposent leur CV, les recruteurs publient des offres, et un
service IA calcule un score de compatibilité expliqué critère par critère.

Monorepo : un seul dépôt pour le code, l'infrastructure et la documentation.

Au-delà du Product Backlog, la plateforme couvre aussi (`EXT-*`, contrats dans
[API_CONTRACTS.md §7](docs/API_CONTRACTS.md#7-enrichissements-métier-hors-product-backlog)) :

- **Offres enrichies** : mode de travail, fourchette de salaire, date limite avec clôture automatique, nombre de postes,
  duplication d'une offre ;
- **Côté candidat** : suivi des candidatures faites sur d'autres sites (avec extension de navigateur), offres favorites, lettre de motivation, page publique des entreprises, suivi détaillé
  (messages du recruteur, entretien planifié) ;
- **Côté recruteur** : décisions motivées, planification des entretiens, notes et évaluation d'équipe, pipeline Kanban,
  export CSV des candidats ;
- **Tests de code** : exercices notés par des cas cachés (Python, JavaScript, PHP, SQL), et éditeur partagé pendant l'entretien vidéo ;
- **Pilotage** : entonnoir par statut, délai moyen de décision, entretiens à venir, offres bientôt clôturées ;
- **Propositions d'embauche** : lettre remplie depuis un modèle et validée en interne, acceptation, négociation ou refus par le candidat,
  signature électronique simple (valeur juridique à vérifier avant tout contrat réel), documents et tâches d'arrivée ;
- **Équité de l'IA** : scores et décisions comparés par formation, lieu et expérience avec alertes, moteur de chaque score
  enregistré, revue humaine à la demande du candidat.

```
SmartRecruit/
├── backend/             6 microservices Spring Boot (gateway, auth, user, job, application, dashboard), e2e, seed
├── frontend/            SPA React (Vite) servie par nginx
├── ai-service/          Service IA FastAPI (parsing de CV, matching, recommandations, compétences manquantes)
├── code-runner/         Exécute le code des candidats dans un bac à sable WebAssembly (tests de code, éditeur partagé)
├── deploy/
│   ├── k8s/             Manifestes Kustomize (base + overlays dev/prod) et cluster kind
│   ├── helm/            Charts Helm : smartrecruit (plateforme + monitoring) et elk (logs)
│   ├── monitoring/      Valeurs de kube-prometheus-stack (Prometheus, Grafana, Alertmanager)
│   ├── terraform/       Infrastructure as Code : cluster kind + toutes les releases Helm
│   └── ansible/         Provisionnement d'une machine Ubuntu et déploiement
├── docs/                DATA_MODEL.md, API_CONTRACTS.md, DEVOPS.md
├── docker-compose.yml   Toute la stack en local
└── .github/workflows/   pipeline.yml : tests → e2e + validation IaC → images → déploiement → tests de fumée
```

## Lancer toute la stack

Prérequis : Docker (avec Compose).

```bash
cp .env.example .env
docker compose up --build
```

| Adresse | Service |
|---|---|
| http://localhost:5173 | Interface (ou `FRONTEND_HOST_PORT`) |
| http://localhost:8080 | API (gateway) |
| http://localhost:8000/docs | Service IA (Swagger) |
| http://localhost:8025 | MailHog : e-mails envoyés en local (vérification d'adresse, mot de passe, invitations) |

Un compte administrateur de développement est créé au démarrage (`ADMIN_EMAIL` / `ADMIN_PASSWORD` dans `.env`). Par
défaut le service IA utilise un moteur à règles ; renseigner `OPENROUTER_API_KEY` et `AI_ENGINE=llm` pour passer par
un LLM. Le copilote des recruteurs a besoin des deux pour une vraie conversation : sans clé, il reconnaît seulement les
demandes courantes et le dit. Données de démonstration : `python backend/seed/seed_demo.py` (voir [backend/README.md](backend/README.md)).
Pour une plateforme en activité (1 500 candidats, un an d'historique), ajouter ensuite `python backend/seed/seed_masse.py`.

## Déployer

| Méthode | Commande | Contenu |
|---|---|---|
| Kustomize sur kind | `deploy/k8s/scripts/dev.sh up` | Plateforme sur Kubernetes, accès par NodePorts |
| Helm | `helm upgrade --install smartrecruit ./deploy/helm/smartrecruit -n smartrecruit --create-namespace -f deploy/helm/smartrecruit/values-dev.yaml` | Chart sur un cluster existant |
| Terraform | `cd deploy/terraform && terraform init && terraform apply -var-file=envs/dev.tfvars` | Cluster kind + Ingress + Prometheus/Grafana + ELK + application |
| Ansible | `cd deploy/ansible && ansible-playbook site.yml -K --ask-vault-pass` | Machine Ubuntu vierge (VM cloud) → tout ce qui précède |
| VM cloud (Azure...) | `deploy/scripts/deploy-vm.sh azureuser@<ip> -i <clé.pem>` | Copie le code par SSH et lance Ansible sur la VM : http://&lt;ip&gt;.nip.io |

Détails, correspondance avec le cours DevOps et commandes de démonstration : [docs/DEVOPS.md](docs/DEVOPS.md).

## Documentation

| Document | Contenu |
|---|---|
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md) | Structures de données, enums et contrats partagés (référence commune aux 3 composants) |
| [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md) | Contrats d'API entre services et vers le frontend |
| [docs/DEVOPS.md](docs/DEVOPS.md) | Docker, Kubernetes, Helm, Terraform, Ansible, Prometheus/Grafana, ELK, CI |
| [docs/qualite/](docs/qualite/) | Projet ISO/IEC 25010 : conception, matrice de traçabilité, rapport de conformité, guide d'installation et des tests, soutenance |
| [quality/](quality/) | Tests E2E Playwright, charge k6, fiabilité, script `run-all.sh` et rapports d'exécution (`quality/reports/`) |
| [backend/README.md](backend/README.md) | Architecture des microservices, sécurité, tests de bout en bout |
| [frontend/README.md](frontend/README.md) | Application React, mode mock, structure |
| [ai-service/README.md](ai-service/README.md) | Moteurs règles / LLM, endpoints IA, métriques |
| [code-runner/README.md](code-runner/README.md) | Exécution du code des candidats : langages, limites, isolation |

## Historique

Ce dépôt réunit les anciens dépôts `smartrecruit-backend`, `smartrecruit-frontend` et `smartrecruit-ia`, avec tout
leur historique git (chaque dépôt réécrit dans son sous-dossier). `git log -- backend/` montre l'historique du
backend ; `git log --follow` suit les fichiers déplacés vers `deploy/` et `docs/`.
