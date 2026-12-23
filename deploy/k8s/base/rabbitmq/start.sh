#!/bin/sh
# BE-OPS-13 : RabbitMQ ne crée pas de compte quand il charge des définitions : il y est ajouté ici, avec le mot de passe de
# RABBITMQ_PASSWORD, donc aussi mis à jour quand celui-ci change.
set -eu
export HOME=/tmp  # cookie Erlang hors du volume, dont Kubernetes élargit les droits
hash=$(rabbitmqctl -q hash_password "${RABBITMQ_PASSWORD:?}" | tail -n 1)
sed "s|@PASSWORD_HASH@|$hash|" /config/definitions.json > /tmp/definitions.json
export RABBITMQ_CONFIG_FILE=/config/rabbitmq.conf RABBITMQ_ENABLED_PLUGINS_FILE=/config/enabled_plugins
unset RABBITMQ_PASSWORD
exec docker-entrypoint.sh rabbitmq-server
