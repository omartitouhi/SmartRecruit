#!/bin/sh
# BE-OPS-17 : copie une seule fois les CV chiffrés de l'ancien volume (/data/cvs) dans le stockage objet, puis vérifie
# chaque fichier octet par octet. Rien n'est supprimé. Relançable : une copie interrompue reprend. Le témoin « .migrated »
# empêche de recopier ensuite un CV effacé entre-temps (droit à l'oubli).
# Lancé par docker compose et par deploy/k8s/migration (copie du script), image rclone/rclone.
set -eu
export RCLONE_CONFIG=/tmp/rclone.conf RCLONE_CONFIG_S3_TYPE=s3 RCLONE_CONFIG_S3_PROVIDER=Other \
  RCLONE_CONFIG_S3_ENDPOINT="$CV_S3_ENDPOINT" RCLONE_CONFIG_S3_ACCESS_KEY_ID="$CV_S3_ACCESS_KEY" \
  RCLONE_CONFIG_S3_SECRET_ACCESS_KEY="$CV_S3_SECRET_KEY" RCLONE_CONFIG_S3_REGION="${CV_S3_REGION:-us-east-1}"
target="s3:${CV_S3_BUCKET:-cvs}"

rclone mkdir "$target"
if [ -n "$(rclone lsf "$target" --include .migrated)" ]; then
  echo "CV déjà copiés"
  exit 0
fi
rclone copy /data/cvs "$target" --include '*.cv'
rclone check /data/cvs "$target" --include '*.cv' --one-way --download
date | rclone rcat "$target/.migrated"
echo "CV copiés et vérifiés : $(rclone lsf "$target" --include '*.cv' | wc -l)"
