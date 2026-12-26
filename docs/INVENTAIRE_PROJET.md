# SmartRecruit : inventaire du projet

> Document de validation de la matière DevOps. Il recense tout ce que contient le projet : composants applicatifs,
> infrastructure déployée, outils, pipeline, tests, sécurité et documentation.

| | |
|---|---|
| **Projet** | SmartRecruit, plateforme de recrutement assistée par IA |
| **Version** | 1.0.0 (tag `v1.0.0`, Release GitHub) |
| **Dépôt** | https://github.com/omartitouhi/SmartRecruit (monorepo) |
| **Déploiement** | VM Azure, cluster Kubernetes kind, déployé par le pipeline GitHub Actions |
| **Interface** | http://172.201.107.188.nip.io |

---

## 1. Présentation en bref

Les candidats déposent leur CV, les recruteurs publient des offres, et un service d'IA calcule un **score de compatibilité
sur 100**, expliqué critère par critère. Trois rôles : **candidat**, **recruteur**, **administrateur**.

Architecture en **microservices** : 8 composants applicatifs plus une base PostgreSQL, reliés par une passerelle unique.

## 2. L'équipe

| Membre | Domaine | Tickets assignés |
|---|---|---|
| wael-turki | Backend | 65 |
| medkadhem | Backend | 65 |
| dridiyassin | Frontend | 64 |
| omartitouhi | IA, dashboard, DevOps | 64 |

Le tableau de projet GitHub regroupe **258 user stories** (`BE-*`, `FE-*`, `AI-*`) réparties dans 3 dépôts d'origine
(`smartrecruit-backend`, `smartrecruit-frontend`, `smartrecruit-ia`), réunis dans ce monorepo avec leur historique.

## 3. Composants applicatifs

| # | Composant | Technologie | Port | Rôle | Base de données |
|---|---|---|---|---|---|
| 1 | `api-gateway` | Java 21, Spring Boot 4.1 | 8080 | Point d'entrée unique : JWT, limitation de débit, identité signée | n/a |
| 2 | `auth-service` | Java 21, Spring Boot | 8081 | Comptes, connexion, jetons, mot de passe oublié | `auth_db` |
| 3 | `user-service` | Java 21, Spring Boot | 8082 | Profils candidats, CV chiffrés (AES), entreprises, invitations | `user_db` |
| 4 | `job-service` | Java 21, Spring Boot | 8083 | Offres, recherche, favoris, recommandations | `job_db` |
| 5 | `application-service` | Java 21, Spring Boot | 8084 | Candidatures, scores, entretiens, notes, historique | `application_db` |
| 6 | `dashboard-service` | Java 21, Spring Boot | 8085 | Statistiques, journal d'audit, modération | `dashboard_db` |
| 7 | `ai-service` | Python 3.13, FastAPI | 8000 | Analyse de CV et d'offres, matching, recommandations | `ai_db` |
| 8 | `frontend` | React 19, Vite, nginx | 80 | Interface web (pages candidat, recruteur, admin) | n/a |
| 9 | `postgres` | PostgreSQL 16 | 5432 | 6 bases logiques, une par service | n/a |

**Moteurs de l'IA** : `rules` (règles et catalogue de compétences, par défaut) ou `llm` (OpenRouter, modèle
`anthropic/claude-haiku-5.5`).

## 4. Infrastructure déployée sur la VM

Les chiffres ci-dessous sont calculés à partir de la configuration déployée (`values-dev`, charts ELK et Prometheus).
Les valeurs marquées **≈** viennent de charts externes et peuvent varier d'une unité. La section 11 donne les commandes
qui affichent les chiffres exacts.

### 4.1 Vue générale

| Élément | Valeur |
|---|---|
| Machines (VM Azure) | **1** |
| Nœuds Kubernetes | **1** (cluster kind, un nœud `control-plane` qui exécute aussi les applications) |
| Namespaces applicatifs | **3** : `smartrecruit`, `monitoring`, `logging` |
| Namespaces système | **3** : `kube-system`, `ingress-nginx`, `local-path-storage` |
| Pods en fonctionnement | **≈ 30** |
| Services Kubernetes | **≈ 25** |
| Ingress | **3** (application, Grafana, Kibana) |
| Volumes persistants | **4** (CV, Postgres, Elasticsearch, Prometheus) |

### 4.2 Namespace `smartrecruit` : 9 pods

| Pod | Réplicas | Type | Service |
|---|---|---|---|
| api-gateway | 1 | Deployment | ClusterIP 8080 |
| auth-service | 1 | Deployment | ClusterIP 8081 |
| user-service | 1 | Deployment (Recreate, volume RWO) | ClusterIP 8082 |
| job-service | 1 | Deployment | ClusterIP 8083 |
| application-service | 1 | Deployment | ClusterIP 8084 |
| dashboard-service | 1 | Deployment | ClusterIP 8085 |
| ai-service | 1 | Deployment | ClusterIP 8000 |
| frontend | 1 | Deployment | ClusterIP 80 |
| postgres-0 | 1 | StatefulSet | Service headless 5432 |

Autres objets : 1 ConfigMap, 1 Secret, 1 Ingress, 2 volumes (`cv-data` et `data-postgres-0`, 2 Gi chacun).

### 4.3 Namespace `logging` (stack ELK) : 4 pods et 1 Job

| Pod | Type | Rôle |
|---|---|---|
| Elasticsearch | StatefulSet (volume 5 Gi) | Stockage et indexation des logs |
| Logstash | Deployment | Transformation et filtrage |
| Kibana | Deployment, Ingress | Recherche et visualisation |
| Filebeat | DaemonSet | Collecte, un pod par nœud |
| Job `data-view` | Job | Crée la data view `smartrecruit-*` |

### 4.4 Namespace `monitoring` (kube-prometheus-stack) : ≈ 6 pods

| Pod | Rôle |
|---|---|
| prometheus-operator | Gère les ressources Prometheus |
| Prometheus | Collecte des métriques (volume 5 Gi, rétention 7 jours) |
| Alertmanager | Réception des alertes |
| Grafana | Tableaux de bord |
| kube-state-metrics | Métriques des objets Kubernetes |
| node-exporter | Métriques de la machine (DaemonSet) |

### 4.5 Namespaces système

| Namespace | Contenu |
|---|---|
| `ingress-nginx` | 1 pod : le contrôleur Ingress, qui écoute sur les ports 80 et 443 de la VM |
| `kube-system` | ≈ 9 pods : CoreDNS ×2, etcd, API server, controller-manager, scheduler, kube-proxy, kindnet, metrics-server |
| `local-path-storage` | 1 pod : provisionnement dynamique des volumes |

### 4.6 Production (`values-prod`)
Deux réplicas par service (`user-service` reste à 1), **HPA** (autoscaling), **PDB**, **NetworkPolicies**, TLS par
cert-manager, monitoring activé, images au tag de version, jamais `latest`.

## 5. Outils DevOps

| Domaine | Outil | Rôle | Dans le projet |
|---|---|---|---|
| Conteneurs | **Docker** | Construit les images | 8 Dockerfile multi-stage, utilisateur non root (UID 10001) |
| Conteneurs | **Docker Compose** | Stack locale | 9 conteneurs |
| Registre | **ghcr.io** | Stocke les images | `ghcr.io/omartitouhi/smartrecruit/<service>` |
| Orchestration | **Kubernetes** (kind) | Fait tourner les conteneurs | 1 nœud, 3 namespaces |
| Orchestration | **Kustomize** | Manifestes base + overlays | `deploy/k8s/` (dev, prod) |
| Réseau | **Ingress NGINX** | Entrée HTTP | `/api` vers la gateway, `/` vers le frontend |
| Métriques | **metrics-server** | CPU/mémoire des pods | Nécessaire au HPA |
| Packaging | **Helm** | Installe l'application et ELK | 2 charts maison, 5 releases au total |
| IaC | **Terraform** (≥ 1.5) | Crée cluster et releases | 3 modules, `dev.tfvars`, `prod.tfvars` |
| Configuration | **Ansible** | Prépare la VM | 4 rôles, Vault |
| CI/CD | **GitHub Actions** | Pipeline automatisé | 5 étapes, 22 jobs environ |
| CI/CD | **Runner self-hosted** | Déploie sur la VM | Label `smartrecruit-vm` |
| Supervision | **Prometheus** | Collecte des métriques | 7 cibles, 6 alertes |
| Supervision | **Grafana** | Tableaux de bord | Dashboard « SmartRecruit - Vue d'ensemble » |
| Supervision | **Alertmanager** | Alertes | Aucun destinataire configuré |
| Logs | **ELK** (Filebeat, Logstash, Elasticsearch, Kibana) | Logs centralisés | Chaîne complète dans `logging` |

Versions installées sur la VM par Ansible : kubectl 1.33.3, kind 0.33.0, Helm 3.18.4, Terraform 1.12.2.

## 6. Pipeline CI/CD

Un seul workflow, `.github/workflows/pipeline.yml`. Chaque étape ne démarre que si la précédente a réussi.

| Étape | Jobs | Contenu |
|---|---|---|
| **1. Tests** | 8 | Backend (matrice de 6 services, JaCoCo), frontend (lint, Vitest, `npm audit`, build), IA (ruff, pytest, Bandit, pip-audit) |
| **2. Validation IaC** | 4 | Kustomize + kubeconform, Helm lint + template, Terraform fmt + validate, Ansible yamllint + syntax-check ; `check_versions.py` ; refus d'une image `latest` en production |
| **3. Images et release** | 8 + 1 | Build, scan Trivy et publication des 8 images (tags : sha, version, latest) ; Release GitHub sur un tag `v*` |
| **4. Déploiement** | 1 | Runner de la VM : Ansible, puis Terraform, puis Helm |
| **5. Tests de fumée** | 1 | Interface, API via l'Ingress, Grafana, Kibana |

Déclencheurs : push sur toute branche, tags `v*`, pull request vers `main`, lancement manuel. Un nouveau push annule le
pipeline en cours sur la même branche.

Workflows annexes : **CodeQL** (Java, TypeScript, Python, GitHub Actions ; à chaque push et chaque lundi) et
**Dependabot** (Maven, npm, pip, Docker, GitHub Actions ; chaque semaine).

## 7. Environnements et accès

| Environnement | Accès | Remarque |
|---|---|---|
| Local | `docker compose up --build` | http://localhost:5173 |
| Dev (VM Azure) | http://172.201.107.188.nip.io | Application, kind, monitoring, ELK |
| Grafana | http://grafana.172.201.107.188.nip.io | Utilisateur `admin` ; mot de passe dans le Secret `monitoring-grafana` |
| Kibana | http://kibana.172.201.107.188.nip.io | Data view `smartrecruit-*` |
| Prod (modèle) | `values-prod.yaml`, `envs/prod.tfvars` | Cluster existant, TLS, secrets externes |

Données de démonstration : `python backend/seed/seed_demo.py` (5 entreprises, 25 offres, 19 candidats avec CV analysés). `python backend/seed/seed_masse.py` y ajoute un an
d'activité fictive (55 entreprises, 780 offres, 1 500 candidats, plus de 8 000 candidatures).
Comptes de démo : `candidat@smartrecruit.test` et `recruteur@smartrecruit.test`, mot de passe `Motdepasse123`.

## 8. Tests et qualité

| Domaine | Outils | Volume |
|---|---|---|
| Backend Java | JUnit, JaCoCo | ≈ 616 tests (6 services) |
| Frontend | Vitest, Testing Library | ≈ 383 tests |
| Service IA | pytest, pytest-cov | ≈ 120 tests |
| Bout en bout | Playwright (`quality/e2e-ui`), script `backend/e2e` | Parcours candidat, recruteur, accessibilité |
| Charge | k6 (`quality/perf`) | Recherche à fort volume |
| Fiabilité | pytest (`quality/reliability`) | Mode dégradé, reprise |
| API | Collection Postman | `quality/postman` |

Décomptes obtenus par recherche dans les sources. Le référentiel qualité est la norme **ISO/IEC 25010** (rapport de
conformité, matrice de traçabilité, rapport de conception, guide d'installation).

## 9. Sécurité

| Niveau | Mesure |
|---|---|
| Code | CodeQL (SAST), Bandit |
| Dépendances | `npm audit`, `pip-audit`, Dependabot |
| Images | Trivy : rapport SARIF dans l'onglet Security, échec sur une faille CRITICAL corrigeable |
| Conteneurs | Non root, système de fichiers racine en lecture seule, capabilities retirées, seccomp `RuntimeDefault` |
| Réseau | NetworkPolicies : `default-deny` puis ouvertures minimales (production) |
| Secrets | Aucun secret réel dans le dépôt : générés (Terraform, Helm), Ansible Vault, Secret externe en production |
| Application | JWT validé à la passerelle, identité signée entre services, rôles `CANDIDATE` / `RECRUITER` / `ADMIN`, CV chiffrés (AES-256), limitation de débit, droit à l'effacement (RGPD) |
| Pipeline | Permissions minimales, versions de Trivy figée, vérification de l'alignement des versions |

## 10. Documentation

| Document | Contenu |
|---|---|
| `README.md` | Présentation, lancement, déploiement |
| `docs/DEVOPS.md` | Correspondance entre chaque notion du cours et le projet |
| `docs/DEVOPS_DETAILLE.docx` | Dossier DevOps détaillé (17 chapitres, questions de soutenance, glossaire) |
| `docs/OUTILS_DEVOPS.docx` | Explication de chaque outil |
| `docs/DATA_MODEL.md`, `docs/API_CONTRACTS.md` | Modèle de données et contrats d'API |
| `docs/*.pdf` | Conception, conformité ISO 25010, traçabilité, guide d'installation |
| `deploy/terraform/README.md`, `deploy/ansible/README.md`, `deploy/helm/elk/README.md` | Détails par outil |

## 11. Commandes de vérification (à lancer sur la VM)

```bash
kubectl get nodes
kubectl get pods -A --no-headers | awk '{print $1}' | sort | uniq -c
kubectl get svc -A --no-headers | awk '{print $1}' | sort | uniq -c
kubectl get deploy,sts,ds -A
kubectl get ingress,pvc -A
kubectl top nodes && kubectl top pods -A
helm list -A
```

## 12. Limites connues

- ELK en mode laboratoire : un seul nœud Elasticsearch, sécurité X-Pack désactivée.
- Le déploiement en production réelle n'est pas automatisé par la CI (la CI déploie la VM de démonstration).
- Alertmanager n'a pas de destinataire (Slack, e-mail) : les alertes restent visibles dans son interface.
- État Terraform local (pas de backend distant).
- Postgres unique, et `user-service` limité à 1 réplique à cause du volume des CV en lecture-écriture unique.
- Les Secrets Kubernetes sont encodés en base64, pas chiffrés : Sealed Secrets ou External Secrets en production.
