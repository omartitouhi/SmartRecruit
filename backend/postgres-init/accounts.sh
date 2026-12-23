#!/usr/bin/env bash
# BE-OPS-08 : une base et un compte du même nom par service, limité à cette base (mot de passe : AUTH_DB_PASSWORD...).
# Relançable : crée ce qui manque, met à jour les mots de passe et donne à chaque compte les tables de sa base,
# pour les installations d'avant les comptes dédiés. Copies : deploy/k8s/base/postgres.yaml et chart Helm.
set -euo pipefail

for DB in auth_db user_db job_db application_db dashboard_db ai_db; do
  VAR="${DB^^}_PASSWORD"
  export DB ACCOUNT_PASSWORD="${!VAR:?mot de passe manquant}"
  psql -qXAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres <<'SQL'
\getenv db DB
\getenv password ACCOUNT_PASSWORD
SELECT format('CREATE ROLE %I LOGIN', :'db') WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'db') \gexec
ALTER ROLE :"db" PASSWORD :'password';
SELECT format('CREATE DATABASE %I', :'db') WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'db') \gexec
ALTER DATABASE :"db" OWNER TO :"db";
REVOKE CONNECT, TEMPORARY ON DATABASE :"db" FROM PUBLIC;
SQL
  psql -qXAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$DB" <<'SQL'
\getenv db DB
SELECT format('ALTER %s %I.%I OWNER TO %I',
              CASE c.relkind WHEN 'S' THEN 'SEQUENCE' WHEN 'v' THEN 'VIEW' ELSE 'TABLE' END, n.nspname, c.relname, :'db')
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'S') AND pg_get_userbyid(c.relowner) <> :'db'
  -- Une séquence liée à une colonne suit sa table.
  AND NOT (c.relkind = 'S' AND EXISTS (SELECT FROM pg_depend d
           WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype IN ('a', 'i')))
\gexec
SQL
done
echo "Comptes des services prêts"
