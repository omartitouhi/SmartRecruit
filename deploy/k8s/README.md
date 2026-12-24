# SmartRecruit sur Kubernetes

> Les mêmes ressources existent aussi sous forme de chart Helm (`deploy/helm/smartrecruit`), installé avec monitoring et logs
> par Terraform : voir [DEVOPS.md](../../docs/DEVOPS.md). Kustomize reste la voie rapide (`deploy/k8s/scripts/dev.sh up`).

Manifestes [Kustomize](https://kustomize.io) de toute la plateforme (6 services Java, service IA, frontend,
Postgres). `docker-compose.yml` reste l'outil de développement au quotidien ; ce dossier sert à tester
le déploiement sur un cluster et à préparer la production.

```
deploy/k8s/
  base/            Deployments, Services, ConfigMap, Postgres, volume des CV (commun à tous les environnements)
  overlays/dev/    cluster local kind : images locales, NodePorts, secrets de développement
  overlays/prod/   images ghcr.io, Ingress, autoscaling, budgets de disponibilité, NetworkPolicies
  kind-config.yaml cluster kind (ports 8090, 8080, 8001 publiés sur la machine)
  scripts/dev.sh   up | load | status | logs <service> | down
```

## Développement local (kind)

Prérequis : Docker, [kind](https://kind.sigs.k8s.io), `kubectl`. Arrêter `docker compose` (mêmes ports).

```bash
deploy/k8s/scripts/dev.sh up
```

Le script crée le cluster, construit les images manquantes (`docker compose build`), les charge dans kind,
déploie l'overlay `dev` et attend que tout soit prêt. La clé et le modèle OpenRouter sont repris de `.env` (celui de
docker compose) ; sinon, les renseigner dans `deploy/k8s/overlays/dev/secrets.env` et `config.env` (ignorés par git).

| Adresse | Service |
|---|---|
| http://localhost:8090 | interface |
| http://localhost:8080 | API (gateway) |
| http://localhost:8001/docs | service IA |

Après une modification du code : `docker compose build <service>` puis `deploy/k8s/scripts/dev.sh load`.
`deploy/k8s/scripts/dev.sh down` supprime le cluster (et ses données).

## Production

1. Publier les images : l'étape « 3 · Images Docker » de `.github/workflows/pipeline.yml` les pousse sur `ghcr.io` (dépôts privés :
   créer un `imagePullSecret` ou rendre les paquets lisibles par le cluster).
2. Installer `ingress-nginx` et `cert-manager` (ClusterIssuer `letsencrypt`) ; remplacer le nom d'hôte dans
   `overlays/prod/ingress.yaml`.
3. Créer les secrets **avant** le déploiement (ils ne sont jamais dans le dépôt) :

```bash
kubectl create namespace smartrecruit
kubectl -n smartrecruit create secret generic app-secrets \
  --from-literal=DB_USER=... --from-literal=DB_PASSWORD=... \
  --from-literal=AUTH_DB_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=USER_DB_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=JOB_DB_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=APPLICATION_DB_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=DASHBOARD_DB_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=AI_DB_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=JWT_SECRET=... --from-literal=INTERNAL_AUTH_SECRET=... \
  --from-literal=CV_S3_SECRET_KEY="$(openssl rand -hex 24)" \
  --from-literal=RABBITMQ_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=REDIS_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=CV_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
  --from-literal=TWO_FACTOR_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
  --from-literal=CALENDAR_TOKEN_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
  --from-literal=ADMIN_EMAIL=... --from-literal=ADMIN_PASSWORD=... \
  --from-literal=PUSH_PUBLIC_KEY=... --from-literal=PUSH_PRIVATE_KEY=... \
  --from-literal=OPENROUTER_API_KEY=...
```

   Facultatif : `PUSH_PUBLIC_KEY` et `PUSH_PRIVATE_KEY` pour les notifications push du navigateur (voir
   [DEVOPS.md](../../docs/DEVOPS.md)).

   (ou Sealed Secrets / External Secrets). Les secrets de développement ne doivent jamais servir en production.
4. Figer les versions puis déployer :

```bash
cd deploy/k8s/overlays/prod
kustomize edit set image ghcr.io/omartitouhi/smartrecruit/api-gateway=ghcr.io/omartitouhi/smartrecruit/api-gateway:<sha>
kubectl apply -k .
```

   Sans `TWO_FACTOR_ENCRYPTION_KEY` ni `CALENDAR_TOKEN_ENCRYPTION_KEY`, les services démarrent avec les clés de développement,
   qui sont publiques : à toujours renseigner en production.

## Sécurité du namespace (BE-OPS-11)

L'overlay de production impose le profil Pod Security `restricted`, une `ResourceQuota` et une `LimitRange`
(`overlays/prod/limits.yaml`), et un budget de disponibilité pour chaque service à plusieurs exemplaires. Avec Helm, poser le
label soi-même : `kubectl label namespace smartrecruit pod-security.kubernetes.io/enforce=restricted`.

## Comptes Postgres (BE-OPS-08)

Chaque service se connecte avec un compte du même nom que sa base (`job_db`…), qui n'ouvre qu'elle ; mot de passe dans
`JOB_DB_PASSWORD`… `DB_USER` / `DB_PASSWORD` ne servent plus qu'à l'administration (création des comptes, sauvegardes). Le script
`accounts.sh`, relancé à chaque démarrage de Postgres, crée les comptes manquants, applique les mots de passe du Secret et rend à chaque
compte les tables d'une installation plus ancienne : pour en changer un, modifier le Secret, redémarrer `postgres`, puis le service.
**Mise à jour d'un cluster existant** : ajouter d'abord les six mots de passe au Secret, sinon les pods ne démarrent pas.

## Stockage des CV (BE-OPS-17)

Les CV, chiffrés par user-service, sont dans le bucket privé `cvs` du StatefulSet `object-storage` : user-service n'a plus de volume et
peut avoir plusieurs exemplaires. **Mise à jour d'un cluster existant**, dont les CV sont sur le volume `cv-data` :

```bash
# 1. Ajouter CV_S3_SECRET_KEY au Secret app-secrets, puis déployer : object-storage démarre, l'ancien volume est conservé.
# 2. Arrêter user-service le temps de la copie, copier, puis le relancer.
kubectl -n smartrecruit scale deploy/user-service --replicas=0
kubectl -n smartrecruit apply -f deploy/k8s/migration/cv-to-object-storage.yaml
kubectl -n smartrecruit wait --for=condition=complete job/cv-migration --timeout=10m
kubectl -n smartrecruit logs job/cv-migration            # « CV copiés et vérifiés : N »
kubectl -n smartrecruit scale deploy/user-service --replicas=2
# 3. Une fois les téléchargements vérifiés, supprimer l'ancien volume : il garderait les CV des comptes effacés ensuite.
kubectl -n smartrecruit delete job/cv-migration pvc/cv-data
```

Entre l'étape 1 et la fin de la copie, télécharger un ancien CV répond 404. Le `pg_dump` quotidien ne contient pas les CV : sauvegarder
aussi le volume `data-object-storage-0`. Avec un S3 managé, retirer `object-storage` et changer `CV_S3_ENDPOINT`, la région et les
identifiants de user-service.

## Messages entre services (BE-OPS-13)

Le StatefulSet `rabbitmq` garde les événements sur son volume ; ses échanges et ses files viennent de `base/rabbitmq/definitions.json`
(copié dans le chart Helm, `files/rabbitmq`). **Mise à jour d'un cluster existant** : ajouter d'abord `RABBITMQ_PASSWORD` et `REDIS_PASSWORD` au Secret.
Pour changer ce mot de passe : modifier le Secret, redémarrer `rabbitmq`, puis les services. Le reste est dans
[DEVOPS.md](../../docs/DEVOPS.md).

## Sauvegarde et restauration (BE-OPS-08)

Le CronJob `postgres-backup` fait chaque nuit à 2 h un `pg_dump` de chaque base sur le volume `postgres-backups`, gardé 7 jours.

```bash
# Sauvegarder maintenant
kubectl -n smartrecruit create job --from=cronjob/postgres-backup backup-manuel
kubectl -n smartrecruit logs job/backup-manuel
```

Pour restaurer une base (ici `job_db`), arrêter le service qui l'utilise, puis lancer un pod qui monte le volume, avec l'image
`postgres:16`, le même `securityContext` et le label `tier: backup` que le CronJob, et y exécuter :

```bash
ls -l /backups
pg_restore -h postgres --clean --if-exists --no-owner --role=job_db -d job_db /backups/job_db-<date>.dump
```

`--role` : les tables restaurées appartiennent au compte du service, qui sinon ne pourrait plus les lire.

Redémarrer ensuite le service. Le pipeline exécute ces commandes à chaque passage (étape « Tests e2e »), sur la base des
offres sous docker compose ; **le CronJob et son volume n'ont pas encore été essayés sur un cluster** : le faire une fois avant de
compter dessus. Les fichiers sont dans le même cluster que la base : les copier ailleurs pour survivre à sa perte.

## Limites connues (choix du MVP, à revoir avant une vraie production)

- **Un seul `object-storage`**, sans réplication : son arrêt empêche de déposer et de lire les CV. En production : S3 managé.
- **Postgres dans le cluster, sans réplication** (StatefulSet). En production : service managé ou opérateur (CloudNativePG).
- **Schéma de base** : `ddl-auto: update`, sans migrations. Plusieurs exemplaires qui démarrent en même temps peuvent se
  disputer la création des tables : déployer d'abord avec une réplique, ou ajouter Flyway.
- **Un seul `redis`** : pendant son arrêt, la limite de requêtes s'applique par exemplaire de gateway.
- **NetworkPolicies** : entrées et sorties limitées, mais non vérifiables sur kind (son CNI ne les applique pas) : à valider sur
  un cluster avec Calico ou Cilium. Le filtrage se fait par port, pas par nom de domaine : `ai-service` peut joindre tout
  serveur HTTPS public, pas seulement OpenRouter.
- **Métriques Prometheus** : exposées (`/actuator/prometheus`, `/metrics` pour l'IA) mais collectées seulement par le chart
  Helm (`monitoring.enabled`, voir [DEVOPS.md](../../docs/DEVOPS.md)) ; ces manifestes Kustomize ne créent pas de ServiceMonitor.
