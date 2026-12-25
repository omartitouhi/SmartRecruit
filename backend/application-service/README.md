# SmartRecruit — Application Service

Candidatures, suivi de statut, historique.

**Epics couverts (Product Backlog SmartRecruit) :** Applications

## Stack
- Java 21, Spring Boot 4.1, Spring Data JPA, PostgreSQL
- Port par défaut : `8084`
- Base de données : `application_db`

## Lancer en local

```bash
./mvnw spring-boot:run
```

Nécessite une instance PostgreSQL locale (voir `docker-compose.yml` à la racine du monorepo pour lancer toute la stack) et la variable `CV_ENCRYPTION_KEY`
(valeur de développement dans `.env.example`) : sans elle, le service ne démarre pas.

## Structure

```
src/main/java/com/smartrecruit/application/
  controller/   # endpoints REST
  service/      # logique métier
  repository/   # accès données (Spring Data JPA)
  model/        # entités JPA
  dto/          # objets de transfert
  config/       # configuration (sécurité, CORS, etc.)
  exception/    # gestion des erreurs
```

## Endpoints

- `GET /api/v1/ping` — health check applicatif
- `GET /actuator/health` — health check Spring Boot Actuator

_À compléter au fil des sprints (voir Product Backlog)._
