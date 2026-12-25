# code-runner

Exécute le code des candidats pour les tests techniques (job-service) et pour l'éditeur partagé des entretiens (application-service). Le navigateur ne
lui parle jamais directement.

## Isolation

Le code vient d'inconnus : il est traité comme hostile.

- Python, PHP, JavaScript et SQL (SQLite) tournent dans des **interpréteurs compilés en WebAssembly**, exécutés par
  [wasmtime](https://wasmtime.dev). Un programme n'a ni réseau, ni processus, ni variable d'environnement, et ne voit que son dossier de travail en lecture seule.
- Chaque lancement a son propre processus, tué à la fin, sous des limites du système (`setrlimit`).
- Les résultats attendus ne sont jamais envoyés à ce service : un programme ne peut pas les lire.
- Le conteneur ne reçoit aucun secret, et son réseau est fermé (voir [docs/DEVOPS.md](../docs/DEVOPS.md)).

## Limites

| Variable | Défaut | Rôle |
|---|---|---|
| `RUN_CPU_SECONDS` | 8 | temps processeur d'un programme |
| `RUN_WALL_SECONDS` | 20 | durée totale, attentes comprises |
| `RUN_MEMORY_MB` | 256 | mémoire d'un programme |
| `RUN_OUTPUT_KB` | 64 | texte affiché |
| `RUN_WORKERS` | 4 au plus, selon les processeurs | programmes en même temps |
| `RUN_MAX_WAITING` | 200 | lancements en attente avant de répondre 503 |

Python est environ dix fois plus lent qu'en natif : prévoir des entrées de taille raisonnable. Seule la bibliothèque standard est disponible. Java n'est pas proposé :
nous n'avons pas trouvé d'interpréteur Java utilisable dans ce bac à sable.

## API (interne)

- `POST /run` `{language, code, inputs[1..20]}` → une liste de `{status, stdout, stderr, durationMs}`, dans l'ordre des entrées. `status` : `OK`, `ERROR`,
  `TIMEOUT`, `MEMORY_LIMIT`, `OUTPUT_LIMIT`. 503 quand trop de lancements attendent.
- `GET /health`

## Développement

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
npm ci --prefix runtimes --ignore-scripts   # interpréteurs, à l'empreinte figée
pytest -q                                   # les prépare au premier lancement
RUNTIMES_DIR=runtimes/dist uvicorn app.main:app --port 8090
```
