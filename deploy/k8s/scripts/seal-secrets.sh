#!/usr/bin/env bash
# BE-OPS-09 : chiffre les secrets de production pour le cluster ; seul le résultat est versionné, seul le cluster peut le lire.
#   deploy/k8s/scripts/seal-secrets.sh
# 1er passage : crée overlays/prod/secrets.env (ignoré par git) avec des valeurs tirées au hasard ; compléter celles laissées vides.
# Passages suivants : chiffre ce fichier dans overlays/prod/sealed-secrets.yaml et l'ajoute aux ressources de l'overlay.
# Le certificat public du cluster est gardé dans sealed-secrets-cert.pem : on peut alors chiffrer sans accès au cluster.
# Demande kubectl, et kubeseal ou Docker.
set -euo pipefail
cd "$(dirname "$0")/../overlays/prod"

export MSYS_NO_PATHCONV=1  # Git Bash sous Windows : ne pas transformer /api/… en chemin de fichier
KUBESEAL_IMAGE=bitnami/sealed-secrets-kubeseal:0.33.1

if [ ! -f secrets.env ]; then
  umask 077
  {
    echo "DB_USER=smartrecruit"
    for key in DB_PASSWORD AUTH_DB_PASSWORD USER_DB_PASSWORD JOB_DB_PASSWORD APPLICATION_DB_PASSWORD DASHBOARD_DB_PASSWORD \
               AI_DB_PASSWORD CV_S3_SECRET_KEY RABBITMQ_PASSWORD REDIS_PASSWORD JWT_SECRET INTERNAL_AUTH_SECRET; do
      echo "$key=$(openssl rand -hex 32)"
    done
    for key in CV_ENCRYPTION_KEY TWO_FACTOR_ENCRYPTION_KEY CALENDAR_TOKEN_ENCRYPTION_KEY; do
      echo "$key=$(openssl rand -base64 32)"
    done
    echo "ADMIN_EMAIL="
    echo "ADMIN_PASSWORD="
    # Facultatifs : notifications push, service IA d'OpenRouter.
    echo "PUSH_PUBLIC_KEY="
    echo "PUSH_PRIVATE_KEY="
    echo "OPENROUTER_API_KEY="
  } > secrets.env
  echo "overlays/prod/secrets.env créé : renseigner ADMIN_EMAIL et ADMIN_PASSWORD, puis relancer. Le garder dans un coffre :"
  echo "sans CV_ENCRYPTION_KEY, les CV déjà enregistrés sont illisibles."
  exit 0
fi

for key in ADMIN_EMAIL ADMIN_PASSWORD; do
  grep -qE "^$key=.+" secrets.env || { echo "$key est vide dans overlays/prod/secrets.env" >&2; exit 1; }
done

seal() {
  if command -v kubeseal > /dev/null; then
    kubeseal --cert sealed-secrets-cert.pem "$@"
  else
    docker run --rm -i -v "$(pwd -W 2> /dev/null || pwd)/sealed-secrets-cert.pem:/cert.pem:ro" "$KUBESEAL_IMAGE" --cert /cert.pem "$@"
  fi
}

if [ ! -f sealed-secrets-cert.pem ]; then
  # Le contrôleur sert son certificat ; ainsi kubeseal n'a pas besoin d'accéder au cluster, même lancé par Docker.
  kubectl get --raw /api/v1/namespaces/kube-system/services/http:sealed-secrets-controller:8080/proxy/v1/cert.pem > cert.tmp \
    || { rm -f cert.tmp; echo "Contrôleur Sealed Secrets injoignable (voir deploy/k8s/README.md)" >&2; exit 1; }
  mv cert.tmp sealed-secrets-cert.pem
fi
kubectl -n smartrecruit create secret generic app-secrets --from-env-file=secrets.env --dry-run=client -o yaml \
  | seal --format yaml > sealed.tmp || { rm -f sealed.tmp; exit 1; }
mv sealed.tmp sealed-secrets.yaml
grep -q "  - sealed-secrets.yaml" kustomization.yaml || sed -i 's/^  - backup.yaml$/&\n  - sealed-secrets.yaml/' kustomization.yaml
echo "À commiter : overlays/prod/sealed-secrets.yaml, sealed-secrets-cert.pem et kustomization.yaml."
