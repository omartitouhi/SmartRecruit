# SmartRecruit — DevOps

Ce document relie chaque notion du cours DevOps (Kubernetes, Services, Ingress, Helm, ConfigMaps/Secrets, PV/PVC,
Terraform, Ansible, Prometheus/Grafana, ELK) à son implémentation dans le projet, avec les commandes pour la démontrer.

```
                       ┌───────────── Ansible (deploy/ansible/) ─────────────┐
                       │ prépare la machine : Docker, kubectl, kind, helm,   │
                       │ terraform, clone du monorepo, puis lance Terraform  │
                       └──────────────────────────┬──────────────────────────┘
                                                  ▼
 ┌────────────────────────── Terraform (deploy/terraform/) ───────────────────────────┐
 │ module kind-cluster      cluster kind (ports 80/443 -> Ingress)                    │
 │ module platform-addons   ingress-nginx · metrics-server · kube-prometheus-stack    │
 │ module smartrecruit      images locales -> kind · chart smartrecruit · chart elk   │
 └────────────────────────────────────────────────────────────────────────────────────┘
        │                              │                                │
        ▼                              ▼                                ▼
 namespace smartrecruit         namespace monitoring             namespace logging
 (deploy/helm/smartrecruit)     (kube-prometheus-stack)          (deploy/helm/elk)
 frontend, api-gateway,         Prometheus ◄── ServiceMonitors   Filebeat (DaemonSet)
 6 services, ai-service,        Grafana   ◄── dashboard          └► Logstash └► Elasticsearch
 Postgres (StatefulSet)         Alertmanager ◄── PrometheusRule                 └► Kibana
```

| Dossier | Contenu |
|---|---|
| `*/Dockerfile`, `docker-compose.yml` | Images des 9 composants, développement local |
| `deploy/k8s/` | Manifestes Kustomize (base + overlays dev/prod), cluster kind, `scripts/dev.sh` |
| `deploy/helm/smartrecruit/` | Chart Helm de la plateforme (mêmes ressources que `deploy/k8s/`, plus monitoring) |
| `deploy/helm/elk/` | Chart Helm de la stack de logs (Elasticsearch, Logstash, Kibana, Filebeat) — [README](../deploy/helm/elk/README.md) |
| `deploy/monitoring/` | Valeurs du chart kube-prometheus-stack (Prometheus, Grafana, Alertmanager) |
| `deploy/terraform/` | Infrastructure as Code : cluster + toutes les releases Helm — [README](../deploy/terraform/README.md) |
| `deploy/ansible/` | Provisionnement d'une machine Ubuntu et déploiement — [README](../deploy/ansible/README.md) |
| `.github/workflows/pipeline.yml` | Pipeline CI/CD unique : tests → e2e + validation IaC → images ghcr.io → déploiement VM → tests de fumée |

## Correspondance cours → projet

| Notion du cours | Où dans le projet |
|---|---|
| Conteneurs, images | 8 `Dockerfile` (multi-stage pour Java et frontend, utilisateur non root UID 10001 pour Java et IA), `.dockerignore` |
| Pod, ReplicaSet, Deployment | `deploy/helm/smartrecruit/templates/deployments.yaml` (une boucle `range` sur `values.services`), `deploy/k8s/base/*.yaml` |
| Stratégies RollingUpdate / Recreate | `defaultStrategy` (RollingUpdate `maxSurge: 1`, `maxUnavailable: 0`) ; `user-service` en `Recreate` (volume RWO) |
| Rollout / rollback, historique | `revisionHistoryLimit: 10` ; voir [Rollout et rollback](#rollout-et-rollback) |
| readinessProbe / livenessProbe / startupProbe | Tous les conteneurs (actuator `health/liveness` et `health/readiness`, `/api/v1/ai/ready`) |
| Labels et selectors | `app.kubernetes.io/name` + `instance` (sélecteurs), `tier` (NetworkPolicies) |
| Service ClusterIP | `templates/services.yaml` (type par défaut) |
| Service NodePort | Overlay Kustomize `deploy/k8s/overlays/dev` (30080, 30090, 30001) ; chart : `serviceType: NodePort` + `nodePort` |
| Service headless | `postgres` (`clusterIP: None`) pour le StatefulSet |
| Ingress NGINX (fanout, host virtuel, TLS) | `templates/ingress.yaml` : `/api` → api-gateway, `/` → frontend ; dev `smartrecruit.local`, prod TLS cert-manager ; Kibana et Grafana sur leurs propres hôtes |
| Namespace | `smartrecruit`, `monitoring`, `logging` |
| ConfigMap (env, envFrom, volume) | `<release>-config` injectée par `envFrom` ; script d'init Postgres monté en volume ; pipeline Logstash et `filebeat.yml` montés en fichiers |
| Secret (`b64enc`, `secretKeyRef`) | `templates/secret.yaml` (`b64enc`, génération aléatoire + `lookup` pour garder les valeurs), injecté clé par clé |
| PV / PVC, StorageClass, accessModes, reclaim | PVC `cv-data` (RWO, `helm.sh/resource-policy: keep`) ; `volumeClaimTemplates` de Postgres, Elasticsearch, Prometheus ; StorageClass par défaut = provisionnement dynamique |
| StatefulSet | Postgres, Elasticsearch, Prometheus (nom stable + volume dédié) |
| DaemonSet | Filebeat (`deploy/helm/elk`), node-exporter (kube-prometheus-stack) : un pod par nœud |
| HPA, PDB, NetworkPolicy | `hpa.yaml`, `pdb.yaml`, `networkpolicies.yaml` (activés dans `values-prod.yaml`) |
| Helm : chart, `values.yaml`, `_helpers.tpl`, NOTES, tests, dev/prod | `deploy/helm/smartrecruit/` et `deploy/helm/elk/` ; `values-dev.yaml` / `values-prod.yaml` ; `helm test` |
| Terraform : providers, ressources, variables + `validation`, `locals`, `for`/`for_each`/`count`, conditions, outputs, modules, backend local, tfvars | `deploy/terraform/` (3 modules, `envs/dev.tfvars`, `envs/prod.tfvars`, backend `state/terraform.tfstate`) |
| Ansible : inventaire, groupes, `ansible.cfg`, playbook, `become`, `vars_files`, modules apt/template/service, `notify`/handlers, rôles, Jinja2, vault | `deploy/ansible/` (rôles `common`, `docker`, `k8s_tools`, `smartrecruit`) |
| Prometheus : pull/scraping, PromQL, Counter / Gauge / Histogram | `/actuator/prometheus` (Java), `/metrics` (IA), ServiceMonitors, PrometheusRule |
| Grafana | Tableau de bord « SmartRecruit - Vue d'ensemble » (`deploy/helm/smartrecruit/files/smartrecruit-dashboard.json`) |
| ELK + Filebeat | `deploy/helm/elk/` : Filebeat → Logstash (input/filter/output) → Elasticsearch → Kibana |

## Démarrage

Quatre façons de lancer la plateforme, de la plus légère à la plus complète. Toutes partent des images locales
construites par `docker compose build` à la racine du monorepo.

| Méthode | Commande | Contenu |
|---|---|---|
| Docker Compose | `docker compose up -d` | Développement au quotidien, sans Kubernetes |
| Kustomize sur kind | `deploy/k8s/scripts/dev.sh up` | Plateforme sur Kubernetes, accès par NodePorts |
| Helm | voir ci-dessous | Chart sur un cluster existant (minikube, kind...) |
| Terraform | `cd deploy/terraform && terraform init && terraform apply -var-file=envs/dev.tfvars` | Cluster kind + Ingress + monitoring + logs + application |
| Ansible | `cd deploy/ansible && ansible-playbook site.yml -K --ask-vault-pass` | Machine Ubuntu vierge → tout ce qui précède via Terraform |

Avec Terraform ou Ansible, ajouter au fichier hosts (`/etc/hosts` ou `C:\Windows\System32\drivers\etc\hosts`) :

```
127.0.0.1 smartrecruit.local grafana.smartrecruit.local kibana.smartrecruit.local
```

| Adresse | Service |
|---|---|
| http://smartrecruit.local | Interface (et `/api` vers le gateway) |
| http://grafana.smartrecruit.local | Grafana (utilisateur `admin`, mot de passe : `terraform output grafana_admin_password_command`) |
| http://kibana.smartrecruit.local | Kibana (Discover, data view `smartrecruit-*`) |

## E-mails : MailHog et SMTP (BE-NOTIF-02, BE-AUTH-08)

auth-service (vérification d'adresse, mot de passe oublié), user-service (invitations) et application-service
(changement de statut) envoient leurs e-mails avec Spring Mail, en arrière-plan après le commit : un serveur SMTP
indisponible est journalisé et ne bloque jamais l'action. La sonde `/actuator/health` ignore le SMTP.

Avec `docker compose`, le service `mailhog` capture tous les e-mails sans les délivrer : boîte de réception sur
**http://localhost:8025** (API `GET /api/v2/messages`, lue par `backend/e2e/e2e_full.py` et `backend/seed/seed_demo.py`
pour ouvrir les liens de vérification ; le job CI « e2e » attend aussi cette URL).

| Variable | Services | Défaut | Rôle |
|---|---|---|---|
| `SMTP_HOST` / `SMTP_PORT` | auth, user, application | `localhost` / `1025` (compose : `mailhog`) | Serveur SMTP (`spring.mail.*`) |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | idem | vides | Identifiants d'un SMTP réel |
| `SMTP_AUTH` / `SMTP_STARTTLS` | idem | `false` / `false` | Authentification et STARTTLS |
| `MAIL_ENABLED` | idem | `true` | `false` : l'e-mail est écrit dans les logs au lieu d'être envoyé |
| `MAIL_FROM` | idem | `SmartRecruit <no-reply@smartrecruit.local>` | Expéditeur |
| `FRONTEND_BASE_URL` | idem, job | `http://localhost:5173` | Adresse publique du frontend, base des liens des e-mails et des offres publiées |
| `EMAIL_VERIFICATION_REQUIRED` | auth | `true` | `false` : comptes créés déjà vérifiés (pas de SMTP) |
| `AUTH_SERVICE_URI` | application | `http://localhost:8081` | Lecture de l'e-mail du candidat à prévenir |
| `GDPR_RETENTION_MONTHS` | auth | `24` | BE-SEC-06 : mois sans connexion avant l'effacement d'un candidat (avertissement un mois avant ; minimum 2) |
| `GDPR_PURGE_CRON` | auth | `0 30 3 * * *` | Heure du job quotidien de purge (cron Spring, 6 champs) |
| `GDPR_PURGE_ENABLED` | auth | `true` | `false` : pas de job de purge (le suivi de l'activité reste actif) |
| `USER_SERVICE_URI` | auth | `http://localhost:8082` | Effacement d'un candidat purgé (droit à l'oubli de user-service) ; déjà dans la ConfigMap Kubernetes |
| `MAILHOG_SMTP_HOST_PORT` / `MAILHOG_UI_HOST_PORT` | compose | `1025` / `8025` | Ports publiés de MailHog |

Les liens précis restent surchargeables (`PASSWORD_RESET_LINK_BASE_URL`, `EMAIL_VERIFICATION_LINK_BASE_URL`,
`COMPANY_INVITATION_LINK_BASE_URL`). Sur Kubernetes (Kustomize et Helm), sans serveur SMTP dans le cluster, la
ConfigMap fixe `MAIL_ENABLED=false` et `EMAIL_VERIFICATION_REQUIRED=false` : pour activer les e-mails, renseigner
`SMTP_HOST`, `SMTP_PORT`, `FRONTEND_BASE_URL` et repasser les deux à `true`.

## Notifications push du navigateur (BE-NOTIF-03)

Désactivées sans clés. Pour les activer, générer une paire VAPID **une fois par environnement** et la mettre dans `.env`
(application-service ne démarre pas si les deux clés ne vont pas ensemble ; changer la paire oblige chacun à se réabonner) :

```bash
node -e "const k=require('crypto').createECDH('prime256v1');k.generateKeys();console.log('PUSH_PUBLIC_KEY='+k.getPublicKey('base64url'));console.log('PUSH_PRIVATE_KEY='+k.getPrivateKey('base64url'))"
```

`PUSH_SUBJECT` est le contact transmis aux serveurs push (`mailto:…` ou `https://…`). Il faut le frontend construit (pas `npm run dev`),
servi en https ou sur localhost, et une sortie HTTPS depuis application-service. La case est dans la cloche des notifications.

## Agendas Google / Outlook (BE-INT-04)

application-service synchronise les entretiens confirmés avec l'agenda Google ou Outlook des recruteurs qui l'ont
connecté (section « Agenda » de `/recruiter/profile`). **Sans identifiants, tout fonctionne** : les deux fournisseurs
apparaissent « Non configuré » et `POST /api/v1/calendar/{provider}/authorize` répond 503. Aucune variable n'est
obligatoire ; `docker compose` les transmet vides par défaut (à renseigner dans `.env`).

| Variable | Défaut | Rôle |
|---|---|---|
| `GOOGLE_CALENDAR_CLIENT_ID` / `GOOGLE_CALENDAR_CLIENT_SECRET` | vides | Client OAuth Google ; les deux requis pour activer Google Agenda |
| `MS_CALENDAR_CLIENT_ID` / `MS_CALENDAR_CLIENT_SECRET` | vides | Application Microsoft Entra ; les deux requis pour activer Outlook |
| `MS_CALENDAR_TENANT` | `common` | Comptes Microsoft acceptés (`common`, `organizations`, `consumers` ou un id de tenant) |
| `CALENDAR_REDIRECT_BASE_URL` | `FRONTEND_BASE_URL` | Base des URI de redirection `<base>/recruiter/calendar/callback/google` et `…/outlook` (pages de la SPA) |
| `CALENDAR_TOKEN_ENCRYPTION_KEY` | clé de développement | AES-256 (32 octets en base64, `openssl rand -base64 32`) chiffrant les jetons en base ; à changer en production (la changer rend les connexions existantes illisibles : les recruteurs reconnectent) |
| `GOOGLE_CALENDAR_*_URI`, `MS_CALENDAR_*_URI` | endpoints publics | Surcharges des URL d'autorisation, de jeton, de révocation et d'API (tests, proxy) |

Enregistrer les applications OAuth (une fois par environnement) :

- **Google** : console Google Cloud → projet → « API et services » → activer **Google Calendar API** ; « Écran de
  consentement OAuth » (type externe, champs d'application `openid`, `email`, `…/auth/calendar.events` ; ajouter les
  comptes de test tant que l'application n'est pas validée) ; « Identifiants » → « ID client OAuth » de type
  **Application Web**, URI de redirection autorisée `<CALENDAR_REDIRECT_BASE_URL>/recruiter/calendar/callback/google`
  (ex. `http://localhost:5173/recruiter/calendar/callback/google`). Reporter l'ID et le secret dans
  `GOOGLE_CALENDAR_CLIENT_ID` / `GOOGLE_CALENDAR_CLIENT_SECRET`.
- **Microsoft (Outlook)** : portail Azure → **Microsoft Entra ID** → « Inscriptions d'applications » → « Nouvelle
  inscription » (comptes de tout annuaire et comptes Microsoft personnels pour `common`), plateforme **Web**, URI de
  redirection `<CALENDAR_REDIRECT_BASE_URL>/recruiter/calendar/callback/outlook` ; « Autorisations d'API » → Microsoft
  Graph, délégué : `Calendars.ReadWrite`, `offline_access`, `openid`, `email` ; « Certificats et secrets » → nouveau
  secret client. Reporter l'« ID d'application (client) » et la valeur du secret dans `MS_CALENDAR_CLIENT_ID` /
  `MS_CALENDAR_CLIENT_SECRET`.

Puis `docker compose up -d --build application-service`. Les appels aux fournisseurs sont faits par application-service
(sortie HTTPS vers `oauth2.googleapis.com`, `www.googleapis.com`, `login.microsoftonline.com`, `graph.microsoft.com`).
Un refus de rafraîchissement passe la connexion en « À reconnecter » et notifie le recruteur dans l'application.

## Salle de visio : STUN et TURN (BE-INT-05)

Les navigateurs s'envoient directement l'image et le son. La caméra et le micro ne s'ouvrent qu'en **HTTPS** (ou sur `localhost`).

| Variable (application-service) | Défaut | Rôle |
|---|---|---|
| `INTERVIEW_STUN_URLS` | `stun:stun.l.google.com:19302` | Découverte de l'adresse publique. **Google voit l'adresse IP des participants** : mettre son propre serveur pour l'éviter, ou vide sur un réseau local |
| `INTERVIEW_TURN_URLS`, `INTERVIEW_TURN_SECRET` | vides | Relais pour les réseaux d'entreprise et mobiles qui bloquent la connexion directe |
| `INTERVIEW_ROOM_OPEN_BEFORE`, `INTERVIEW_ROOM_CLOSE_AFTER` | `15m`, `1h` | Ouverture avant l'heure, fermeture après la fin prévue |

**Sans TURN, une partie des appels n'aboutira pas** entre réseaux différents : en installer un avant la mise en production, par exemple
coturn sur une machine à adresse publique (ports 3478 et 49152-65535/udp ouverts) :

```bash
docker run -d --network host coturn/coturn -n --use-auth-secret --static-auth-secret=<secret> --realm=smartrecruit
# application-service : INTERVIEW_TURN_URLS=turn:<adresse>:3478  INTERVIEW_TURN_SECRET=<secret>
```

## Simulation d'entretien en vidéo : LFM3-VL-2B (AI-INT-03)

Deux serveurs locaux, facultatifs : **LFM3-VL-2B** (Liquid AI, llama.cpp) joue le recruteur et regarde le cadrage ; **Whisper**
(whisper.cpp) transcrit les réponses, car LFM3-VL n'accepte pas le son. Sans eux, le candidat écrit ses réponses, notées par règles.
Le modèle formule aussi les relances d'après toutes les réponses (AI-INT-04) ; sans lui, elles viennent des règles.
Les notes de l'IA pendant un entretien en visio (BE-NOTES-01) utilisent les deux mêmes serveurs ; sans Whisper, elles ne sont pas proposées.

```bash
docker compose -f docker-compose.yml -f docker-compose.interview-ai.yml up -d --build
# Avec une carte NVIDIA (environ 3 Go de mémoire vidéo) :
docker compose -f docker-compose.yml -f docker-compose.interview-ai.yml \
  -f docker-compose.interview-ai.gpu.yml up -d --build
```

Sans carte graphique, compter 20 à 50 s par réponse sur un portable, mesurés avant AI-INT-04 : le choix de la question suivante ajoute un
appel au modèle, en même temps que le retour ; au-delà de `VLM_TIMEOUT_SECONDS` (90 s), le retour vient des règles.
Pour l'inclure dans un simple `docker compose up -d`, mettre dans `.env`
`COMPOSE_FILE=docker-compose.yml;docker-compose.interview-ai.yml` (séparateur `:` sous Linux et macOS).

Le premier démarrage télécharge environ 1,5 Go de modèles dans le volume `ai_models` ; ensuite, rien ne sort de la plateforme. Sans ces
fichiers Compose, renseigner `VLM_BASE_URL` (`http://…/v1`) et `STT_BASE_URL` d'ai-service. Vérifier la licence de LFM3-VL-2B sur sa
page Hugging Face avant un usage commercial.

## Code des candidats : code-runner (BE-CODE-01)

`code-runner` exécute du code écrit par des inconnus. Chaque programme tourne dans un interpréteur WebAssembly, dans un processus à part, sans
réseau, sans fichier de la machine et sans variable d'environnement (détails : [code-runner/README.md](../code-runner/README.md)). Le déploiement ajoute une
seconde barrière :

- le service ne reçoit aucun secret, ni la configuration partagée, ni de jeton du cluster ;
- docker compose : réseau `sandbox` sans accès à Internet, partagé avec job-service et application-service seulement ; aucun port sur la machine ;
- Kubernetes : `tier: sandbox`, joignable par ces deux services, sans sortie hors du DNS (NetworkPolicy, en production) ;
- système de fichiers en lecture seule, aucune capacité Linux, mémoire et nombre de processus plafonnés.

`RUN_WORKERS` fixe le nombre de programmes en même temps (2) ; chacun peut prendre 256 Mo, à accorder avec la limite de mémoire. Arrêté, les essais
répondent 503 et les corrections attendent son retour.

## Stockage des CV : S3 (BE-OPS-17)

user-service chiffre chaque CV (AES-256-GCM, comme avant) puis le met dans un bucket S3 privé, `cvs`, créé au premier dépôt. Tous ses
exemplaires partagent ce bucket. Le ticket demandait MinIO, mais son dépôt est archivé et ses images ne sont plus distribuées : la
plateforme utilise **SeaweedFS**, compatible S3. Le code ne parle que S3 : MinIO, AWS, Scaleway ou OVH conviennent aussi.

| Variable | Défaut | Rôle |
|---|---|---|
| `CV_S3_ENDPOINT` | vide (compose, k8s : `http://object-storage:8333`) | Adresse du serveur S3 ; vide = fichiers dans `CV_STORAGE_DIR` (développement hors Docker) |
| `CV_S3_BUCKET`, `CV_S3_REGION` | `cvs`, `us-east-1` | Bucket et région |
| `CV_S3_ACCESS_KEY` / `CV_S3_SECRET_KEY` | `cv-storage` / dans `.env` | Compte ; le secret est obligatoire sous docker compose |

**Installation existante** : au premier `docker compose up`, le service `cv-migration` copie les CV du volume `cv_data`, les vérifie octet
par octet et n'efface rien ; user-service démarre ensuite. Il ne recopie plus rien après. Une fois un ancien CV téléchargé avec succès,
supprimer l'ancien volume, qui garderait sinon les CV des comptes effacés : `docker volume rm smartrecruit_cv_data` (stack arrêtée).
Kubernetes : [deploy/k8s/README.md](../deploy/k8s/README.md).

## Messages entre services : RabbitMQ (BE-OPS-13)

Les appels « au mieux » entre services passent par RabbitMQ : si le service qui doit les traiter est arrêté, ils attendent.

| Événement | Émis par | File | Lu par |
|---|---|---|---|
| `audit.recorded` | user-service, application-service | `dashboard-service.audit` | dashboard-service, qui garde la date réelle de l'action |
| `job.analysis-requested` | job-service | `ai-service.jobs` | ai-service |
| `match.score-requested` | application-service | `ai-service.jobs` | ai-service, qui répond par `match.scored` |
| `match.scored` | ai-service | `application-service.scores` | application-service |

Après trois échecs, un message va dans la file de même nom suivie de `.dead`. Une fois la cause corrigée, le relancer depuis l'interface
http://localhost:15672 (compte `smartrecruit`, mot de passe `RABBITMQ_PASSWORD`) : ouvrir la file `.dead`, « Move messages », et indiquer
la file d'origine. Sous Kubernetes, ouvrir d'abord un tunnel : `kubectl -n smartrecruit port-forward rabbitmq-0 15672`.

- `RABBITMQ_HOST` vide, ou serveur arrêté : les services s'appellent directement en HTTP, comme avant. Une panne ne bloque personne.
- Un message peut arriver deux fois (coupure au mauvais moment) : chaque traitement donne alors le même résultat.
- Échanges, files et compte viennent de `deploy/k8s/base/rabbitmq/`, rechargés à chaque démarrage. Après une modification, recopier le
  dossier dans `deploy/helm/smartrecruit/files/rabbitmq` (la CI vérifie qu'ils sont identiques).

## Schéma des bases : Flyway (BE-OPS-08)

Au démarrage, chaque service Spring applique les fichiers de `src/main/resources/db/migration` qui manquent à sa base, puis Hibernate vérifie
que les tables correspondent aux entités : sinon le service refuse de démarrer et nomme la colonne en cause. Plusieurs exemplaires peuvent
démarrer ensemble, Flyway les fait passer l'un après l'autre.

**Changer une entité** : ajouter dans le même commit un fichier `V2__nom_court.sql` (puis `V3__`…) avec le SQL PostgreSQL. Ne jamais modifier
un fichier déjà publié. Une colonne obligatoire sur une table remplie demande une valeur par défaut. Une nouvelle valeur d'un enum Java
demande de remplacer la contrainte `…_check` de la colonne, ce que la vérification au démarrage ne signale pas. Les tests unitaires
utilisent H2, sans ces fichiers : c'est le job e2e qui les essaie sur PostgreSQL.

**Base créée avant Flyway** : elle est reconnue et garde ses données. Si elle date d'une version plus ancienne, le service s'arrête avec
« missing column » ou « missing table » : lancer une seule fois avec `DDL_AUTO=update`, qui ajoute ce qui manque, puis l'enlever.

```bash
DDL_AUTO=update docker compose up -d
```

## Partage entre exemplaires : Redis (BE-OPS-14)

| Usage | Dans Redis | Redis arrêté ou `REDIS_HOST` vide |
|---|---|---|
| Limite de requêtes (connexion, inscription…) | Comptée une seule fois pour toutes les passerelles | Chaque passerelle compte seule : avec 2 exemplaires, un client peut faire jusqu'à 2 fois plus d'essais |
| Statistiques du tableau de bord | Gardées `STATS_CACHE_TTL` (60 s), marché de l'emploi 1 h | Chaque exemplaire garde les siennes, même durée |

Personne n'est bloqué par une panne : après un échec, un service laisse Redis tranquille 10 s, puis réessaie seul. Les chiffres auxquels il
manque une source ne sont pas gardés. Rien n'est écrit sur disque ; au-delà de 64 Mo, Redis retire d'abord ce qui expire le plus tôt.
Vérification avec deux passerelles réelles : `python backend/e2e/e2e_redis.py`.

## Recherche d'offres : OpenSearch (BE-OPS-15)

job-service met chaque offre publiée dans OpenSearch juste après son enregistrement, l'en retire à sa clôture, et compare tout chaque
minute pour rattraper une panne ou remplir un index neuf. La recherche accepte fautes, accents et synonymes (« devlopeur java »,
« dev java », « rh »), du plus pertinent au moins pertinent. OpenSearch ne donne que l'ordre et les identifiants : la base décide toujours
de ce qui est visible et applique les autres filtres.

| Variable | Défaut | Rôle |
|---|---|---|
| `SEARCH_URL` | vide (compose, k8s : `http://opensearch:9200`) | Vide ou injoignable : recherche exacte dans Postgres, nouvel essai après 30 s |
| `SEARCH_USERNAME`, `SEARCH_PASSWORD` | vides | Compte d'un OpenSearch protégé |
| `SEARCH_SYNC_INTERVAL` | `1m` | Délai entre deux comparaisons |

Les synonymes et l'analyse du français sont dans `backend/job-service/src/main/resources/search/jobs-index.json` ; après une modification,
le nouvel index se construit seul au démarrage. Les nombres par ville, contrat et niveau (`GET /api/v1/jobs/facets`) viennent de la base et
restent donc justes sans OpenSearch.

## Référencement et diffusion des offres (BE-JOB-25)

Google n'indexe que des pages accessibles depuis Internet : il faut un domaine public en HTTPS et `FRONTEND_BASE_URL` réglé sur ce domaine.

| Variable | Service | Défaut | Rôle |
|---|---|---|---|
| `FRONTEND_BASE_URL` | job, user | `http://localhost:5173` | Base des liens du plan du site, du flux XML et du balisage des offres |
| `JOBS_DEFAULT_COUNTRY` | job | `TN` | Code pays des lieux qui n'en nomment pas |

Une fois en ligne :
1. Vérifier une offre avec https://search.google.com/test/rich-results.
2. Déclarer le domaine dans la Google Search Console et lui donner `https://<domaine>/sitemap.xml`.
3. Donner `https://<domaine>/feeds/jobs.xml` aux sites d'emploi. Indeed demande un compte partenaire, et peut demander un e-mail et une région par
   offre, absents du flux.

Dans Kubernetes, ajouter ces variables à la ConfigMap : elles n'y sont pas par défaut.

## Déployer sur une VM cloud (Azure for Students)

`deploy/scripts/deploy-vm.sh` déploie tout depuis ce poste (Git Bash, WSL, Linux, macOS), sans jeton GitHub :

```bash
deploy/scripts/deploy-vm.sh azureuser@<ip-publique> -i ~/.ssh/smartrecruit_azure.pem
deploy/scripts/deploy-vm.sh azureuser@<ip-publique> -i ~/.ssh/smartrecruit_azure.pem --status   # état
```

1. Vérifie la VM (Ubuntu/Debian, RAM, disque) et choisit les options selon la RAM : monitoring à partir de 8 Go,
   ELK à partir de 14 Go (forcer avec `--monitoring`, `--logging`, ou désactiver avec `--no-...`).
2. Copie le code commité (`git archive HEAD`) dans `/opt/smartrecruit`.
3. Installe Ansible sur la VM, ajoute 4 Go de swap si besoin, génère les secrets propres à la VM
   (`deploy/ansible/inventory/group_vars/all/vault.yml`, lisible par l'utilisateur seulement).
4. Lance `deploy/ansible/site.yml` en local sur la VM (méthode `terraform` par défaut : kind + Helm + Ingress).
   Le déploiement continue même si la connexion SSH coupe (journal `/opt/smartrecruit/deploy.log`).

Adresses avec [nip.io](https://nip.io) (aucun DNS à configurer) : `http://<ip>.nip.io`, `http://grafana.<ip>.nip.io`,
`http://kibana.<ip>.nip.io`. Côté Azure, ouvrir dans le groupe de sécurité réseau de la VM le port **22** (votre IP)
et le port **80** (Internet). Taille conseillée : 8 Go de RAM au minimum (ex. B2ms), 16 Go pour activer ELK ;
disque de 64 Go (le disque de 30 Go par défaut est juste pour les images Docker).

## Helm

```bash
# Rendu sans installer (vérifie templates et valeurs)
helm install --dry-run --debug smartrecruit ./helm/smartrecruit -n smartrecruit -f deploy/helm/smartrecruit/values-dev.yaml

# Installation / mise à jour (dev : images locales, Ingress smartrecruit.local, secrets de dev)
helm upgrade --install smartrecruit ./helm/smartrecruit -n smartrecruit --create-namespace \
  -f deploy/helm/smartrecruit/values-dev.yaml

helm list -n smartrecruit
helm get manifest smartrecruit -n smartrecruit      # manifests réellement appliqués
helm test smartrecruit -n smartrecruit              # pod de test : gateway, IA et frontend répondent

# Mise à jour d'une valeur puis retour arrière
helm upgrade smartrecruit ./helm/smartrecruit -n smartrecruit -f deploy/helm/smartrecruit/values-dev.yaml \
  --set services.job-service.replicas=3
helm history smartrecruit -n smartrecruit
helm rollback smartrecruit 1 -n smartrecruit

# Paquet du chart
helm package deploy/helm/smartrecruit
```

Points notables du chart :
- **Un seul template par type d'objet** : `deployments.yaml` et `services.yaml` bouclent sur `values.services` ; ajouter un
  service = ajouter une entrée dans `values.yaml`.
- **`_helpers.tpl`** : noms, labels communs, sélecteurs, image `<registry>/<prefix><service>:<tag>`, référence de secret.
- **Secrets** : `secrets.create: true` génère les valeurs vides au premier `install` puis les relit (`lookup`) aux
  `upgrade` suivants ; en production `secrets.create: false` + `existingSecret: app-secrets` (créé hors dépôt).
- **`checksum/config`** : les pods redémarrent quand la ConfigMap change (`helm upgrade`).
- **Production** (`values-prod.yaml`) : images ghcr.io, 2 réplicas, TLS, HPA, PDB, NetworkPolicies, monitoring.

## Rollout et rollback

Démonstration de l'exercice 2 de l'examen sur un Deployment de SmartRecruit :

```bash
NS=smartrecruit
# Toute modification du template de pod crée une révision (ici une variable d'environnement ;
# en vrai : kubectl set image deploy/job-service job-service=<registre>/smartrecruit-job-service:<sha>)
kubectl -n $NS set env deploy/job-service DEMO_REVISION=2                              # révision 2
kubectl -n $NS annotate deploy/job-service kubernetes.io/change-cause="DEMO_REVISION=2" --overwrite
kubectl -n $NS rollout status deploy/job-service
kubectl -n $NS rollout history deploy/job-service
kubectl -n $NS get rs -l app.kubernetes.io/name=job-service      # un ReplicaSet par révision (pod-template-hash)
kubectl -n $NS rollout undo deploy/job-service                    # nouvelle révision = copie de la précédente
kubectl -n $NS rollout undo deploy/job-service --to-revision=1
```

- RollingUpdate (`maxSurge: 1`, `maxUnavailable: 0`) : un nouveau pod doit être *Ready* (readinessProbe) avant qu'un
  ancien soit arrêté, donc aucune interruption.
- Recreate : tous les anciens pods s'arrêtent avant le démarrage des nouveaux. Obligatoire avec un volume ReadWriteOnce partagé, ce qui
  n'est plus le cas d'aucun service depuis que les CV sont dans le stockage objet.
- Supprimer un ancien ReplicaSet efface sa révision de `rollout history` ; supprimer le ReplicaSet courant le fait
  recréer à l'identique (même hash de template).
- Avec Helm, `helm rollback` revient à une révision de *release* (tous les objets du chart), là où
  `kubectl rollout undo` ne revient que sur un Deployment.

## Stockage (PV / PVC)

```bash
kubectl get storageclass                 # (default) : provisionnement dynamique
kubectl -n smartrecruit get pvc          # data-object-storage-0, data-postgres-0
kubectl get pv                           # PV créés automatiquement, reclaimPolicy Delete
```

- `data-object-storage-0` (ReadWriteOnce, 1 Gi en dev) : CV chiffrés, dans le stockage objet (voir « Stockage des CV »).
- `volumeClaimTemplates` : un PVC par pod de StatefulSet (`data-postgres-0`, Elasticsearch, Prometheus).
- Sans `storageClassName`, le PVC prend la StorageClass par défaut (dynamique) ; pour lier un PV statique il faut
  `storageClassName: ""` et éventuellement `claimRef`, comme dans le TP PV/PVC.

## Terraform

Détails : [deploy/terraform/README.md](../deploy/terraform/README.md).

```bash
cd deploy/terraform
terraform init
terraform plan  -var-file=envs/dev.tfvars
terraform apply -var-file=envs/dev.tfvars
terraform output urls
terraform destroy -var-file=envs/dev.tfvars
```

- **Providers** : `tehcyx/kind`, `hashicorp/helm`, `hashicorp/kubernetes`, `hashicorp/null`, `hashicorp/random`.
- **Variables validées** : par exemple `environment` ∈ {dev, prod}, ports entre 1 et 65535, `admin_password` d'au moins
  12 caractères.
- **Secrets générés** : `random_password` et `random_bytes` (clé AES de 32 octets).
- **Boucles** : `for_each` sur les images à charger dans kind, `count` pour les composants optionnels, `for` pour les URLs.
- **Backend local** : `state/terraform.tfstate`, ignoré par git, comme le TP5. Étape suivante : S3 + verrou DynamoDB,
  ou Terraform Cloud.

## Ansible

Détails : [deploy/ansible/README.md](../deploy/ansible/README.md). La machine de contrôle doit être sous Linux ou WSL (Ansible ne tourne
pas nativement sous Windows).

```bash
cd deploy/ansible
ansible-galaxy collection install -r requirements.yml
ansible all -m ping
cp inventory/group_vars/all/vault.yml.example inventory/group_vars/all/vault.yml
ansible-vault encrypt inventory/group_vars/all/vault.yml
ansible-playbook site.yml -K --ask-vault-pass --check --diff   # simulation
ansible-playbook site.yml -K --ask-vault-pass
ansible-playbook site.yml -K --ask-vault-pass --tags deploy    # seulement le déploiement
```

`smartrecruit_deploy_method` choisit la suite : `terraform` (par défaut), `compose` ou `kind-script`.

## Monitoring : Prometheus et Grafana

Les services exposent leurs métriques, et Prometheus vient les lire (modèle *pull*) grâce aux ServiceMonitors du chart :

| Service | Endpoint | Bibliothèque |
|---|---|---|
| 6 services Spring Boot | `/actuator/prometheus` | Micrometer (`micrometer-registry-prometheus`) |
| Service IA | `/metrics` | `prometheus-fastapi-instrumentator` + `prometheus_client` |

Exemples de métriques par type (cf. exercice 1 de l'examen) :

| Métrique | Type | Description |
|---|---|---|
| `http_server_requests_seconds_count` / `http_requests_total` | Counter | Nombre total de requêtes HTTP (Java / IA) |
| `http_server_requests_seconds_bucket` / `http_request_duration_seconds_bucket` | Histogram | Durée des requêtes, par buckets |
| `smartrecruit_ai_match_requests_total{engine,outcome}` | Counter | Calculs de score de compatibilité |
| `smartrecruit_ai_match_score` | Histogram | Répartition des scores (0 à 100) |
| `jvm_memory_used_bytes`, `process_cpu_usage` | Gauge | Mémoire heap, CPU instantanés |
| `smartrecruit_ai_llm_calls_in_progress` | Gauge | Appels OpenRouter en cours |
| `up` | Gauge | 1 si la cible répond au scraping |

Requêtes PromQL utiles :

```promql
sum by (service) (rate(http_server_requests_seconds_count{namespace="smartrecruit"}[5m]))                 # req/s
histogram_quantile(0.95, sum by (le, service) (rate(http_server_requests_seconds_bucket[5m])))            # p95
sum by (service) (rate(http_server_requests_seconds_count{status=~"5.."}[5m]))
  / sum by (service) (rate(http_server_requests_seconds_count[5m]))                                       # erreurs
```

- **Installation** : par Terraform (`enable_monitoring = true`), ou à la main :
  `helm upgrade --install monitoring prometheus-community/kube-prometheus-stack -n monitoring --create-namespace -f deploy/monitoring/kube-prometheus-stack-values.yaml`,
  puis le chart smartrecruit avec `--set monitoring.enabled=true`.
- **Accès** : http://grafana.smartrecruit.local, ou
  `kubectl -n monitoring port-forward svc/monitoring-grafana 3000:80` et
  `kubectl -n monitoring port-forward svc/monitoring-kube-prometheus-prometheus 9090` (onglet *Status → Targets*).
- **Alertes** (PrometheusRule `smartrecruit-alerts`) : service injoignable, pods qui redémarrent en boucle, taux de 5xx
  au-dessus de 5 %, latence p95 au-dessus de 1 s, heap JVM au-dessus de 90 %.

## Suivre une requête : logs et Jaeger (BE-OPS-16)

La gateway donne à chaque requête un `traceId` (en-tête W3C `traceparent`), transmis aux services et aux tâches de fond, et présent
sur chaque ligne : entre crochets en local, champ `traceId` dans les logs JSON (Kibana : `traceId : "4bf9…"`).

```bash
docker compose logs | grep 4bf92f3577b34da6a3ce929d0e0e4736
```

**Jaeger** montre la même requête étape par étape, avec les durées : http://localhost:16686, coller le `traceId` en haut à droite ou
choisir `api-gateway` et « Find Traces ». Sous Kubernetes : `kubectl -n smartrecruit port-forward svc/jaeger 16686`. Une candidature envoyée
passe par `api-gateway`, `application-service`, `job-service`, `user-service` et, pour son score, `ai-service`, y compris à travers RabbitMQ.

| Variable | Défaut | Rôle |
|---|---|---|
| `TRACING_OTLP_URL` | vide (compose, k8s : `http://jaeger:4318/v1/traces`) | Collecteur OTLP/HTTP ; vide = traceId dans les logs seulement |
| `TRACING_SAMPLING` | `1.0` (prod : `0.1`) | Part des requêtes suivies, décidée par la gateway |

Les étapes portent le modèle de la route (`GET /api/v1/jobs/{id}`), la méthode et le code de réponse : ni identifiant, ni jeton, ni contenu.
Jaeger arrêté ne gêne personne : les services abandonnent leurs traces. Il garde les siennes en mémoire et les perd au redémarrage.

## Logs : ELK

Détails : [deploy/helm/elk/README.md](../deploy/helm/elk/README.md).

- **Filebeat** (DaemonSet) lit `/var/log/containers/*_smartrecruit_*.log` et ajoute les métadonnées Kubernetes.
- **Logstash** reçoit les logs (beats sur 5044) et les filtre :
  - `json` pour les logs ECS des services Spring (`LOGGING_STRUCTURED_FORMAT_CONSOLE=ecs`, posé par le chart) ;
  - `grok %{COMBINEDAPACHELOG}` pour nginx ;
  - `grok` sur le niveau de log pour uvicorn.
- **Elasticsearch** stocke un index par jour (`smartrecruit-AAAA.MM.JJ`).
- **Kibana** affiche le tout ; un Job Helm crée la data view `smartrecruit-*`.
- Exemple de requête KQL dans Discover : `service.name : "auth-service" and log.level : "ERROR"`.
- Avec `logstash.enabled=false`, Filebeat écrit directement dans Elasticsearch : c'est le compromis
  « Filebeat ou Logstash ? » vu en cours.

## CI/CD

Un seul workflow, [`.github/workflows/pipeline.yml`](../.github/workflows/pipeline.yml). Chaque étape est un job relié
à la suivante par `needs` : l'onglet *Actions* de GitHub affiche le pipeline sous forme de graphe fléché, et une
étape ne démarre que si toutes les précédentes ont réussi.

```
1 · Tests backend (×6) ─┐                     ┌─ 2 · Tests e2e ────────────┐
1 · Tests frontend ─────┼────────────────────►├─ 2 · Validation Kustomize ─┤
1 · Tests service IA ───┘                     ├─ 2 · Validation Helm ──────┼──► 3 · Images Docker (×8) ──► 4 · Déploiement VM Azure ──► 5 · Tests de fumée
                                              ├─ 2 · Validation Terraform ─┤
                                              └─ 2 · Validation Ansible ───┘
```

| Étape | Contenu |
|---|---|
| 1 · Tests | Maven `verify` des 6 services (matrice), lint + Vitest + build du frontend, ruff + pytest du service IA ; seuils de couverture : JaCoCo 85 % lignes / 75 % branches (`deploy/scripts/check_jacoco.py`), Vitest 85/80/80/85, pytest 90 % |
| 2 · Tests e2e | `docker compose up --build`, puis `backend/e2e/e2e_full.py`, données de démo et collection Postman via newman ; rapports (console, JUnit newman, logs des services) publiés dans l'artefact `e2e-reports` |
| 2 · Validation IaC | Overlays Kustomize + kubeconform ; `helm lint` / `helm template` + kubeconform (CRDs comprises) ; `terraform fmt` + `validate` ; yamllint + `ansible-playbook --syntax-check` (+ ansible-lint informatif) |
| 3 · Images Docker | Construction des 8 images ; publication sur ghcr.io (`sha`, `latest`) uniquement depuis `main` et les tags `v*` |
| 4 · Déploiement | `deploy/scripts/deploy-vm.sh` vers la VM Azure, depuis `main` uniquement, environnement GitHub `azure-vm` |
| 5 · Tests de fumée | L'interface, l'API (via l'Ingress), Grafana et Kibana répondent sur `http://<ip>.nip.io` |

Le déploiement tourne sur un **runner GitHub Actions auto-hébergé installé sur la VM** (label `smartrecruit-vm`) :
le runner contacte GitHub en sortie, donc aucun port à ouvrir dans Azure et aucune clé SSH stockée dans GitHub. Le job
archive le commit, puis lance `deploy/scripts/vm-install.sh` (Ansible en local). Un verrou empêche deux déploiements
simultanés (pipeline et poste).

Activer le déploiement (sinon les étapes 4 et 5 apparaissent « skipped ») :
1. Installer le runner sur la VM : `deploy/scripts/setup-runner.sh` (jeton à copier depuis *Settings → Actions →
   Runners → New self-hosted runner*).
2. Dans *Settings → Secrets and variables → Actions → Variables*, créer `DEPLOY_ENABLED=true` et `VM_HOST` (IP publique
   de la VM). Les tests de fumée partent des machines de GitHub : le port 80 de la VM doit être ouvert à Internet.

## Limites connues

- ELK en mode lab : nœud Elasticsearch unique, sécurité X-Pack désactivée. En production : ECK, ou un service managé
  avec TLS et authentification.
- Le déploiement en production n'est pas automatisé par la CI (images publiées, déploiement par Helm/Terraform à la main).
- Alertmanager n'a pas de destinataire configuré (Slack, e-mail) : les alertes restent visibles dans son interface.
- Les autres limites de la plateforme sur Kubernetes (Postgres et stockage objet uniques...) sont listées dans
  [deploy/k8s/README.md](../deploy/k8s/README.md).
