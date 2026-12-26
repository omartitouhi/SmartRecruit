# SmartRecruit — Contrats d'API des modules restants

Complète `DATA_MODEL.md` (§1 conventions : UUID, dates ISO 8601 UTC, JSON camelCase, pagination
`{content,page,size,totalElements,totalPages}`, erreurs `{timestamp,status,error,message,path}` avec
`fieldErrors` `{champ: message}` sur les 400 de validation ; ai-service répond 422 à une entrée invalide). **Ce fichier fait foi** pour les tickets
BE-COMP, BE-JOB, BE-APP, BE-CV-02, BE-MATCH, BE-DASH, BE-ADMIN ; le frontend s'adapte à ces chemins.

## 0. Règles communes

- Rôles : `CANDIDATE`, `RECRUITER`, `ADMIN` (identité signée par le gateway, déjà gérée par
  `GatewayIdentityFilter` / `AuthenticatedUser` de chaque service) et `SERVICE` (appels internes).
- Endpoints internes : `/internal/v1/**`, jamais routés par le gateway, `@PreAuthorize("hasRole('SERVICE')")`.
  Un service appelle un autre avec l'identité `SERVICE` signée (voir `InternalIdentityVerifier.addServiceIdentity`
  dans user-service et `ServiceRestClients` dans job-service ; secret `INTERNAL_AUTH_SECRET`).
- Clients HTTP Java : toujours `HttpClient.Version.HTTP_1_1` (uvicorn ne gère pas h2c), timeouts courts.
- URLs des services (propriétés `services.<nom>-uri`, variables `<NOM>_SERVICE_URI`) :
  `auth-service` 8081, `user-service` 8082, `job-service` 8083, `application-service` 8084,
  `dashboard-service` 8085, `ai-service` 8000 (préfixe `/api/v1/ai`).
- Les appels internes « best effort » (IA, audit, comptage) ne doivent jamais faire échouer la requête
  utilisateur : mode dégradé (valeur nulle / log warn sans donnée personnelle).
- Schéma versionné par Flyway (BE-OPS-08, voir `DEVOPS.md`). Chaque module garde sa propre base.
- Validation et assainissement des champs texte comme dans les contrôleurs existants (`@RawText`, sanitizer).

## 1. user-service (BE-COMP-01..03, BE-COMP-08, BE-COMP-11..16, BE-CV-02, BE-USER-05, BE-USER-09..15)

`CompanyPublic` = `{id, name, sector, description, logoUrl|null, bannerUrl|null, benefits:[string], tagline|null, brandColor|null, size|null, foundedYear|null, website|null, socialLinks:{réseau: url}, sites:[{id,name,address,city}], photos:[{id,url}], videoUrl|null, values:[string], testimonials:[{name,jobTitle,text}], technologies:[string]}` (listes et `socialLinks` jamais null).
`Company` = `CompanyPublic` + `members:[accountId]` (réservé aux membres). Champs de la page entreprise : §7.8.
`benefits` (`BE-COMP-14`) : 20 au plus, 1..60 caractères chacun, espaces retirés, doublons ignorés sans tenir compte de la casse, jamais null ; erreurs d'élément sous `benefits[i]`. `bannerUrl` : mêmes règles que `logoUrl`. Une offre sans avantage propre hérite de ceux de l'entreprise, une offre sans couverture montre la bannière (§7.1 bis).

| Méthode et chemin | Rôle | Corps / réponse |
|---|---|---|
| `POST /api/v1/users/companies` | RECRUITER | `{name(req ≤150), sector(req ≤100), description(≤5000), logoUrl?(http/https ≤500), bannerUrl?(http/https ≤500), benefits?, champs de §7.8?}` → 201 `Company`, créateur = premier membre ; **409** s'il a déjà une entreprise |
| `GET /api/v1/users/companies/me` | RECRUITER | `Company` ou 404 |
| `GET /api/v1/users/companies/{id}` | **public** (`BE-JOB-08`) | `CompanyPublic` ou 404 |
| `PATCH /api/v1/users/companies/{id}` | RECRUITER membre | JSON merge patch (name, sector, description, logoUrl, bannerUrl, benefits, champs de §7.8 — liste remplacée en entier, `null` = vidée) → `Company` ; 403 non-membre, 404 inconnue |
| `POST /api/v1/users/companies/{id}/invitations` | RECRUITER membre | `{email}` → 201 `{id,email,status:"PENDING",expiresAt,createdAt}` ; jeton aléatoire stocké **haché**, expire à 7 jours, non renvoyé dans l'API (notifié via un notifier journalisé, comme `PasswordResetNotifier`) ; doublon `PENDING` → 409 |
| `GET /api/v1/users/companies/{id}/invitations` | RECRUITER membre | `Invitation[]` (id,email,status `PENDING|ACCEPTED|EXPIRED`,expiresAt) |
| `POST /api/v1/users/companies/invitations/accept` | RECRUITER | `{token}` → `Company` ; rattache l'appelant ; 409 s'il a déjà une entreprise ; 400/410 jeton invalide ou expiré |
| `PUT /api/v1/users/candidates/me/preferences` | CANDIDATE | « Ce que je recherche » (BE-USER-13) : `CandidatePreferences` = `{targetTitles[], contractTypes[ContractType], expectedSalary|null, remote[WorkMode], locations[], willingToRelocate, availability:"ACTIVE"|"OPEN"|"NOT_AVAILABLE"|null, availableFrom:"YYYY-MM-DD"|null, noticePeriodWeeks|null}` → 200 profil complet ; remplace tout (absent = vidé), listes dédoublonnées ; 400 champs invalides, 404 sans profil. `PUT/PATCH /candidates/me` n'y touchent pas. Le profil (`GET /candidates/me`, vue recruteur `GET /candidates/{id}`) expose `preferences` |
| `PUT /api/v1/users/candidates/me/photo` | CANDIDATE | multipart `file` (BE-USER-09) : JPG ou PNG reconnu à son contenu, 2 Mo au plus → 200 profil complet avec le nouveau `photoUrl` ; redimensionnée (512 px), réencodée en JPEG sans métadonnées ; 400 autre format ou image illisible, 413 au-delà de 2 Mo, 404 sans profil |
| `DELETE /api/v1/users/candidates/me/photo` | CANDIDATE | 204, idempotent |
| `GET /api/v1/users/candidates/{id}/photo` | le candidat, RECRUITER, ADMIN | `image/jpeg` ; 403 pour un autre candidat, 404 sans photo |
| `PUT /api/v1/users/candidates/me/visibility` | CANDIDATE | `{phone, location, expectedSalary, searchable}` (BE-USER-15, BE-USER-06), quatre booléens obligatoires, `true` = visible ; `searchable` = présent dans la CVthèque, `false` par défaut → 200 profil complet ; 400 si un réglage manque, 404 sans profil |
| `GET /api/v1/users/candidates/search` | RECRUITER, ADMIN | CVthèque (BE-USER-06) : `?skills=Java,Docker&minLevel=ADVANCED&location=Tunis&page=0&size=20` → page de `CandidateSearchResult` (voir ci-dessous), derniers profils mis à jour d'abord ; `size` ramené à 50 au plus ; `q` (2..300 caractères) : description libre, §7.19 ; 400 si plus de 10 compétences ou niveau inconnu ; les candidats encore anonymes pour l'entreprise (BE-APP-09) n'y figurent pas, 503 si application-service ne répond pas |
| `GET, POST /api/v1/users/talent-lists` | RECRUITER | Vivier (BE-COMP-07) : listes de l'entreprise, communes à ses membres. GET → `[{id, name, candidates, tags[]}]` ; POST `{name}` (80 caractères) → 201 ; 409 au-delà de 50 listes, 403 sans entreprise |
| `PATCH, DELETE /api/v1/users/talent-lists/{id}` | RECRUITER | renomme `{name}` / supprime la liste et son contenu → 204 ; 404 pour la liste d'une autre entreprise |
| `GET /api/v1/users/talent-lists/{id}/candidates` | RECRUITER | `[{candidate: CandidateSearchResult, tags[], addedAt}]`, derniers ajouts d'abord |
| `PUT, DELETE /api/v1/users/talent-lists/{id}/candidates/{candidateId}` | RECRUITER | `{tags}` (10 au plus, 40 caractères) ajoute le candidat ou remplace ses tags / le retire → 204 ; 404 s'il n'est pas dans la CVthèque ou encore anonyme pour l'entreprise, 409 au-delà de 500 candidats, 503 si application-service ne répond pas. Un candidat qui quitte la CVthèque ou supprime son compte sort de toutes les listes |
| `PUT /api/v1/users/recruiters/me` | RECRUITER | profil recruteur (BE-COMP-08) `{firstName(req ≤100), lastName(req ≤100), photoUrl?(http/https ≤500), jobTitle?(≤100), phone?, linkedinUrl?(linkedin.com ≤300), bio?(≤2000)}` → 201 création / 200 remplacement : `RecruiterProfile` `{id, firstName, lastName, photoUrl, jobTitle, phone, linkedinUrl, bio, createdAt, updatedAt}` ; champ facultatif vide = effacé ; 410 si le compte a été supprimé |
| `GET /api/v1/users/recruiters/me` | RECRUITER | `RecruiterProfile` ou 404 |
| `GET /api/v1/users/recruiters/{id}` | tout connecté | `RecruiterProfile` public ; **`phone` = null pour un CANDIDATE** ; 404 sans profil |
| `DELETE /api/v1/users/recruiters/me?confirm=true` | RECRUITER | droit à l'oubli du recruteur : profil supprimé, retrait de l'entreprise, tombstone puis propagation (anonymisation auth-service) comme pour un candidat → 204 ; sans `confirm=true` → 400 |
| `GET /api/v1/users/candidates/me/export` | CANDIDATE | droit d'accès et de portabilité (BE-USER-05) : archive JSON `PersonalDataExport` (voir ci-dessous) avec `Content-Disposition: attachment; filename="smartrecruit-export-AAAA-MM-JJ.json"` (date UTC) et `Cache-Control: no-store` ; **403** pour les autres rôles ; chaque export émet l'audit `PERSONAL_DATA_EXPORTED` (acteur = ressource = le candidat). Fonctionne aussi sans profil (`profile: null`) |
| `GET /api/v1/users/candidates/me/cv-suggestions` | CANDIDATE | données extraites du dernier CV analysé, récupérées chez l'IA (`GET /api/v1/ai/cv-parsing/candidates/{id}`), dates converties `YYYY-MM-DD`→`YYYY-MM` : `{skills[],experiences[{title,company,startDate,endDate|null,description}],education[{degree,institution,year}],languages[]}` ; 404 si aucun CV analysé, 503 si l'IA est indisponible. Le candidat valide puis enregistre via `PUT/PATCH /candidates/me` (BE-CV-02) |

`CandidateProfileResponse` gagne **`cvAnalysisStatus`** : `NONE` (pas de CV) | `PENDING` (upload fait, analyse en cours) |
`DONE` (`cvParsedAt` renseigné) | `FAILED` (l'IA a échoué : upload valide, mode dégradé). L'upload remet `PENDING`.

**Profil enrichi (BE-USER-09, BE-USER-12, BE-USER-14).** `PUT/PATCH /candidates/me` acceptent aussi `headline` (≤ 120), `about` (≤ 2000),
`certifications: [{name, issuer, issuedAt, expiresAt?, credentialUrl?}]` (≤ 30, lien https, expiration après l'obtention) et `softSkills` /
`interests` (10 au plus). Avec `PUT`, un champ absent est vidé ; ni l'un ni l'autre ne touchent à la photo et à la visibilité. Les
certifications sont renvoyées avec `expired`.

**Visibilité (BE-USER-15).** Dans `GET /candidates/{id}` (RECRUITER, ADMIN), un champ masqué vaut `null` comme s'il n'était pas renseigné :
`phone`, `location`, `preferences.expectedSalary` ; `visibility` vaut `null`. L'email reste toujours visible. Le CV est servi en entier.
Les recommandations continuent d'utiliser le vrai salaire attendu.

**CVthèque (BE-USER-06).** Seuls les candidats ayant enregistré `visibility.searchable = true` sont renvoyés ; un profil qui n'a jamais répondu
n'y figure pas, un retrait ou une suppression de compte prend effet aussitôt. Filtres facultatifs et cumulés : `skills` (le candidat les a **toutes**,
casse ignorée), `minLevel` (`BEGINNER|INTERMEDIATE|ADVANCED|EXPERT`, appliqué à chaque compétence demandée, sinon à l'une de ses compétences ; un niveau
« à confirmer » ne passe pas), `location` (contient, casse ignorée ; une ville masquée ne correspond jamais). `CandidateSearchResult` =
`{id, firstName, lastName, headline, location|null, photoUrl, skills[], targetTitles[], availability}`, sans email ni téléphone : ils se lisent sur
`GET /candidates/{id}`, qui émet l'audit `PROFILE_VIEWED`. La recherche elle-même n'est pas auditée.

**Recrutement anonyme.** La photo devra être retirée des candidatures d'une offre anonyme avec BE-APP-09, qui crée ce mode.

**Compétences et langues avec niveau (BE-USER-10, BE-USER-11).** Dans `PUT/PATCH /candidates/me` et dans toutes les réponses profil :
- `skills: [{name(req ≤100), level: "BEGINNER"|"INTERMEDIATE"|"ADVANCED"|"EXPERT"|null, years: 0..50|null}]` ;
- `languages: [{language(req ≤100), level: "A1"|"A2"|"B1"|"B2"|"C1"|"C2"|"NATIVE"|null}]`.

Une chaîne simple (`"Java"`, `"Anglais"`) reste acceptée et vaut un niveau `null` (« à confirmer ») : anciens clients et suggestions du CV.
Doublons (casse ignorée) : la première entrée gagne. Niveau inconnu → **400** avec `fieldErrors["skills[i].level"]` ou
`fieldErrors["languages[i].level"]` ; nom vide → `fieldErrors["skills[i].name"]`. Les données existantes sont relues avec un niveau `null`
(mêmes colonnes, pas de migration). `cv-suggestions` reste en chaînes simples.

```json
{"skills": [{"name": "Java", "level": "EXPERT", "years": 6}, "Docker"], "languages": [{"language": "Anglais", "level": "B2"}, "Arabe"]}
```

**Export des données personnelles (BE-USER-05).** user-service lit en parallèle (identité `SERVICE`, timeouts 3 s / 5 s)
auth-service `GET /internal/v1/accounts/{id}`, ai-service `GET /api/v1/ai/candidates/{id}/data`, job-service et
application-service `GET /internal/v1/candidates/{id}/export`. **Une section dont le service ne répond pas (erreur, non-2xx,
délai dépassé) vaut `{"unavailable": true}`** ; l'export reste 200 et le candidat peut réessayer plus tard. Seules les données
que le candidat voit déjà sont exportées : ni notes ni évaluations d'équipe (EXT-APP-03), ni identifiants des recruteurs
(`changedBy`, `proposedBy`), ni empreinte ou octets du CV. La plateforme n'a pas d'alertes d'offres : pas de section dédiée.

```json
{
  "exportedAt": "2026-12-19T10:00:00Z", "candidateId": "…",
  "account": {"email": "amira@example.com", "role": "CANDIDATE", "emailVerified": true, "createdAt": "2026-09-01T08:00:00Z"},
  "profile": {"…": "CandidateProfileResponse complet : skills et languages avec niveaux, experiences, education, preferences"},
  "cv": {"uploaded": true, "analysisStatus": "DONE", "analysedAt": "2026-09-03T08:00:00Z",
         "extractedData": {"skills": ["Java"], "experiences": [], "education": [], "languages": ["Anglais"]}},
  "practiceReports": [{"id": "…", "jobTitle": "Développeur Java", "score": 74, "exchanges": ["…"]}],
  "applications": [{"id": "…", "jobId": "…", "status": "INTERVIEW", "appliedAt": "…", "coverLetter": "…|null",
                    "matchScore": {"score": 72.5, "criteria": []}, "statusHistory": [{"status": "RECEIVED", "changedAt": "…", "message": null}]}],
  "messages": [{"applicationId": "…", "status": "INTERVIEW", "sentAt": "…", "message": "Votre profil nous intéresse"}],
  "interviews": [{"applicationId": "…", "status": "PROPOSED|CONFIRMED|CANCELLED|null", "scheduledAt": "…|null", "durationMinutes": 60,
                  "mode": "VIDEO", "location": "…|null", "proposedSlots": ["…"]}],
  "notifications": [{"id": "…", "type": "STATUS_CHANGED", "message": "…", "link": "/candidate/applications?id=…", "read": false, "createdAt": "…"}],
  "trackedApplications": [{"id": "…", "title": "…", "status": "APPLIED", "notes": [], "events": []}],
  "savedJobs": [{"jobId": "…", "title": "Développeur Java|null si l'offre n'existe plus", "savedAt": "…"}],
  "skillBadges": [{"id": "…", "skill": "Java", "level": "EXPERT", "score": 95, "awardedAt": "…", "expired": false}]
}
```

`cv.extractedData` vaut `null` sans CV analysé, `{"unavailable": true}` si ai-service ne répond pas. Un service indisponible
marque toutes ses sections (`practiceReports` et `careerPath` pour ai-service ; `applications`, `messages`, `interviews`, `notifications`, `trackedApplications` pour application-service ; `savedJobs`,
`skillBadges` pour job-service ; `account` pour auth-service).

Internes :
- `GET /internal/v1/companies/by-member/{accountId}` → `{id,name,logoUrl}` (existant `CompanySummaryResponse`) ou 404.
- `GET /internal/v1/companies/by-benefit?benefit=` → `UUID[]` des entreprises qui offrent l'avantage (égalité sans tenir compte de la casse) ; lu par job-service pour le filtre `benefit` (`BE-JOB-23`).
- `GET /internal/v1/companies/{id}/sites/{siteId}` → `{id,name,address,city}` ou 404 si le site n'est pas à l'entreprise ; lu par job-service (`BE-COMP-13`).
- `GET /internal/v1/companies/{id}/members` → `UUID[]` (comptes recruteurs membres) ou 404 ; utilisé par application-service pour notifier l'équipe d'une confirmation d'entretien (`BE-INT-02`).
- `GET /internal/v1/candidates/{id}/readiness` → `{profileComplete, hasCv, cvAnalysisStatus, cvParsedAt|null, skills[CandidateSkill], languages[{language, level|null}]}` ;
  `profileComplete` = prénom, nom, email renseignés ; `skills` = compétences du profil avec niveau (AI-MATCH-05) et `languages` = langues
  avec niveau CECRL (AI-MATCH-06), lues par application-service pour le score ; 404 si pas de profil.
- `POST /internal/v1/candidates/groups` `[candidateId]` (1000 au plus, 400 au-delà) → `{"<id>": {education|null, location|null, experience|null}}`
  (BE-FAIR-02) : tranches seulement (`BAC`…`BAC_8`, ville, `UNDER_2|FROM_2_TO_5|FROM_5_TO_8|OVER_8`) ; un compte supprimé est absent.
- `GET /internal/v1/candidates/{id}/preferences` → `CandidatePreferences` (BE-USER-13), lu par job-service pour les recommandations
  (AI-REC-05) ; 404 si pas de profil.
- `POST /internal/v1/candidates/{id}/inactivity-purge` → 204 (BE-SEC-06) : appelé par le job de purge RGPD d'auth-service pour
  un candidat inactif depuis la durée de conservation ; même effacement que le droit à l'oubli (BE-USER-04, propagé par
  BE-SEC-02) ; audit `ACCOUNT_PURGED_INACTIVE` (acteur SYSTEM = UUID nul `00000000-0000-0000-0000-000000000000`,
  `resourceType` `CANDIDATE`), émis une seule fois ; idempotent ; **409** si l'id est celui d'un recruteur.
- `GET /internal/v1/stats` → `{candidateProfiles, companies}`.
- Audit (best effort, asynchrone) : un RECRUITER/ADMIN qui consulte `GET /candidates/{id}` ou télécharge `GET /candidates/{id}/cv`
  déclenche `POST {dashboard}/internal/v1/audit-events` avec `action` `PROFILE_VIEWED` / `CV_VIEWED`.

## 2. job-service (BE-JOB-01..05, BE-ADMIN-02 côté offre)

`JobResponse` = `Job` de DATA_MODEL §3.3 (champs ajoutés par `EXT-JOB-01` : §7.1, par `BE-JOB-19` à `BE-JOB-23` : §7.1 bis) + `updatedAt` + `moderationReason|null` (visible du propriétaire et de l'admin seulement).
`JobSummary` = `JobResponse` + `companyName|null` + `applicationsCount|null` (renseigné seulement avec `companyId=me`).

**Sections et compétences (BE-JOB-17, BE-JOB-18).** `JobResponse` porte `missions` (jamais null : une offre antérieure y expose sa description), `profile|null`, `offer|null`, `description` (concaténation, voir DATA_MODEL §3.3) et `requiredSkills: [{name, mandatory, weight, minLevel|null}]`. En écriture :
- texte : `missions` (req 20..20000), `profile` et `offer` (facultatifs, ≤20000, `null` en patch pour les retirer) ; la concaténation ne doit pas dépasser 20000 caractères (400 sur `missions`). Un ancien client qui n'envoie que `description` (20..20000) voit ce texte pris comme `missions`.
- compétences : objets `{name(req ≤100), mandatory?(défaut true), weight?(1..5, défaut 3), minLevel?(1..5)}` ou, pour les anciens clients, chaînes simples (= obligatoire, poids 3) ; **au moins une obligatoire** sinon 400 `fieldErrors.requiredSkills` ; erreurs d'élément sous `requiredSkills[i].name|weight|minLevel`.
- un changement de section, de poids ou de caractère obligatoire met à jour `updatedAt` (ce qui invalide le cache des scores d'application-service) et relance l'analyse IA.

```json
{"title": "Développeur Java", "missions": "Concevoir nos microservices Spring Boot.", "profile": "Trois ans de Java.",
 "offer": "Télétravail partiel.", "requiredSkills": [{"name": "Java", "mandatory": true, "weight": 5, "minLevel": 4},
 {"name": "Kafka", "mandatory": false, "weight": 2}, "Docker"], "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis"}
```

| Méthode et chemin | Rôle | Corps / réponse |
|---|---|---|
| `POST /api/v1/jobs` | RECRUITER | `{title(req ≤255), missions(req 20..20000), profile?, offer?, requiredSkills(req, 1..50, au moins une obligatoire), experienceLevel, contractType, location(req ≤255)}` — pas de `companyId` (déduit de l'entreprise du recruteur via user-service ; **403** s'il n'en a pas) → 201 `JobResponse` `PUBLISHED`, `publishedAt` = maintenant ; 400 + `fieldErrors` ; après commit, analyse IA asynchrone best effort (`POST /api/v1/ai/job-analysis/analyze`, voir « Analyse et recommandations » ci-dessous) |
| `GET /api/v1/jobs` | **public** (`BE-JOB-25`) | paramètres `keyword` (titre/description), `location`, `skills` (liste séparée par virgules, au moins une), `contractType`, `experienceLevel`, `companyId` (UUID ou `me`), `status` (admin / `me`), `page=0`, `size=20` (≤50). Candidats et défaut : **seulement `PUBLISHED`** ; `companyId=me` (RECRUITER) : toutes les offres de son entreprise + `applicationsCount` (appel interne, 0 si indisponible) ; ADMIN : tous statuts. Tri `publishedAt` décroissant → `Page<JobSummary>` |
| `GET /api/v1/jobs/facets` | **public** (`BE-JOB-25`) | Mêmes filtres que la recherche → `{locations, contractTypes, experienceLevels}`, listes de `{value, count}` ; le filtre sur un champ est ignoré pour ses propres nombres ; 10 villes au plus (BE-OPS-15) |
| `GET /api/v1/jobs/{id}` | **public** (`BE-JOB-08`) | `JobSummary` ; un visiteur ou un candidat ne voit que `PUBLISHED` (sinon 404), sans `applicationsCount` ni `moderationReason` ; propriétaire/admin tout |
| `PATCH /api/v1/jobs/{id}` | RECRUITER propriétaire | merge patch (title, missions, profile, offer, requiredSkills, experienceLevel, contractType, location ; `description` seule = nouvelles missions) → `JobResponse`, `updatedAt` mis à jour, nouvelle analyse IA si titre/sections/compétences (poids compris) ou faits comparés aux préférences (contrat, mode de travail, ville, salaire) changent ; **403** autre entreprise ; **409** si `CLOSED`/`MODERATED` |
| `PATCH /api/v1/jobs/{id}/status` | RECRUITER propriétaire | `{status}` transitions `DRAFT→PUBLISHED`, `PUBLISHED→CLOSED`, `CLOSED→PUBLISHED` ; autre transition → 400 ; offre `MODERATED` → 403 ; une offre clôturée disparaît de la recherche candidat |
| `DELETE /api/v1/jobs/{id}` | RECRUITER propriétaire | 204 ; seulement une offre `DRAFT` (jamais publiée, donc sans candidature ni favori) ; autre statut → **409** (clôturer l'offre) ; **403** autre entreprise, 404 inconnue |
| `GET /api/v1/jobs/recommendations?limit=10` | CANDIDATE | (BE-REC-01, AI-REC-05) `RecommendedJob[]` = `{jobId, title, companyId, companyName, location, contractType, experienceLevel, publishedAt, score, preferenceNotes?}`, meilleur score d'abord ; `limit` 1..50 ; le mapping reste prioritaire sur `/{id}`. Les préférences du candidat filtrent et pénalisent (voir ci-dessous) ; `preferenceNotes` est absent quand aucune préférence ne s'applique |
| `GET /api/v1/jobs/{id}/recommended-candidates` | RECRUITER de l'entreprise | (BE-REC-02, AI-REC-04) 20 candidats de la CVthèque au plus, meilleur score d'abord : `[{candidate: CandidateSearchResult, score, matchedSkills[], explanation, invited}]` ; 403 autre entreprise, 404 offre inconnue, 503 si ai-service ou user-service ne répond pas, ou si l'offre n'est pas encore analysée |
| `PUT /api/v1/jobs/{id}/invitations/{candidateId}` | RECRUITER de l'entreprise | invite un candidat de la CVthèque à postuler : notification `JOB_INVITATION` vers l'offre → 204 ; 409 si l'offre n'est pas publiée ou si le candidat est déjà invité, 404 s'il n'est pas dans la CVthèque |

**Analyse et recommandations (AI-MATCH-05, AI-REC-05).**
- Analyse : `POST /api/v1/ai/job-analysis/analyze` `{jobId, title, description, missions, profile, offer, requiredSkills:[{name, mandatory, weight, minLevel|null}], contractType, workMode, location, salaryMin|null, salaryMax|null, requiredLanguages?:[{language, minLevel}], minEducation?}` (`workMode` null envoyé `ON_SITE` ; les deux derniers, AI-MATCH-06, sont omis quand ils sont vides). L'IA garde les compétences déclarées et ces faits avec l'analyse ; ils remplacent les compétences extraites du texte pour le score. Une offre analysée avant AI-MATCH-05 n'a ni l'un ni l'autre : score et recommandations inchangés jusqu'à sa prochaine modification.
- Recommandations : job-service lit `GET {user}/internal/v1/candidates/{id}/preferences` (best effort : en cas d'échec ou de 404, sans préférence) puis appelle `POST /api/v1/ai/recommendation/candidates/{id}/jobs` `{preferences: CandidatePreferences|null}` (identité SERVICE). L'IA renvoie `{recommendations: Recommendation[]}` (10 au plus), chaque élément avec `preferenceNotes?`. Le `GET` du même chemin reste disponible, sans préférence.
- Règles (une offre sans faits n'est jamais filtrée) : contrat hors `contractTypes` → exclue ; mode de travail hors `remote` → exclue ; ville hors `locations` (offre non `REMOTE`) → exclue, ou score ×0,85 si `willingToRelocate` ; salaire proposé (`salaryMax`, sinon `salaryMin`) < 80 % de `expectedSalary` → score ×0,6, avec la note « Salaire proposé (jusqu'à 3 000 TND) inférieur de plus de 20 % à vos attentes (4 000 TND) » ; sans pénalité, une note positive « Correspond à vos critères : CDI, hybride, Tunis, salaire attendu » (critères effectivement vérifiés). Liste vide ou `null` = critère ignoré ; préférences vides = comportement d'avant.

Internes :
- `GET /internal/v1/jobs/{id}` → `{id, companyId, title, status, updatedAt}` ou 404.
- `GET /internal/v1/jobs/site-usage?siteId=` → nombre d'offres `PUBLISHED` liées au site ; lu par user-service avant de supprimer un site (`BE-COMP-13`).
- `PATCH /internal/v1/jobs/{id}/moderation` `{reason}` → passe l'offre en `MODERATED`, enregistre `moderationReason` et `moderatedAt` → `JobResponse`.
- `GET /internal/v1/jobs/stats?companyId=` (optionnel) → `{total, draft, published, closed, moderated}`.

## 3. application-service (BE-APP-01..05, BE-MATCH-01..02, AI-MATCH-05/06)

`Application` = DATA_MODEL §3.4 (`id, jobId, candidateId, status, matchScore|null, appliedAt, statusHistory[{status,changedAt,changedBy}]`).
Stocker en plus `companyId` (copié de l'offre à la candidature). `matchScore` = JSON `MatchScore` (colonne JSON).

| Méthode et chemin | Rôle | Comportement |
|---|---|---|
| `POST /api/v1/applications` | CANDIDATE | `{jobId}` → 201 `Application` `RECEIVED` (historique initial) ; offre inconnue 404 ; offre non `PUBLISHED` 409 ; `readiness` `profileComplete && hasCv` sinon 422 ; doublon (même offre, candidature non `WITHDRAWN`) 409. Ensuite, **en arrière-plan**, score IA : `POST /api/v1/ai/matching/score` `{cvId: candidateId, jobId, candidateSkills?, candidateLanguages?}` (timeout 15 s ; `candidateSkills` = compétences du profil **avec niveau** lues dans `readiness`, omis s'il n'y en a pas ; `candidateLanguages` = `[{language, level|null}]`, langues du profil avec ou sans niveau, omis s'il n'y en a pas) puis enregistrement ; échec → `matchScore` reste null (la candidature reste valide) |
| `GET /api/v1/applications/me` | CANDIDATE | `Application[]`, plus récentes d'abord, y compris retirées |
| `GET /api/v1/applications?jobId=` | RECRUITER (entreprise propriétaire de l'offre) / ADMIN | `Application[]` triées par `matchScore.score` décroissant (null en dernier), sans les `WITHDRAWN` ; 403 autre entreprise |
| `PATCH /api/v1/applications/{id}/status` | RECRUITER propriétaire | `{status}` selon `ApplicationStatus.ALLOWED_TRANSITIONS` (jamais `WITHDRAWN`, réservé au candidat) → `Application` + ajout `statusHistory` ; transition interdite 400 ; événement d'audit `APPLICATION_STATUS_CHANGED` |
| `DELETE /api/v1/applications/{id}` | CANDIDATE propriétaire | 204, passe en `WITHDRAWN` (seulement depuis `RECEIVED`/`IN_REVIEW`, sinon 409) |
| `GET /api/v1/applications/match-preview?jobId=` | CANDIDATE | `MatchScore` du candidat connecté pour l'offre, avec **cache** (BE-MATCH-02) : clé `(candidateId, jobId)` valide tant que `cvParsedAt` du candidat, `updatedAt` de l'offre, l'empreinte des niveaux du profil (`skillsFingerprint`, SHA-256 des `nom:niveau` triés, null sans niveau) et celle de ses langues (`languagesFingerprint`, même forme ; null seulement sur une entrée antérieure à AI-MATCH-06, qui reste valide jusqu'à la modification de l'offre) n'ont pas changé ; sinon appel IA (timeout 15 s) ; 404 offre inconnue ; 422 sans CV analysé ; 502/503 si l'IA échoue. La candidature réutilise ce cache |

**Score pondéré (AI-MATCH-05).** `MatchScore` gagne trois champs, **absents** quand le score n'est pas plafonné (forme inchangée sinon) :
`uncappedScore` (score avant plafond), `cappedAt` (49) et `missingMandatorySkills[]` (compétences obligatoires de l'offre absentes du profil).
Règles : DATA_MODEL §4.1.

**Langues et diplôme minimum (AI-MATCH-06).** `criteria` a 4 entrées (« Langues » en dernier, poids 45/25/15/15) quand l'offre a des langues
requises, sinon 3 (50/30/20, résultat inchangé). `minEducation` fixe le diplôme attendu du critère « Formation ». Règles : DATA_MODEL §4.1.

Internes :
- `GET /internal/v1/applications/counts?jobIds=a,b` → `{ "<jobId>": n }` (hors `WITHDRAWN`).
- `GET /internal/v1/applications/stats?companyId=` (optionnel) → `{total, byStatus{...}, averageMatchScore|null, accepted, decided, acceptanceRate|null}` (`decided` = `ACCEPTED`+`REJECTED`).
- `GET /internal/v1/candidates/{candidateId}/export` (BE-USER-05) → `{applications, messages, interviews, notifications, …, humanReviews}` du candidat
  (forme ci-dessus, §1 ; listes vides sans donnée), candidatures et notifications les plus récentes d'abord.
- Audit : changement de statut → événement `audit.recorded` sur RabbitMQ, ou `POST {dashboard}/internal/v1/audit-events` sans RabbitMQ
  (BE-OPS-13, voir `docs/DEVOPS.md`) ; analyse d'offre et score de candidature passent de même par la file `ai-service.jobs`.
Appels sortants : job-service (`/internal/v1/jobs/{id}`), user-service (`/internal/v1/candidates/{id}/readiness`), ai-service.

## 4. auth-service (internes pour BE-ADMIN-01)

- `GET /internal/v1/accounts?role=&status=&page=0&size=20` → `Page<AccountResponse>`.
- `PATCH /internal/v1/accounts/{id}/status` `{status: ACTIVE|DISABLED}` → `AccountResponse` ; `DISABLED` révoque les refresh tokens ; **le login et le refresh refusent un compte non `ACTIVE`** (401/403 avec message clair) ; 404 inconnu.
- `GET /internal/v1/accounts/stats` → `{total, byRole{CANDIDATE,RECRUITER,ADMIN}, byStatus{ACTIVE,DISABLED,DELETED}}`.
- `GET /internal/v1/accounts/{id}` → `AccountResponse` (404 inconnu) : e-mail du candidat à prévenir d'un changement de statut (BE-NOTIF-02).
- Création d'un administrateur de démarrage : si `ADMIN_EMAIL` et `ADMIN_PASSWORD` sont définis et qu'aucun compte n'a cet email,
  il est créé avec le rôle `ADMIN` au démarrage (propriété `auth.bootstrap-admin.*`). `/register` continue de refuser `ADMIN`.

**Purge RGPD des comptes inactifs (BE-SEC-06)**

| Méthode et chemin | Rôle | Réponse |
|---|---|---|
| `GET /api/v1/auth/admin/gdpr/retention` | ADMIN | `{retentionMonths, warningMonths, noticeDays, purgeEnabled, purgeCron}` : configuration en lecture seule (variables d'environnement) ; **403** pour les autres rôles |

Job quotidien d'auth-service (`GDPR_PURGE_CRON`, 03:30 par défaut ; `GDPR_PURGE_ENABLED`), comptes `CANDIDATE` au statut
`ACTIVE` uniquement (jamais recruteurs ni administrateurs ; un compte suspendu par un admin garde ses données) :
1. comptes sans `lastActivityAt` (antérieurs à la fonctionnalité) : initialisé à l'heure du passage ;
2. inactif depuis `GDPR_RETENTION_MONTHS - 1` mois (23) et pas encore averti : e-mail « Vos données SmartRecruit seront
   supprimées dans 30 jours » (best effort), `inactivityWarnedAt` enregistré par une mise à jour conditionnelle (un seul
   e-mail, même avec plusieurs réplicas) ;
3. inactif depuis `GDPR_RETENTION_MONTHS` mois (24) **et** averti depuis au moins 30 jours : user-service
   `POST /internal/v1/candidates/{id}/inactivity-purge` (effacement du droit à l'oubli, audité), puis anonymisation du compte
   (`DELETED`). Un échec est journalisé et retenté au passage suivant (le compte reste éligible).

La connexion (`/login`) et le refresh (`/refresh`) mettent à jour `lastActivityAt` et effacent `inactivityWarnedAt` : le cycle
repart de zéro.

## 5. dashboard-service (BE-DASH-01..02, BE-ADMIN-01..03)

| Méthode et chemin | Rôle | Réponse |
|---|---|---|
| `GET /api/v1/dashboard/stats/global?from=&to=` | ADMIN | `{activeJobs, totalApplications, totalUsers, usersByRole{CANDIDATE,RECRUITER,ADMIN}, averageMatchScore|null}` (agrège auth/job/application) |
| `GET /api/v1/dashboard/stats/company/{id}?from=&to=` | RECRUITER membre de `{id}` (vérifié via user-service `by-member`) / ADMIN | `{publishedJobs, applicationsReceived, acceptedApplications, acceptanceRate|null}` ; 403 sinon |
| `GET /api/v1/dashboard/admin/users?role=&status=&page=&size=` | ADMIN | `Page<AccountResponse>` (via auth-service) |
| `PATCH /api/v1/dashboard/admin/users/{id}/status` | ADMIN | `{status}` → `AccountResponse` ; audit `USER_STATUS_CHANGED` ; un admin ne peut pas se désactiver lui-même (400) |
| `PATCH /api/v1/dashboard/admin/jobs/{id}/moderation` | ADMIN | `{reason(req ≤500)}` → `JobResponse` (via job-service) ; audit `JOB_MODERATED` |
| `GET /api/v1/dashboard/admin/audit-log?from=&to=&actorId=&action=&page=&size=` | ADMIN | `Page<AuditLogEntryResponse>` (`id,actorId,action,resourceType,resourceId,timestamp`), plus récents d'abord ; `from`/`to` ISO 8601 |

Filtre de période des deux statistiques : `from` / `to` facultatifs (dates ISO `AAAA-MM-JJ`, incluses, UTC) ; seuls les chiffres des candidatures (total, acceptées, taux, entonnoir, délai de décision, score moyen) sont limités aux candidatures déposées dans la période ; offres, utilisateurs et entretiens à venir restent des valeurs instantanées. `from` > `to` ou date invalide → 400. Transmis à `GET /internal/v1/applications/stats?companyId=&from=&to=`.

Interne : `POST /internal/v1/audit-events` `{actorId, action, resourceType, resourceId}` → 201 (horodatage côté serveur).
Actions : `CV_VIEWED`, `PROFILE_VIEWED`, `APPLICATION_STATUS_CHANGED`, `USER_STATUS_CHANGED`, `JOB_MODERATED`,
`PERSONAL_DATA_EXPORTED` (BE-USER-05, `resourceType` `CANDIDATE`), `ACCOUNT_PURGED_INACTIVE` (BE-SEC-06, acteur SYSTEM =
UUID nul, `resourceType` `CANDIDATE`), `COMPANY_REVIEW_PUBLISHED` et `COMPANY_REVIEW_HIDDEN` (`BE-COMP-06`, `resourceType`
`COMPANY_REVIEW`), `HUMAN_REVIEW_REQUESTED` et `HUMAN_REVIEW_ANSWERED` (`BE-FAIR-03`, `resourceType` `APPLICATION`),
`OFFER_LETTER_SENT`, `_NEGOTIATED`, `_ACCEPTED`, `_DECLINED`, `_WITHDRAWN`, `_SIGNED` et `HIRING_DOCUMENT_VIEWED` (`BE-OFFER-01` à `04`, `resourceType` `APPLICATION`),
`AI_INTERVIEW_CONFIGURED` (`JOB`), `_INVITED`, `_CONSENT_GIVEN`, `_REFUSED`, `_CONSENT_WITHDRAWN`, `_VIEWED`, `_RECORDING_PLAYED` et `_REVIEWED` (`BE-AIINT-01` à `05`, `APPLICATION`).
Un module source d'une statistique indisponible ne casse pas la réponse : la valeur concernée est `null` (compteurs : 0 documenté).

## 6. Frontend

Chemins publics ci-dessus uniquement. Profil candidat : bouton « Télécharger mes données » (FE-USER-04) qui enregistre l'archive
`GET /users/candidates/me/export` sous le nom donné par `Content-Disposition` ; en mode démo l'archive est construite depuis la base simulée
(sans notifications ni badges). `cvAnalysisStatus` remplace l'heuristique « cvUrl sans cvParsedAt ».
`matchPreview` appelle `GET /applications/match-preview?jobId=` (et non plus l'IA directement). La forme de `DashboardStats`
suit §5. Mode démo : un réglage par module (`VITE_MOCK_MODULES=jobs,applications,...`, `VITE_USE_MOCKS=true` = tous).

## 7. Enrichissements métier (hors Product Backlog)

Ajouts transverses qui ne correspondent à aucun ticket du backlog : ils sont référencés `EXT-*` dans le code,
les tests et les commits. Mêmes règles qu'au §0 (validation, assainissement, best effort).
Les champs ajoutés aux entités existantes sont **nullables en base** : les lignes déjà présentes restent lisibles
et prennent la valeur par défaut indiquée à la lecture.

### 7.1 Offres enrichies — job-service (`EXT-JOB-01`)

Nouveaux champs de `Job` / `JobResponse` / `JobSummary` :

| Champ | Type | Règles |
|---|---|---|
| `workMode` | `WorkMode` (`ON_SITE` \| `HYBRID` \| `REMOTE`) | optionnel à la création (défaut `ON_SITE`), jamais `null` dans les réponses (une ligne ancienne vaut `ON_SITE`) ; ne peut pas être supprimé en PATCH |
| `salaryMin`, `salaryMax` | integer \| null | salaire brut **mensuel** en TND, `0..1 000 000` ; si les deux sont renseignés, `salaryMin ≤ salaryMax` (sinon 400 `fieldErrors.salaryMax`, y compris quand un PATCH n'envoie qu'une des deux bornes) ; supprimables en PATCH (`null`) |
| `applicationDeadline` | date `YYYY-MM-DD` \| null | dernier jour où l'on peut postuler (inclus, UTC) ; à la création et en PATCH elle doit être aujourd'hui ou plus tard (sinon 400 `fieldErrors.applicationDeadline`) ; supprimable en PATCH |
| `positions` | integer | nombre de postes, `1..100`, défaut `1` (une ligne ancienne vaut `1`) ; ne peut pas être supprimé en PATCH |

- **Clôture automatique** : une tâche planifiée (toutes les 5 min, `jobs.expiry.interval`, désactivable par
  `jobs.expiry.enabled`) passe en `CLOSED` toute offre `PUBLISHED` dont `applicationDeadline` est passée
  (`updatedAt` = maintenant).
- `PATCH /jobs/{id}/status` vers `PUBLISHED` (depuis `DRAFT` ou `CLOSED`) d'une offre dont la date limite est passée → **409**
  (« modifiez ou supprimez la date limite », ou dupliquez l'offre si elle est clôturée).
- **Recherche** `GET /api/v1/jobs` : nouveaux paramètres `workMode` et `minSalary` (entier ≥ 0 : garde les offres dont
  `salaryMax ≥ minSalary`, ou, sans `salaryMax`, dont `salaryMin ≥ minSalary` ; une offre sans salaire est exclue).
- **Dupliquer** `POST /api/v1/jobs/{id}/duplicate` (RECRUITER propriétaire) → 201 `JobResponse` : copie en `DRAFT`, `publishedAt`
  null, titre suffixé de « (copie) » (tronqué à 255), `applicationDeadline` vidée, autres champs copiés ; analyse IA
  demandée comme à la création. Offre `MODERATED` → 409 ; autre entreprise → 403 ; inconnue → 404.
- Interne `GET /internal/v1/jobs/{id}` gagne `applicationDeadline` ; `GET /internal/v1/jobs/stats` gagne `closingSoon`
  (offres `PUBLISHED` dont la date limite tombe dans les 7 prochains jours, aujourd'hui inclus).

### 7.1 bis Offres complètes — job-service (`BE-JOB-19` à `BE-JOB-23`)

Tous ces champs sont facultatifs en création et en PATCH ; en PATCH, `null` retire la valeur (ou vide la liste) et une liste est
remplacée en entier. Ils figurent dans `JobResponse` et `JobSummary` ; une offre antérieure les expose à `null` ou `[]`.

| Champ | Type | Règles |
|---|---|---|
| `requiredLanguages` | `[{language, minLevel}]` | 10 au plus ; `language` 1..50, une seule fois par offre (sans tenir compte de la casse) ; `minLevel` obligatoire, `A1..C2` ou `NATIVE` ; sinon 400 `fieldErrors["requiredLanguages[i].minLevel"]` (`BE-JOB-19`) |
| `minEducation` | `EducationLevel` \| null | diplôme minimum (`BE-JOB-19`) |
| `startDate` | date `YYYY-MM-DD` \| null | début du contrat (`BE-JOB-20`) |
| `durationMonths` | integer \| null | `1..60`, seulement pour `CDD`, `STAGE` et `ALTERNANCE` ; sur un autre contrat 400 `fieldErrors.durationMonths`, vérifié en PATCH sur l'offre après modification : passer un CDD en CDI demande d'envoyer aussi `durationMonths: null` (`BE-JOB-20`) |
| `recruitmentSteps` | `[{name, duration\|null, stage}]` | 6 au plus, ordre conservé ; `name` 1..80, `duration` texte ≤ 60, `stage` `IN_REVIEW` \| `INTERVIEW` \| `ACCEPTED` ; sans `stage` : première étape `IN_REVIEW`, dernière (s'il y en a plusieurs) `ACCEPTED`, autres `INTERVIEW` ; toujours présent en réponse (`BE-JOB-21`) |
| `category` | `JobCategory` \| null | valeur inconnue → 400 (`BE-JOB-22`) |
| `tags` | string[] | 5 au plus, 1..30 caractères, espaces retirés, doublons ignorés sans tenir compte de la casse (`BE-JOB-22`) |
| `benefits` | string[] | avantages **propres** à l'offre, 20 au plus, 1..60 caractères, nettoyés comme `tags` ; vide = ceux de l'entreprise (`BE-JOB-23`) |
| `coverUrl` | string \| null | lecture seule : `/api/v1/jobs/{id}/cover?v=<version>`, la version change à chaque envoi (`BE-JOB-23`) |

Nombre de postes et date limite : `positions` et `applicationDeadline` (§7.1) ; postuler après la date limite → 409 (§7.3).

Étape en cours d'une candidature (calculée par le frontend) : la première étape dont `stage` est le statut de la candidature, à défaut la
dernière étape d'une phase antérieure ; aucune pour `RECEIVED` et `REJECTED`.

| Méthode et chemin | Rôle | Corps / réponse |
|---|---|---|
| `PUT /api/v1/jobs/{id}/cover` | RECRUITER propriétaire | `multipart/form-data`, champ `file` : PNG, JPEG ou WebP (reconnu à ses premiers octets, jamais SVG), 2 Mo au plus → 200 `JobResponse` ; 400 type refusé ou fichier absent/vide ; **413** trop gros ; 403 autre entreprise ; 409 si `CLOSED`/`MODERATED` |
| `DELETE /api/v1/jobs/{id}/cover` | RECRUITER propriétaire | 204, idempotent ; 409 si `CLOSED`/`MODERATED` |
| `GET /api/v1/jobs/{id}/cover` | **public** (`BE-JOB-08`) | octets de l'image, même visibilité que `GET /jobs/{id}` ; `X-Content-Type-Options: nosniff`, `Cache-Control: private` (1 jour) ; 404 sans image. Le frontend la charge en blob par son client d'API, avec le jeton s'il y en a un |

- **Recherche** `GET /api/v1/jobs` : nouveaux paramètres `language`, `category`, `tag` et `benefit`, égalité sans tenir compte de la casse,
  combinables avec les autres. `benefit` retient les offres qui ont l'avantage, et celles sans avantage propre dont l'entreprise l'offre
  (`GET {user}/internal/v1/companies/by-benefit`) ; user-service indisponible → avantages propres seulement.
- **Analyse IA** : `requiredLanguages: [{language, minLevel}]` et `minEducation` s'ajoutent au corps de `POST /api/v1/ai/job-analysis/analyze`,
  absents quand l'offre n'en demande pas ; changer l'un ou l'autre relance l'analyse.
- **Dupliquer** copie tous ces champs, image de couverture comprise.

### 7.2 Offres favorites — job-service (`EXT-SAVED-01`)

| Méthode et chemin | Rôle | Comportement |
|---|---|---|
| `PUT /api/v1/jobs/{id}/saved` | CANDIDATE | 204, idempotent ; offre inconnue ou non `PUBLISHED` → 404 ; au-delà de 200 favoris → 409 |
| `DELETE /api/v1/jobs/{id}/saved` | CANDIDATE | 204, idempotent (même si l'offre n'était pas en favori ou n'existe plus) |
| `GET /api/v1/jobs/saved` | CANDIDATE | `JobSummary[]` des favoris encore `PUBLISHED` ou `CLOSED` (les autres sont masqués), plus récemment ajoutés d'abord |

`JobSummary` gagne **`saved`** : `true`/`false` pour un CANDIDATE (recherche, détail, favoris), `null` pour les autres rôles.
Interne (RGPD) : `DELETE /internal/v1/candidates/{candidateId}/saved-jobs` → 204, idempotent.
Interne (export BE-USER-05) : `GET /internal/v1/candidates/{candidateId}/export` → `{savedJobs: [{jobId, title|null, savedAt}], skillBadges: SkillBadge[]}`,
favoris les plus récents d'abord (`title` null si l'offre n'existe plus).

### 7.3 Candidature motivée, décision expliquée, entretiens — application-service (`EXT-APP-01`, `EXT-APP-02`)

- `POST /api/v1/applications` accepte `{jobId, coverLetter?}` : lettre de motivation facultative, ≤ 5000 caractères (vide → null).
  Offre dont `applicationDeadline` est passée → **409** (même si la clôture automatique n'est pas encore passée).
- `PATCH /api/v1/applications/{id}/status` accepte `{status, message?, interview?}` :
  - `message` (≤ 2000, vide → null) : explication destinée au candidat, enregistrée dans l'entrée d'historique créée ;
  - `interview` n'est accepté qu'avec `status = INTERVIEW` (sinon 400) : `{scheduledAt (ISO 8601, dans le futur), durationMinutes (15..480, défaut 60), mode, location? (≤ 500)}`
    avec `InterviewMode = VIDEO | ON_SITE | PHONE` (`location` = adresse ou lien de visio).
- `PUT /api/v1/applications/{id}/interview` (RECRUITER de l'entreprise) : même corps `Interview`, planifie ou replanifie ;
  candidature hors `INTERVIEW` → 409. Audit `INTERVIEW_SCHEDULED` (aussi émis quand l'entretien est fourni au changement de statut).
- `GET /api/v1/applications/interviews/upcoming` (RECRUITER) : entretiens à venir de son entreprise (statut `INTERVIEW`,
  `scheduledAt ≥ maintenant`), plus proches d'abord, 50 au plus : `{applicationId, jobId, candidateId, scheduledAt, durationMinutes, mode, location}[]` ;
  `[]` sans entreprise.
- `POST /api/v1/applications/{id}/interview` (RECRUITER de l'entreprise, `BE-INT-01`) : `{slots (1..5 instants ISO 8601 futurs), durationMinutes?, mode, location?}`
  → 200 `Application` avec un entretien `PROPOSED` (remplace toute proposition précédente) ; autre entreprise → 403, hors `INTERVIEW` → 409,
  créneau passé ou nombre de créneaux hors 1..5 → 400. Le candidat est notifié (`INTERVIEW_PROPOSED`).
- `DELETE /api/v1/applications/{id}/interview` (RECRUITER, `BE-INT-01`) : entretien → `CANCELLED` (200 `Application`), candidat notifié
  (`INTERVIEW_CANCELLED`) ; aucun entretien ou déjà annulé → 409.
- `POST /api/v1/applications/{id}/interview/confirm` (CANDIDATE propriétaire, `BE-INT-02`) : `{slotId}` → 200 `Application` (vue candidat)
  avec l'entretien `CONFIRMED` et `scheduledAt` = début du créneau choisi (les `slots` restent pour l'affichage). Candidature d'un autre
  candidat → 403, inconnue → 404, `slotId` absent → 400 ; aucune proposition en cours (aucun entretien, annulé, déjà confirmé),
  créneau inconnu ou passé, candidature hors `INTERVIEW` → 409. Les recruteurs de l'entreprise (membres lus via
  `GET /internal/v1/companies/{id}/members` de user-service, à défaut le recruteur auteur de la proposition) reçoivent une notification
  `INTERVIEW_CONFIRMED` et un e-mail (au mieux). Audit `INTERVIEW_CONFIRMED`.
- `GET /api/v1/applications/{id}/interview.ics` (CANDIDATE propriétaire ou RECRUITER de l'entreprise, `BE-INT-02`) : entretien confirmé
  au format iCalendar (RFC 5545) — `Content-Type: text/calendar;charset=UTF-8`, `Content-Disposition: attachment; filename="entretien-{id}.ics"`.
  Un `VCALENDAR` / `VEVENT` avec `UID`, `DTSTAMP`, `DTSTART`/`DTEND` en UTC (durée de l'entretien), `SUMMARY` « Entretien – {titre de l'offre} »,
  `DESCRIPTION`, `URL` (lien de visio) ou `LOCATION` (adresse) ; fins de ligne CRLF, textes échappés, lignes repliées à 75 octets.
  Aucun entretien confirmé → 409 (un entretien planifié avant les créneaux, sans statut mais daté, compte comme confirmé) ;
  autre candidat ou autre entreprise → 403. Routé par l'api-gateway comme le reste de `/api/v1/applications/**`.

`Interview` gagne `status` (`PROPOSED | CONFIRMED | CANCELLED` ; un entretien planifié directement est `CONFIRMED`),
`slots|null` (`{id, startsAt}[]`) et `proposedBy|null` ; `scheduledAt` est null tant qu'aucun créneau n'est confirmé.

`Application` gagne `coverLetter|null`, `interview|null` (`{scheduledAt, durationMinutes, mode, location|null}`) ;
chaque entrée de `statusHistory` gagne `message|null`. Le candidat voit sa lettre, ses messages et son entretien.

**Salle de visio (`BE-INT-05`, `FE-INT-06`).** `Interview` gagne `type|null` (`HR | TECHNICAL | MANAGER | OTHER`), accepté par
`POST` / `PUT …/interview` et renvoyé par `…/interviews/upcoming`. Un entretien `VIDEO` **sans lien http(s) dans `location`** a lieu
dans SmartRecruit, à l'adresse `/interviews/{applicationId}` (agenda et `.ics` y renvoient) ; avec un lien externe, rien ne change.
La salle ouvre 15 min avant l'heure et ferme 1 h après la fin prévue. Base `/api/v1/applications/{id}/interview/room`, réservée au
candidat et aux recruteurs de l'entreprise (403 sinon ; 409 sans entretien confirmé tenu dans l'application) :

| Endpoint | Réponse |
|---|---|
| `GET` | `{applicationId, jobId, candidateId, jobTitle\|null, candidateName\|null, type\|null, scheduledAt, durationMinutes, opensAt, closesAt, open}` |
| `POST /peers` `{micOn, camOn, sharing}` | 201 `{peerId, iceServers: RTCIceServer[]}` ; salle fermée ou complète (6) → 409. Remplace la connexion précédente du même compte |
| `POST /peers/{peerId}/sync` `{media, received: id[], chatCount}` | `{participants[], signals[], chat[]\|null, closesAt}`, appelé chaque seconde ; `received` acquitte les signaux ; 404 = remplacé par une autre fenêtre, 409 = salle fermée |
| `POST /peers/{peerId}/signals` `{to, data}` | 204 ; `data` = description de session ou candidats ICE en JSON, transmis tels quels |
| `POST /peers/{peerId}/chat` `{content ≤ 2000}` | 204 |
| `POST /peers/{peerId}/run` `{language, code ≤ 50 000, input? ≤ 20 000}` | `BE-CODE-04` : lance le code de l'éditeur partagé → `{status, stdout, stderr, durationMs}` ; 409 si un lancement est en cours dans la salle, 503 si code-runner ne répond pas |
| `DELETE /peers/{peerId}` | 204, idempotent |

L'image et le son vont directement d'un navigateur à l'autre (WebRTC) : ils ne passent pas par le serveur et ne sont pas enregistrés.
Entre deux participants, celui dont `peerId` est le plus grand propose la connexion. Les recruteurs apparaissent sous le nom de
l'entreprise. L'autre partie reçoit une notification `INTERVIEW_ROOM_WAITING` à la première arrivée. Un participant silencieux depuis
20 s est absent ; signaux et discussion sont effacés après 24 h, ou avec les données du candidat.

### 7.4 Notes et évaluation d'équipe — application-service (`EXT-APP-03`)

Réservé aux recruteurs de l'entreprise propriétaire (et à l'admin en lecture) ; **jamais visible du candidat**.

| Méthode et chemin | Rôle | Comportement |
|---|---|---|
| `GET /api/v1/applications/{id}/notes` | RECRUITER membre / ADMIN | `ApplicationNote[]` du plus ancien au plus récent |
| `POST /api/v1/applications/{id}/notes` | RECRUITER membre | `{content (1..2000), rating? (1..5)}` → 201 `ApplicationNote` |
| `PUT /api/v1/applications/{id}/notes/{noteId}` | RECRUITER auteur de la note | `{content (1..2000), rating? (1..5)}` → 200 `ApplicationNote` (contenu et évaluation remplacés) ; autre auteur → 403 ; inconnue → 404 ; 400 + `fieldErrors` |
| `DELETE /api/v1/applications/{id}/notes/{noteId}` | RECRUITER auteur de la note | 204 ; autre auteur → 403 ; inconnue → 404 |

`ApplicationNote` = `{id, applicationId, authorId, content, rating|null, createdAt}`.
Dans `GET /api/v1/applications?jobId=` (vue recruteur/admin), chaque `Application` gagne `notesCount` et `averageRating|null`
(moyenne des notes chiffrées, 1 décimale) ; ces deux champs valent `null` dans les réponses destinées au candidat.

Interne (RGPD) : `DELETE /internal/v1/candidates/{candidateId}/data` → 204, idempotent : vide `coverLetter` des candidatures du
candidat et supprime les notes qui les concernent. user-service l'appelle, comme `DELETE /internal/v1/candidates/{id}/saved-jobs`
de job-service, dans la propagation du droit à l'oubli (BE-SEC-02), avec les mêmes reprises.

### 7.5 Pilotage enrichi — application-service et dashboard-service (`EXT-DASH-01`)

- Interne `GET /internal/v1/applications/stats` gagne `averageDecisionDays|null` (moyenne, en jours à 1 décimale, entre `appliedAt`
  et la première entrée `ACCEPTED`/`REJECTED` de l'historique) et `upcomingInterviews` (nombre d'entretiens à venir).
- `GET /api/v1/dashboard/stats/company/{id}` gagne `applicationsByStatus` (`{RECEIVED, IN_REVIEW, INTERVIEW, ACCEPTED, REJECTED}`, l'entonnoir),
  `averageDecisionDays`, `upcomingInterviews` et `jobsClosingSoon`.
- `GET /api/v1/dashboard/stats/global` gagne `applicationsByStatus`, `averageDecisionDays` et `jobsClosingSoon`.
- Comme au §5, chaque valeur est `null` quand son service source est indisponible.

Nouvelles actions d'audit : `INTERVIEW_SCHEDULED`, `INTERVIEW_CONFIRMED` (`BE-INT-02`).

### 7.6 Frontend (`EXT-FE-*`)

- Page publique d'une entreprise `/candidate/companies/:companyId` : `GET /users/companies/{id}` + `GET /jobs?companyId={id}` (aucun nouvel endpoint).
- Pipeline Kanban et export CSV des candidats d'une offre : construits côté client à partir de `GET /applications?jobId=`
  et des profils déjà chargés par la page de classement (aucun nouvel endpoint).

### 7.7 Préparation et évaluation des entretiens (`AI-INT-01`, `BE-INT-03`, `FE-INT-02`, `FE-INT-03`)

**Questions d'entretien (AI-INT-01).** `POST /api/v1/ai/interview/questions` `{candidateId, jobId}` (ai-service via le gateway,
**RECRUITER** seulement : candidat ou admin → 403) → 200 `{questions: [{category, question, skills[], purpose}], missingSkills[], engine}`,
8 à 10 questions triées par catégorie `TECHNIQUE | EXPERIENCE | COMPETENCES_MANQUANTES | COMPORTEMENTAL`, au moins une par
compétence manquante ; CV non analysé → 422 ; offre non analysée → 404. Règles de génération : `DATA_MODEL.md` §4.9.

**Grille d'évaluation (BE-INT-03).** Réservée aux recruteurs de l'entreprise propriétaire (admin en lecture) ; **jamais visible du
candidat** (ni dans ses vues, ni dans l'export de ses données `GET /internal/v1/candidates/{id}/export`).

| Méthode et chemin | Rôle | Comportement |
|---|---|---|
| `PUT /api/v1/applications/{id}/evaluations/me` | RECRUITER membre | `EvaluationRequest` → 200 `InterviewEvaluation` : crée ou remplace l'évaluation de l'appelant (une par recruteur et candidature, `createdAt` conservé, `updatedAt` mis à jour) ; autre entreprise → 403 ; inconnue → 404 ; entretien ni confirmé ni passé (aucun, `PROPOSED` à venir, `CANCELLED`) → 409 ; grille invalide → 400 |
| `GET /api/v1/applications/{id}/evaluations` | RECRUITER membre / ADMIN | `EvaluationSummary` ; autre entreprise → 403 ; candidat → 403 |

- Évaluable : entretien `CONFIRMED` (ou planifié directement, sans statut), ou dont `scheduledAt` est passé, et jamais `CANCELLED`.
- `EvaluationRequest` = `{scores: {TECHNICAL_SKILLS, COMMUNICATION, MOTIVATION, CULTURE_FIT} (chacun 1..5, tous obligatoires, aucune autre clé),
  opinion (1..2000), recommendation: FAVORABLE | RESERVE | DEFAVORABLE}` ; 400 + `fieldErrors` pour `opinion`/`recommendation`/`scores` absents.
- Critères par défaut, remplacés par ceux de l'étape si elle en a (§7.14) : `TECHNICAL_SKILLS` « Compétences techniques », `COMMUNICATION` « Communication », `MOTIVATION` « Motivation »,
  `CULTURE_FIT` « Adéquation culturelle ».
- `InterviewEvaluation` = `{id, applicationId, authorId, scores, opinion, recommendation, createdAt, updatedAt}`.
- `EvaluationSummary` = `{applicationId, count, criteria: [{key, label, average|null}] (les 4, ordre de la grille), overallAverage|null,
  recommendations: {FAVORABLE, RESERVE, DEFAVORABLE} (effectifs), evaluations: InterviewEvaluation[] (plus ancienne d'abord)}` ;
  moyennes à 1 décimale (`overallAverage` = moyenne de toutes les notes), `null` sans évaluation.
- Droit à l'oubli : `DELETE /internal/v1/candidates/{candidateId}/data` supprime aussi les évaluations des candidatures du candidat.

Frontend : bouton « Préparer l'entretien » (candidature `INTERVIEW`) et sections « Synthèse de l'équipe » / « Évaluer l'entretien »
dans le panneau de détail du classement des candidats.

### 7.8 Page entreprise et marque employeur (`BE-COMP-06`, `BE-COMP-11` à `16`, `BE-JOB-08`)

**Champs de l'entreprise** (création et merge patch ; `null` vide le champ, une liste est remplacée en entier ; erreur → 400 `fieldErrors.<champ>`) :

| Champ | Règle | Ticket |
|---|---|---|
| `tagline` | ≤ 150 caractères | `BE-COMP-11` |
| `brandColor` | hexadécimal `#rrggbb` | `BE-COMP-11` |
| `size` | `1-10`, `11-50`, `51-200`, `201-1000`, `1000+` | `BE-COMP-12` |
| `foundedYear` | de 1800 à l'année en cours | `BE-COMP-12` |
| `website` | `https://`, ≤ 300 | `BE-COMP-12` |
| `socialLinks` | clés `linkedin`, `facebook`, `instagram`, `x`, `youtube`, `github` ; valeurs `https://` | `BE-COMP-12` |
| `videoUrl` | adresse YouTube ou Vimeo en `https://` seulement, ≤ 300 | `BE-COMP-15` |
| `values` | 10 au plus, ≤ 100 caractères | `BE-COMP-15` |
| `testimonials` | 10 au plus, `{name(≤ 100), jobTitle(≤ 100), text(≤ 600)}` | `BE-COMP-15` |
| `technologies` | 30 au plus, ≤ 60 caractères, écrites comme dans le catalogue de compétences, sans doublon | `BE-COMP-16` |

Les noms de technologies passent par `POST /api/v1/ai/skills/normalize` `{skills:[string]}` → `{skills:[string]}` (« nodejs » → « Node.js »,
nom inconnu rendu tel quel). Best effort : IA indisponible → noms gardés comme saisis, sans doublon.

| Méthode et chemin | Rôle | Corps / réponse |
|---|---|---|
| `POST /api/v1/users/companies/{id}/sites` | RECRUITER membre | `{name, address, city}` → 201 `Site` |
| `PUT /api/v1/users/companies/{id}/sites/{siteId}` | RECRUITER membre | même corps → `Site` ; les offres existantes gardent leur lieu |
| `DELETE /api/v1/users/companies/{id}/sites/{siteId}` | RECRUITER membre | 204 ; **409** si une offre `PUBLISHED` utilise le site |
| `POST /api/v1/users/companies/{id}/photos` | RECRUITER membre | multipart `file` (JPG, PNG ou WebP, 2 Mo) → 201 `Photo[]` dans l'ordre ; 10 photos au plus (409) |
| `PUT /api/v1/users/companies/{id}/photos/order` | RECRUITER membre | `{photoIds}` : toutes les photos, une fois chacune (sinon 400) → `Photo[]` |
| `DELETE /api/v1/users/companies/{id}/photos/{photoId}` | RECRUITER membre | 204 |
| `GET /api/v1/users/companies/{id}/photos/{photoId}` | **public** | l'image, en cache 30 jours |

**Site d'une offre (`BE-COMP-13`).** `siteId` facultatif à la création et en patch : `location` devient « adresse, ville » du site. Site d'une autre
entreprise → 400 `fieldErrors.siteId`. Changer `location` seul, ou envoyer `siteId: null`, détache l'offre du site.

**Lecture sans compte (`BE-JOB-08`).** Le gateway laisse passer sans jeton les seuls `GET` de `security.public-reads` : une offre et sa couverture,
une entreprise et ses photos, la recherche d'offres et les adresses de §7.15. Tout le reste répond 401, y compris les avis. Une offre `DRAFT`, `CLOSED` ou `MODERATED` → 404.

**Avis sur les entreprises (`BE-COMP-06`)** — application-service. Critères notés de 1 à 5, tous obligatoires : `PROCESS`, `COMMUNICATION`,
`TRANSPARENCY`, `WELCOME`. Statuts : `PENDING` → `PUBLISHED` ou `HIDDEN`. Aucune réponse ne contient l'auteur, pas même son identifiant.

| Méthode et chemin | Rôle | Corps / réponse |
|---|---|---|
| `POST /api/v1/applications/{id}/review` | CANDIDATE propriétaire | `{ratings:{critère: 1..5}, comment(req ≤2000)}` → 201 `PENDING` ; **403** si la candidature n'est ni `ACCEPTED` ni `REJECTED` ; **409** au second avis |
| `GET /api/v1/applications/reviews/me` | CANDIDATE | ses avis, avec statut et motif de retrait |
| `GET /api/v1/applications/reviews?companyId=&page=&size=` | tout connecté | `{companyId, count, overallAverage|null, criteria:[{key,label,average|null}], content:[{id,ratings,comment,createdAt}], page, size, totalPages}`, avis publiés seulement |
| `POST /api/v1/applications/reviews/{id}/report` | tout connecté | `{reason(req ≤500)}` ; l'avis reste visible en attendant l'admin |
| `GET /api/v1/applications/reviews/moderation?status=` | ADMIN | `PENDING` (défaut), `REPORTED`, `PUBLISHED`, `HIDDEN` |
| `PATCH /api/v1/applications/reviews/{id}/moderation` | ADMIN | `{status: PUBLISHED\|HIDDEN, reason?(≤500)}` ; audit `COMPANY_REVIEW_PUBLISHED` / `COMPANY_REVIEW_HIDDEN`, notification à l'auteur |

Les avis d'un candidat figurent dans son export et sont effacés avec son compte.

**Frontend.** `/jobs/:jobId` et `/companies/:companyId` s'ouvrent sans compte ; « Postuler » mène au formulaire court (§7.15), « J'ai déjà un
compte » à `/login?next=/jobs/{id}` ; `next` n'accepte qu'un chemin interne. La couleur de marque est ajustée côté client pour garder un contraste de 4,5:1 (WCAG AA) dans les deux thèmes.
La vidéo est intégrée par `youtube-nocookie.com` ou `player.vimeo.com` (seuls hôtes admis par `frame-src`), sans lecture automatique.

### 7.9 Pipeline recruteur : motif de refus, recrutement anonyme, résumé IA (`BE-APP-08`, `BE-APP-09`, `AI-APP-02`)

- `PATCH /api/v1/applications/{id}/status` accepte `rejectionReason` (`SKILLS|EXPERIENCE|POSITION_FILLED|OTHER`), seulement avec
  `status = REJECTED` (sinon 400). L'entrée de `statusHistory` porte `rejectionReason|null` et, pour `SKILLS`, `missingSkills[]`
  (skill gap de l'IA, à défaut les compétences obligatoires manquantes du score). Le motif figure dans l'e-mail au candidat.
- `anonymous` (booléen, `false` par défaut) sur `POST`/`PATCH /api/v1/jobs` et dans les réponses. La valeur est copiée sur la
  candidature au moment de postuler : elle ne change plus ensuite.
- Tant qu'une candidature anonyme n'a pas atteint `INTERVIEW`, la vue équipe a `anonymous: true` et `coverLetter: null` ;
  `GET /api/v1/users/candidates/{id}` renvoie `anonymous: true` avec seulement compétences, expériences (sans description) et langues ;
  CV et photo répondent 403. Le passage à `INTERVIEW` ajoute l'action d'audit `IDENTITY_REVEALED`.
- `GET /internal/v1/applications/identity?candidateId&companyId` → `{hidden}` (user-service ; sans réponse, l'identité reste masquée).
- `GET /internal/v1/applications/hidden-candidates?companyId` → identifiants des candidats encore anonymes pour l'entreprise (user-service, CVthèque).
- `GET /internal/v1/candidates/searchable?companyId` → identifiants des candidats que l'entreprise peut trouver dans la CVthèque (5000 au plus), et `/internal/v1/candidates/searchable/profiles?companyId&ids` → leurs `CandidateSearchResult`, 100 identifiants au plus (job-service, BE-REC-02).
  Un candidat déjà connu de l'entreprise par une autre candidature n'est pas masqué par ce contrôle.
- `POST /api/v1/ai/applications/summary` `{candidateId, jobId}` (RECRUITER) → `{profile, strengths, concerns, engine}` ; 422 sans CV
  analysé, 404 offre non analysée.

### 7.10 Alertes emploi et notifications internes (`BE-JOB-07`)

- `GET /api/v1/jobs/alerts`, `POST /api/v1/jobs/alerts` `{name?, keyword?, location?, skills?, contractType?, experienceLevel?}` (201 ;
  au moins un critère sinon 400 ; 409 au-delà de 5), `DELETE /api/v1/jobs/alerts/{id}` (204 ; 404 pour celle d'un autre) — CANDIDATE.
- À la première publication d'une offre, chaque candidat ayant une alerte correspondante reçoit une notification `JOB_ALERT`
  (une seule par offre), avec le lien `/candidate/jobs/{id}`.
- `POST /internal/v1/notifications` `{userIds (1..500), type, message, link?}` → 204 (application-service, identité SERVICE).

**Notifications push du navigateur** (`BE-NOTIF-03`, tout compte connecté). Chaque notification interne est aussi envoyée, chiffrée
(RFC 8291), aux navigateurs abonnés du destinataire : `{message, link|null}`, affichée par `public/sw.js`.

| Endpoint | Réponse |
|---|---|
| `GET /api/v1/notifications/push` | `{publicKey\|null}` : clé VAPID à donner à `pushManager.subscribe` ; null = non configuré |
| `POST /api/v1/notifications/push` `{endpoint, p256dh, auth}` | 204, idempotent ; 400 abonnement invalide, 503 non configuré ; 10 navigateurs au plus par compte, le plus ancien sort |

Pour arrêter, le navigateur annule son abonnement : au prochain envoi le serveur push répond 404 ou 410 et l'abonnement est supprimé.

### Badges de compétences vérifiées — job-service (`BE-JOB-12`)

| Endpoint | Rôle | Réponse |
|---|---|---|
| `GET /api/v1/jobs/badges/me` | CANDIDATE | `SkillBadge[]` du plus récent au plus ancien |
| `GET /api/v1/jobs/badges/candidates/{candidateId}` | RECRUITER / ADMIN | `SkillBadge[]` du candidat |

`SkillBadge` = `{id, skill, level (INTERMEDIATE|ADVANCED|EXPERT), score (0..100), awardedAt, expired}` ; `expired` = attribué il y a plus de 2 ans.
Un badge est attribué (ou rafraîchi : un par compétence) quand un test technique (BE-JOB-11) est corrigé avec `score >= minScore` :
le code de correction publie l'événement Spring `TestGraded(candidateId, skill, score, minScore)`. Niveau : ≥ 90 EXPERT, ≥ 75 ADVANCED, sinon INTERMEDIATE.
`DELETE /internal/v1/candidates/{id}/saved-jobs` (droit à l'oubli) supprime aussi les badges.

### Vérification de l'adresse e-mail et e-mails transactionnels (`BE-AUTH-08`, `BE-NOTIF-02`, `FE-AUTH-07`)

| Endpoint | Accès | Réponse |
|---|---|---|
| `POST /api/v1/auth/verify-email` `{token}` | public | 204 : compte vérifié ; 400 jeton inconnu ou compte inactif ; **410** lien expiré (24 h), déjà utilisé ou remplacé par un plus récent |
| `POST /api/v1/auth/verify-email/resend` `{email?}` | public (limité par le gateway comme `/auth/login`) | Connecté : nouveau lien pour son compte, 202 ; 409 si déjà vérifié. Anonyme : `email` obligatoire (400 sinon), **toujours 202** (rien n'est envoyé pour un compte inconnu, inactif ou déjà vérifié) |

- À l'inscription, le compte est créé avec `emailVerified=false` et un lien `<FRONTEND_BASE_URL>/verify-email?token=…`
  (usage unique, 24 h, haché en base) est envoyé par e-mail ; chaque renvoi invalide les liens précédents.
  `EMAIL_VERIFICATION_REQUIRED=false` (environnement sans SMTP) crée les comptes déjà vérifiés. Les comptes existants
  avant la fonctionnalité et l'administrateur de démarrage sont vérifiés.
- `AccountResponse` (`/auth/me`, listes d'administration) expose `emailVerified`. L'access token porte le claim
  booléen `emailVerified` ; le gateway le transmet dans `X-Auth-Email-Verified` (`true`/`false`) signé à part dans
  `X-Auth-Email-Verified-Signature` = `base64url(HMAC-SHA256(secret, userId|role|timestamp|emailVerified))`.
  Jeton sans claim (émis avant la fonctionnalité) ou appel interne sans l'en-tête : compte considéré vérifié ;
  signature invalide : non vérifié.
- Un compte non vérifié reçoit **403** `« Veuillez d'abord confirmer votre adresse e-mail… »` sur `POST /api/v1/applications`
  (application-service), `POST /api/v1/jobs` et `PATCH /api/v1/jobs/{id}/status` vers `PUBLISHED` (job-service). Il peut se
  connecter, compléter son profil, fermer une offre. Après vérification, le client renouvelle son jeton (`/auth/refresh`)
  pour obtenir `emailVerified=true`.
- E-mails envoyés (texte brut, français, expéditeur `MAIL_FROM`), toujours en arrière-plan après le commit : un SMTP en
  panne est journalisé (`warn`, sans le contenu) et ne fait jamais échouer l'action métier.

| E-mail | Service | Déclencheur | Lien |
|---|---|---|---|
| Confirmation de l'adresse | auth-service | inscription, renvoi | `/verify-email?token=` |
| Réinitialisation du mot de passe | auth-service | `POST /auth/forgot-password` | `/reset-password?token=` (30 min) |
| Invitation dans une équipe | user-service | `POST /users/companies/{id}/invitations` | `/accept-invitation?token=` (7 jours) |
| Changement de statut d'une candidature | application-service | `PATCH /applications/{id}/status` (à côté de la notification in-app) | `/candidate/applications` |

Frontend : bandeau dans l'en-tête de l'espace tant que `emailVerified === false` (renvoi du lien, « J'ai confirmé ») ;
page publique `/verify-email` (succès ; lien expiré / utilisé / invalide → message et renvoi). Mode démo : comptes de
démonstration vérifiés, lien affiché dans le bandeau à la place de l'e-mail.

### Synchronisation des entretiens avec Google Agenda / Outlook — application-service (`BE-INT-04`, `FE-INT-04`)

Un recruteur connecte son agenda Google ou Outlook (OAuth2 « authorization code » avec PKCE S256) ; ses entretiens
confirmés y sont alors créés, mis à jour ou supprimés automatiquement. Routé par l'api-gateway (`/api/v1/calendar/**`
→ application-service). `{provider}` = `google` | `outlook` (autre valeur → 404). Réservé au rôle RECRUITER (autres → 403).

| Méthode et chemin | Réponse |
|---|---|
| `GET /api/v1/calendar/connections` | 200 `CalendarConnection[]` : une entrée par fournisseur, toujours `google` puis `outlook` |
| `POST /api/v1/calendar/{provider}/authorize` | 200 `{authorizationUrl}` : URL du fournisseur où envoyer le navigateur (contient `state` et `code_challenge`) ; fournisseur non configuré sur le serveur → **503** |
| `POST /api/v1/calendar/{provider}/callback` `{code, state}` | 200 `CalendarConnection` (`CONNECTED`) ; `state` inconnu, expiré (10 min), déjà utilisé ou émis pour un autre recruteur / fournisseur → 400 ; code refusé par le fournisseur → **502** ; non configuré → 503 ; `code`/`state` absents → 400 |
| `DELETE /api/v1/calendar/{provider}` | 204, idempotent : révoque l'accès chez Google (au mieux ; Microsoft n'a pas d'endpoint de révocation), oublie les jetons et les identifiants d'événements |

`CalendarConnection` = `{provider, label, configured, status, accountEmail|null, connectedAt|null}` avec
`status` = `CONNECTED` | `NEEDS_RECONNECT` (refus du fournisseur, à reconnecter) | `DISCONNECTED` | `UNAVAILABLE`
(`configured=false` : pas de client OAuth sur le serveur). Les jetons ne sont jamais renvoyés.

Flux : le fournisseur redirige vers la SPA, `<CALENDAR_REDIRECT_BASE_URL>/recruiter/calendar/callback/{provider}?code=…&state=…`
(`error=access_denied` si le recruteur refuse) ; la page remet `code` et `state` à `POST …/callback` avec le jeton de session.
Le `state` (aléatoire, 256 bits) est stocké lié au recruteur et au fournisseur avec le `code_verifier` PKCE, à usage unique.

Synchronisation (en arrière-plan, au mieux : un échec est journalisé et ne fait jamais échouer l'action métier) :

| Action | Effet dans les agendas connectés |
|---|---|
| Candidat confirme un créneau (`POST …/interview/confirm`), recruteur planifie / replanifie (`PUT …/interview`, `PATCH …/status` avec `interview`) | événement créé, ou mis à jour s'il existe déjà (recréé s'il a été supprimé à la main) |
| Nouvelle proposition de créneaux (`POST …/interview`) ou annulation (`DELETE …/interview`) | événement supprimé |

Agendas concernés : ceux du recruteur auteur de la proposition, du recruteur qui agit, et de tout recruteur ayant déjà
l'événement. L'événement (`Google Calendar v3 primary` / `Graph /me/events`, en UTC) porte « Entretien SmartRecruit – {titre de l'offre} »,
la durée, le lieu ou lien de visio et le lien vers les candidatures de l'offre ; aucune donnée personnelle du candidat.
Jeton d'accès expiré (ou à moins de 60 s) → rafraîchi avec le refresh token ; jeton refusé par l'API (401/403) → un
rafraîchissement puis un nouvel essai. Rafraîchissement refusé (400/401, `invalid_grant`) ou toujours refusé → connexion
`NEEDS_RECONNECT` (journalisé) et notification in-app `CALENDAR_RECONNECT_REQUIRED` (lien `/recruiter/profile`), une seule
fois par passage à cet état ; aucune synchronisation tant que le recruteur n'a pas reconnecté. Fournisseur indisponible
(5xx, réseau) → rien n'est modifié, nouvel essai au changement suivant.

Nouvelles actions d'audit : `CALENDAR_CONNECTED`, `CALENDAR_DISCONNECTED` (ressource `CALENDAR_CONNECTION`).

Frontend : section « Agenda » de `/recruiter/profile` (« Connecter Google Agenda » / « Connecter Outlook », compte connecté et
« Déconnecter », état « À reconnecter », état « Non configuré » désactivé) et page de retour `/recruiter/calendar/callback/:provider`.
Mode démo (`applications` simulé) : les deux fournisseurs sont configurés et l'autorisation revient directement sur la page
de retour de la SPA, sans quitter l'application.

### 7.11 Évolutions V2 : endpoints ajoutés

Le détail des champs est dans les DTO de chaque service ; ce tableau dit qui appelle quoi. Les règles communes (§0) s'appliquent.

**auth-service** (`BE-AUTH-07`, `BE-AUTH-09`, `BE-AUTH-10`)

| Méthode et chemin | Accès | Réponse |
|---|---|---|
| `POST /api/v1/auth/login` | public | accepte `code` ; **428** si le compte a une double authentification et que `code` manque ; code faux → 401, compté dans le blocage du compte |
| `GET /api/v1/auth/2fa` | tout connecté | `{enabled, backupCodesLeft}` |
| `POST /api/v1/auth/2fa/setup` | tout connecté | `{secret, otpauthUrl}` ; sans effet à la connexion avant `enable` ; 409 si déjà active |
| `POST /api/v1/auth/2fa/enable` `{code}` | tout connecté | `{backupCodes[10]}`, montrés cette seule fois ; 400 code faux |
| `POST /api/v1/auth/2fa/disable` `{password}` | tout connecté | 204 ; 400 mot de passe faux |
| `GET /api/v1/auth/sessions` | tout connecté | `[{id, userAgent, ip (partielle), startedAt, lastSeenAt, current}]` |
| `DELETE /api/v1/auth/sessions/{id}` | tout connecté | 204 ; le jeton d'accès déjà émis vaut encore une heure au plus |
| `DELETE /api/v1/auth/sessions` | tout connecté | 204 : toutes les autres sessions |
| `GET /api/v1/auth/oauth/providers` | public | fournisseurs configurés parmi `google`, `linkedin` |
| `GET /api/v1/auth/oauth/{provider}/authorization?role=` | public | `{url, state}` ; `role` à l'inscription seulement ; 503 non configuré |
| `POST /api/v1/auth/oauth/{provider}/callback` `{code, state}` | public | `TokenResponse` ; 404 sans compte ni `role` ; 422 e-mail non vérifié chez le fournisseur |

Le jeton d'accès porte la revendication `sid` (session).

**user-service**

| Méthode et chemin | Rôle | Réponse |
|---|---|---|
| `PATCH /users/companies/{id}/members/{memberId}` | RECRUITER propriétaire | change le rôle (propriétaire ou membre) |
| `DELETE /users/companies/{id}/members/{memberId}` | RECRUITER propriétaire | retire le membre |
| `GET` / `PUT /users/recruiters/me/settings` | RECRUITER | signature, disponibilités, notifications coupées (`APPLICATION_RECEIVED`, `INTERVIEW_CONFIRMED`, `JOB_EXPIRING`, `JOB_APPROVAL`, `MESSAGE_RECEIVED` ; une offre retirée par l'administration, `JOB_MODERATED`, est toujours signalée), fuseau |
| `GET` / `PUT /users/candidates/me/portfolio` | CANDIDATE | portfolio ; adresse `slug` unique |
| `GET /users/portfolios/{slug}` | **public** | portfolio publié ; 404 sinon ; jamais l'e-mail ni le téléphone |
| `GET /users/portfolios/{slug}/preview` | **public** | page HTML avec le nom et le titre, pour l'aperçu d'un lien partagé : nginx y envoie les robots des réseaux sociaux qui demandent `/p/{slug}` |
| `GET /users/candidates/me/resume.pdf` | CANDIDATE | CV mis en page (modèle en paramètre) |
| `PUT /users/companies/{id}/plan` | RECRUITER propriétaire | offre `FREE` ou `PREMIUM`, paiement simulé |
| `GET` / `POST /users/companies/{id}/api-keys` | RECRUITER propriétaire | clés ; la valeur n'est renvoyée qu'à la création |
| `DELETE /users/companies/{id}/api-keys/{keyId}` | RECRUITER propriétaire | révoque |

Le CV peut aussi être un `.docx`, ou une photo PNG ou JPEG ; une photo ou un PDF scanné est lu par Tesseract dans ai-service (AI-CV-05, français et anglais, 5 pages au plus). Fichier illisible : 422 avec un `message` écrit pour le candidat, repris dans `cvAnalysisError` de son profil (user-service, statut `FAILED`).

**job-service**

| Méthode et chemin | Rôle | Réponse |
|---|---|---|
| `GET` / `POST /jobs/alerts`, `DELETE /jobs/alerts/{id}` | CANDIDATE | alertes emploi |
| `POST /jobs/{id}/reports` | CANDIDATE | signale une offre (`reason`, `comment?`) |
| `GET /jobs/templates`, `POST /jobs/{id}/template`, `DELETE /jobs/templates/{templateId}` | RECRUITER | modèles d'offre de l'entreprise |
| `GET /jobs/quota` | RECRUITER | offres actives et limite de l'offre souscrite |
| `GET /jobs/pending-approval`, `POST /jobs/{id}/approval` | RECRUITER propriétaire | validation des offres des membres |
| `PUT` / `GET` / `DELETE /jobs/{id}/test`, `GET /jobs/{id}/test/results` | RECRUITER | test technique et notes |
| `POST /jobs/tests/try` `{language, code, inputs[1..20]}` | RECRUITER | essai d'une solution, un résultat par entrée |
| `GET /jobs/{id}/test/results/{candidateId}` | RECRUITER | code rendu et verdict de chaque cas caché |
| `GET /jobs/tests/me`, `POST /jobs/{id}/test/start`, `POST /jobs/{id}/test/submit` | CANDIDATE | passage du test, une seule fois |
| `POST /jobs/{id}/test/run` `{answer: {exerciseId, language, code}, input?}` | CANDIDATE | essai sur les exemples visibles, ou sur `input` ; un à la fois (429) |

**Exercices de code** (`BE-CODE-02`, `BE-CODE-03`), dans le champ facultatif `exercises[]` du test (10 au plus) :
`{title, statement, points 1..20, languages[] (PYTHON|JAVASCRIPT|PHP|SQL), starters {langage: code}, cases[1..20] {input, expected, hidden}}`.
Au plus 5 cas visibles et au moins un caché. Le programme lit `input` sur l'entrée standard, et sa sortie est comparée à `expected` sans tenir
compte des espaces en fin de ligne ; en SQL, `input` crée les tables et le code les interroge.
- `start` ne donne que les exemples visibles (`examples[]`) et `hiddenCount` ; les cas cachés ne partent jamais vers le candidat, et les résultats
  attendus ne partent jamais vers `code-runner`.
- `submit` accepte `code[] {exerciseId, language, code}`. L'état passe à `GRADING`, puis à `SUBMITTED` avec la note, en général en quelques secondes. Si
  `code-runner` est arrêté, la correction est reprise chaque minute : une panne ne coûte pas de points.
- Note : 1 point par question juste, `points × cas cachés réussis / cas cachés` par exercice, ramenés à 100.
- Un lancement renvoie `{status: OK|ERROR|TIMEOUT|MEMORY_LIMIT|OUTPUT_LIMIT, stdout, stderr, durationMs, passed}` (`passed` null sans résultat attendu).

Publier au-delà de **3 offres actives** avec l'offre gratuite → **402**.

**application-service**

| Méthode et chemin | Rôle | Réponse |
|---|---|---|
| `GET /applications/export?jobId=` | RECRUITER | CSV des candidatures |
| `GET /applications/{id}/interview/suggestions` | RECRUITER | créneaux suggérés d'après les disponibilités |
| `GET` / `POST /applications/{id}/messages` | CANDIDATE, RECRUITER | conversation d'une candidature ; un message de recruteur se termine par sa signature (BE-COMP-09) ; les recruteurs sont prévenus dans l'application, jamais par e-mail, et peuvent couper `MESSAGE_RECEIVED` |
| `GET` / `POST /applications/message-templates`, `PUT` / `DELETE …/{templateId}` | RECRUITER | modèles de messages |
| `GET` / `POST /applications/referrals` | RECRUITER | cooptation |
| `GET /events`, `PUT` / `DELETE /events/{id}/registration` | CANDIDATE | événements à venir, inscription (liste d'attente si complet) |
| `GET /events/company`, `POST /events`, `PUT /events/{id}`, `POST /events/{id}/cancellation`, `GET /events/{id}/registrations` | RECRUITER | événements de l'entreprise ; un inscrit encore anonyme (BE-APP-09) n'a ni nom ni identifiant (`anonymous: true`) |
| `GET` / `PUT` / `DELETE /webhooks/me`, `GET /webhooks/me/deliveries` | RECRUITER propriétaire | webhook et derniers envois |

**dashboard-service**

| Méthode et chemin | Rôle | Réponse |
|---|---|---|
| `GET /dashboard/stats/company/{id}/funnel` | RECRUITER membre, ADMIN | passage entre étapes, délai moyen d'embauche |
| `GET /dashboard/stats/market?location=` | tout connecté autorisé par le service | tendances sur 90 jours |
| `GET /dashboard/admin/jobs/reports`, `POST /dashboard/admin/jobs/{id}/reports/dismissal` | ADMIN | offres signalées |
| `GET /support/faq?q=` ; `POST`, `PUT`, `DELETE /support/faq` | tout connecté ; ADMIN | questions fréquentes |
| `POST /support/requests`, `GET /support/requests/me` | CANDIDATE, RECRUITER | demandes au support |
| `GET /support/requests`, `PATCH /support/requests/{id}` | ADMIN | traitement |

**ai-service** (préfixe `/api/v1/ai`) : `job-analysis/draft`, `job-analysis/bias`, `job-analysis/attractiveness`, `salary/estimate`,
`interview/practice` et `interview/practice/feedback`, `skill-gap/candidates/{id}/jobs/{id}/plan`, `assistant/chat` (422 au-delà de 1000 caractères, 429 au-delà de 20 messages par minute, comptés par réplique),
résumé de candidature et lettre de motivation (`routers/applications.py`).

**Simulation d'entretien en vidéo** (`AI-INT-03`, `FE-INT-07`, préfixe `/api/v1/ai/interview/practice/video`, CANDIDATE, 20 appels par
minute). Les questions viennent de `interview/practice` et `interview/practice/next` (ci-dessous).

| Endpoint | Réponse |
|---|---|
| `GET /status` | `{interviewer, speech}` : modèles installés. Sans eux, les réponses sont écrites et notées par règles |
| `POST /transcribe`, corps WAV PCM 16 bits mono 16 kHz, 3 min au plus | `{text, durationSeconds}` ; 413 trop long, 422 illisible, 502 / 503 transcription injoignable / non installée |
| `POST /answer` `{jobId, question, skills, followUp, answer ≤ 3000, frame\|null (JPEG base64)}` | `{question, score, strengths[], improvements[], presence\|null, engine: lfm3-vl \| rules}` |

`presence` = `{faceVisible, centered, lookingAtCamera, lighting: GOOD \| DARK \| BACKLIT, tidyBackground}` : cadrage seulement, sans effet
sur `score` (moyenne du modèle et des règles). Ni émotion, ni personnalité, ni apparence. Le son et l'image ne sont jamais conservés, et rien n'est montré au recruteur.

**Simulation adaptative et bilans** (`AI-INT-04`, `FE-INT-08`, préfixe `/api/v1/ai/interview/practice`, CANDIDATE ; l'identité vient de
la passerelle, jamais du corps).

| Endpoint | Réponse |
|---|---|
| `POST /` `{jobId, type?: MIXED \| HR \| TECHNICAL, difficulty?: EASY \| STANDARD \| HARD}` (défaut `MIXED`, `STANDARD`) | `{questions[5]: {category, question, skills[]}}` : le programme. Le client pose la première question ; 422 sans CV analysé |
| `POST /next` `{jobId, type, difficulty, exchanges[≤ 10]: {category, question, skills[], followUp, answer}}` | `{question: {category, question, skills[], followUp}\|null}` ; `null` : entretien fini. 429 au-delà de 20 par minute |
| `POST /reports` `{jobId, type, difficulty, mode: VIDEO \| WRITTEN, save, exchanges[1..10]: … + {score, strengths[], improvements[], seconds\|null, presence\|null}}` | `PracticeReport` ; `id: null` si `save` est faux |
| `GET /reports`, `GET /reports/{id}`, `DELETE /reports/{id}` | résumés du plus récent au plus ancien ; bilan (404 s'il est à un autre candidat) ; 204, idempotent |

- **Offre d'un autre site** : `external: true` avec un `jobId` de candidature suivie (§7.20), sur chaque `POST`, vidéo comprise. Les questions viennent
  du titre, du texte et des compétences de cette offre ; le bilan garde `external`.
- **Question suivante** : 1, 3 ou 5 relances au plus selon la difficulté, et deux d'affilée seulement en `HARD`. Les règles décident s'il
  faut relancer et sur quoi. Un modèle (le local, sinon OpenRouter si `AI_ENGINE=llm`) formule la relance ou choisit, mot pour mot, un passage
  à rappeler avant la question suivante. Une relance déjà posée, sans lien avec la réponse, sur la vie privée, ou citant une technologie ou un
  chiffre dont le candidat n'a pas parlé est remplacée par celle des règles.
- **`PracticeReport`** : l'envoi, plus `{id, jobTitle, createdAt, score, previousScore\|null, criteria[]: {criterion, met, total, previousMet\|null,
  previousTotal\|null}, priorities[≤ 3]: {criterion, exchange (rang de la question à refaire), recurring}, skillsToReview[]}`. `criterion` :
  `RELEVANCE`, `EXAMPLE`, `RESULT`, `OWNERSHIP`, `SKILLS`, `DEVELOPMENT`, comptés par règles et par question (relances comprises) pour rester
  comparables. `previous*` : dernier bilan enregistré de même type et de même difficulté.
- **Confidentialité** : un bilan n'est enregistré que si le candidat le demande (`save`), avec le texte de ses réponses. Lui seul le lit et le
  supprime ; il figure dans son export et part avec son compte. Les 50 derniers sont gardés.

### 7.12 API publique et webhooks (toutes les offres)

`GET /api/public/v1/jobs` et `GET /api/public/v1/applications`, avec une clé d'API d'entreprise, 100 requêtes par minute et par
entreprise. En-tête, champs, événements et vérification de la signature HMAC : [public-api.yaml](../frontend/public/public-api.yaml).

### 7.13 Interface transverse (`FE-UI-01`, `FE-UI-03`, `FE-UI-04`)

- **Anglais et arabe** : `frontend/src/i18n`. Les écrans restent écrits en français ; `jsx-runtime.ts` (branché dans `vite.config.ts`)
  remplace chaque texte affiché par celui de `en.ts` ou de `ar.ts`, et garde le français quand il manque. Un texte ajouté à un écran doit être
  ajouté aux deux : `i18n.test.ts` liste les oublis. Les messages venant du backend et les e-mails restent en français.
  `translate="no"` sur un élément protège un texte saisi par un utilisateur qui serait pris pour un libellé.
- **Arabe** : la page passe de droite à gauche (`dir="rtl"`). Le CSS n'emploie donc que des propriétés logiques (`margin-inline-start`,
  `inset-inline-end`…), et une flèche dessinée porte la classe `flip-rtl`. Un mot compté a quatre formes, séparées par `|` : 1, 2, 3 à 10, au-delà.
- **Application installable** : `public/manifest.json`, `public/sw.js`, `public/offline.html`. Aucune réponse d'API n'est mise en cache.
- **Accessibilité** : [qa/AUDIT_ACCESSIBILITE.md](../qa/AUDIT_ACCESSIBILITE.md), qui dit aussi ce qui reste à vérifier.

### 7.14 Pipeline de recrutement flexible (`BE-PIPE-01` à `BE-PIPE-05`)

Un pipeline se compose de 1 à 10 étapes, examen (`IN_REVIEW`) puis entretiens (`INTERVIEW`), au moins une de chaque. `RECEIVED`, `ACCEPTED`
et `REJECTED` restent fixes. Une offre suit son propre pipeline, sinon celui de l'entreprise, sinon les deux étapes standard.

| Méthode et chemin | Rôle | Comportement |
|---|---|---|
| `GET /api/v1/applications/pipelines/default` | RECRUITER | pipeline de son entreprise |
| `PUT /api/v1/applications/pipelines/default` | RECRUITER propriétaire de l'entreprise | remplace le pipeline par défaut ; autre membre → 403 |
| `GET /api/v1/applications/pipelines/jobs/{jobId}` | RECRUITER membre / ADMIN | pipeline suivi par l'offre |
| `PUT /api/v1/applications/pipelines/jobs/{jobId}` | RECRUITER membre | donne à l'offre son propre pipeline |
| `DELETE /api/v1/applications/pipelines/jobs/{jobId}` | RECRUITER membre | l'offre suit de nouveau celui de l'entreprise, renvoyé |
| `POST /api/v1/applications/bulk/moves` | RECRUITER membre | `{applicationIds (1..100), status \| stageId, message?, rejectionReason?}` → `{updated: Application[], failed: [{applicationId, error}]}` |
| `POST /internal/v1/applications/test-passed` | SERVICE | `{candidateId, jobId}` → 204, envoyé par job-service quand un test technique est réussi |

- Réponse : `{companyId, jobId|null, source: JOB|COMPANY|STANDARD, stages: [{id, name, phase, criteria[], interviewers[]}], rules: [{trigger, targetStageId, message|null}]}`.
- Corps de `PUT` : `{stages: [{id?, name (≤ 60), phase, criteria? (≤ 8), interviewers? (≤ 10 membres)}], rules: [{trigger, targetStage, message?}]}` ;
  `targetStage` est la position de l'étape dans `stages`, à partir de 0. Renvoyer l'`id` d'une étape la garde avec ses candidats.
- Supprimer une étape où se trouvent des candidats, ou en changer le type → **409**.
- `PATCH /api/v1/applications/{id}/status` accepte `stageId`, seul ou avec le `status` de l'étape. Le déplacement est libre au sein d'un même statut.
- **Tours d'entretiens (`BE-PIPE-03`)** : passer d'une étape d'entretien à une autre archive l'entretien passé dans `pastInterviews` et ouvre
  le tour suivant ; un entretien encore à venir → 409, il faut d'abord l'annuler. Chaque tour a ses évaluations :
  `GET /applications/{id}/evaluations?round=N` (tour en cours par défaut) ; un critère dont `current` est faux ne se note plus.
- **Règles (`BE-PIPE-04`)** : `SCREENING_PASSED` (réponses de présélection attendues) et `TEST_PASSED`. Une règle ne fait qu'avancer vers
  une étape ; elle ne refuse ni n'accepte jamais. Aucune règle ne dépend du score de l'IA. `changedBy` est alors null dans l'historique.
- Dans les messages des règles et des actions groupées, `{prenom}` et `{offre}` sont remplacés ; le prénom est omis tant que la candidature est anonyme.
- Le nom des étapes ne quitte pas l'entreprise : le candidat ne voit ni `stageId`, ni `stageName`, ni un déplacement sans message au sein d'un statut.
- Une candidature anonyme refusée avant tout entretien reste anonyme.
- Notification `STAGE_ENTERED` aux intervenants de l'étape ; audit `PIPELINE_UPDATED`, `APPLICATION_STAGE_CHANGED`, `APPLICATION_MOVED_BY_RULE`.

### 7.15 Sites carrières et diffusion des offres (`BE-JOB-25`, `BE-COMP-17`, `BE-APP-11`, `FE-JOB-25`, `FE-COMP-17`)

**Lectures publiques**, sans jeton (`security.public-reads` du gateway) :

| Méthode et chemin | Réponse |
|---|---|
| `GET /api/v1/jobs`, `GET /api/v1/jobs/facets` | recherche de §2 : offres `PUBLISHED` seulement ; `companyId=me` → 401 |
| `GET /api/v1/jobs/{id}/page-head` | fragment HTML : titre, description, aperçu de partage et balisage `JobPosting` lu par Google ; 200 avec `noindex` et sans balisage si l'offre n'est pas en ligne |
| `GET /api/v1/jobs/{id}/page-content` | fragment HTML : texte de l'offre |
| `GET /api/v1/jobs/feed.xml?companyId=` | flux XML des offres, format Indeed ; toutes les entreprises sans `companyId` |
| `GET /api/v1/jobs/sitemap.xml`, `GET /api/v1/jobs/robots.txt` | plan du site et règles des moteurs de recherche |
| `GET /api/v1/users/companies/by-slug/{slug}` | `CompanyPublic` ou 404 |
| `GET /api/v1/users/companies/by-slug/{slug}/head` | fragment HTML du site carrières |

`slug` (`CompanyPublic`) : adresse du site carrières, 3 à 40 lettres minuscules sans accent, chiffres ou tirets. Tirée du nom à la création,
modifiable par `PATCH /users/companies/{id}` : 400 si elle est invalide, **409** si elle est prise. L'ancienne adresse n'est pas redirigée.

**Candidature avant vérification de l'e-mail** :

| Méthode et chemin | Rôle | Comportement |
|---|---|---|
| `POST /api/v1/applications/pending` | CANDIDATE non vérifié | corps et contrôles de `POST /applications` → 202 `{jobId, createdAt}` ; remplace la demande en attente pour la même offre ; **409** si l'e-mail est vérifié |
| `GET /api/v1/applications/pending` | CANDIDATE | `[{jobId, createdAt}]` |
| `POST /internal/v1/candidates/{id}/pending-applications/submission` | SERVICE | 204 ; appelé par auth-service à la vérification de l'e-mail |

Le recruteur ne voit rien avant la vérification. À la vérification, chaque demande devient une candidature. Une demande refusée entre-temps (offre
clôturée, par exemple) est retirée et le candidat est notifié. En cas de panne, la demande reste et repart quand le candidat ouvre ses candidatures.
Les demandes en attente figurent dans l'export du candidat et sont effacées avec son compte.

**Pages.** `/jobs` (portail d'offres), `/careers/:slug` (site carrières), `/jobs/:jobId/apply` (candidature courte), `/embed/:slug` (liste intégrée
par `public/widget.js`, seule page que d'autres sites peuvent afficher dans un cadre). nginx insère les fragments HTML dans `index.html` (SSI) et sert
`/sitemap.xml`, `/robots.txt`, `/feeds/jobs.xml` et `/feeds/{companyId}.xml`. Avec `npm run dev`, sans nginx, ces adresses n'existent pas.

```html
<script src="https://<domaine>/widget.js" data-company="<slug>" async></script>
```

### 7.16 Centre d'équité de l'IA — application-service (`BE-FAIR-01` à `03`, `FE-FAIR-01` à `03`)

| Méthode et chemin | Rôle | Corps / réponse |
|---|---|---|
| `GET /api/v1/applications/fairness?jobId=&from=&to=` | RECRUITER (son entreprise), ADMIN (toutes) | rapport ci-dessous ; `from`/`to` : jours inclus de dépôt ; 403 sans entreprise, 503 si user-service ne répond pas |
| `POST /api/v1/applications/{id}/human-review` | CANDIDATE propriétaire | `{reason?(≤1000)}` → 201 `{id, applicationId, reason, requestedAt, answeredAt, outcome, message}` ; **409** sans score ni refus, candidature acceptée ou retirée, demande en attente, ou déjà traitée (sauf nouveau refus depuis) |
| `GET /api/v1/applications/human-reviews/me` | CANDIDATE | ses demandes, la plus récente d'abord, sans l'identité du recruteur |
| `GET /api/v1/applications/human-reviews?jobId=` | RECRUITER | demandes de son entreprise, en attente d'abord ; ajoute `jobId, candidateId, anonymous, applicationStatus, score, decidedBy, answeredBy` |
| `PATCH /api/v1/applications/human-reviews/{id}` | RECRUITER de l'entreprise | `{outcome: CONFIRMED\|SCORE_SET_ASIDE\|REOPENED, message(req ≤2000)}` ; 409 si déjà traitée ou retirée |

Rapport : `{applications, scored, averageScore|null, minGroupSize, dimensions: [{key: EDUCATION|LOCATION|EXPERIENCE, usedByScore,
groups: [{key, applications, candidates, averageScore|null, interviewRate|null, acceptanceRate|null}], hiddenApplications, unknownApplications,
gaps: [{measure: SCORE|INTERVIEW|ACCEPTANCE, group, value, reference, referenceValue, level: ALERT|WATCH}]}], engines: [{engine|null, model|null,
scores, averageScore, firstAt|null, lastAt|null}], humanReviews: {pending, answered, changed, averageAnswerDays|null}}`.

- Candidatures retirées exclues. Un groupe de moins de 5 candidats n'est pas montré (compté dans `hiddenApplications`), une mesure qui repose
  sur moins de 5 candidats vaut `null`.
- Écart signalé : taux inférieur à 80 % de celui du meilleur groupe (règle des quatre cinquièmes), ou score moyen inférieur d'au moins 10 points.
  `ALERT` si les deux groupes ont au moins 20 candidats et que la différence est significative à 5 %, sinon `WATCH`.
- Le genre et l'origine ne sont ni collectés ni déduits. Un écart n'est pas une preuve de discrimination.
- `REOPENED` : seulement sur une candidature `REJECTED`, qui repasse `IN_REVIEW` (seule sortie de `REJECTED`), avec le webhook et l'audit d'un
  changement de statut. `SCORE_SET_ASIDE` signale le score comme écarté dans le classement, sans le modifier.
- Les recruteurs sont notifiés de la demande, le candidat de la réponse (application et e-mail). Audit : `HUMAN_REVIEW_REQUESTED`, `HUMAN_REVIEW_ANSWERED`.

### 7.17 Propositions d'embauche, signature et arrivée — application-service (`BE-OFFER-01` à `04`, `FE-OFFER-01` à `03`)

Une *proposition d'embauche* est la lettre envoyée au candidat ; à ne pas confondre avec l'offre d'emploi (`Job`).
Préfixe : `/api/v1/applications`. RECRUITER : membre de l'entreprise de la candidature, sinon 403.

| Méthode et chemin | Rôle | Corps / réponse |
|---|---|---|
| `GET/POST /offer-templates`, `PUT/DELETE /offer-templates/{id}` | RECRUITER | `{name(≤100), content(≤20000)}` → `{id, name, content, updatedAt}` ; 30 par entreprise au plus (409) |
| `GET /offer-letters?applicationId=` | RECRUITER | lettres de l'entreprise, la dernière modifiée d'abord |
| `POST /offer-letters` | RECRUITER | `{applicationId, terms, content}` → 201 brouillon ; **409** si la candidature n'est pas `ACCEPTED` ou si une proposition est en cours |
| `PUT /offer-letters/{id}` | RECRUITER | `{terms, content}` → `DRAFT`, `revision + 1` ; 409 une fois acceptée ou terminée |
| `DELETE /offer-letters/{id}` | RECRUITER | 204 ; 409 si le candidat l'a déjà reçue |
| `POST /offer-letters/{id}/submission` | RECRUITER | `{revision}` → `SENT` pour un propriétaire, `PENDING_APPROVAL` pour un membre |
| `POST /offer-letters/{id}/approval` | RECRUITER propriétaire | `{revision, approved, message}` → `SENT`, ou `DRAFT` (`message` obligatoire) |
| `POST /offer-letters/{id}/reply` | RECRUITER | `{message}` → `SENT` : l'entreprise maintient ses conditions pendant une négociation |
| `POST /offer-letters/{id}/withdrawal` | RECRUITER | `{message}` → `WITHDRAWN`, possible jusqu'à la signature |
| `GET /offer-letters/me` | CANDIDATE | lettres reçues : `{id, applicationId, jobId, status, expired, revision, terms, text, sentAt, companyName, signatory, history, signedAt, signerName, documentHash}` |
| `POST /offer-letters/{id}/acceptance` | CANDIDATE | `{revision}` → `ACCEPTED` ; 409 après la date limite |
| `POST /offer-letters/{id}/negotiation` | CANDIDATE | `{revision, message, salary?, startDate?}` → `NEGOTIATING` |
| `POST /offer-letters/{id}/refusal` | CANDIDATE | `{message?}` → `DECLINED`, possible jusqu'à la signature |
| `POST /offer-letters/{id}/signature` | CANDIDATE | `{revision, fullName, consent: true}` → `SIGNED` |
| `GET /offer-letters/{id}/pdf` | CANDIDATE, RECRUITER | PDF signé, ou copie marquée « Copie non signée » |
| `GET/PUT /onboarding-template` | RECRUITER (PUT : propriétaire) | `{items: [{kind: DOCUMENT\|TASK, title, description?, forCandidate, assigneeId?, dueDays(-90..180)}]}` (40 au plus) ; GET et réponse : le tableau |
| `GET /onboardings?applicationId=`, `GET /onboardings/me` | RECRUITER, CANDIDATE | `{id, applicationId, jobId, candidateId, responsibleId, jobTitle, startDate, canReadDocuments, items}` ; le candidat ne voit que ses éléments |
| `POST /onboardings/{id}/items` | RECRUITER | `{kind, title, description?, forCandidate, assigneeId?, dueOn}` → 201 |
| `PATCH /onboarding-items/{id}` | RECRUITER (tâches de l'équipe), CANDIDATE (les siennes) | `{done}` |
| `DELETE /onboarding-items/{id}` | RECRUITER | 204, supprime aussi le document |
| `POST /onboarding-items/{id}/file` | CANDIDATE | multipart `file` : PDF, JPG ou PNG, 5 Mo au plus (type vérifié sur le contenu) |
| `GET /onboarding-items/{id}/file` | CANDIDATE, responsable de l'arrivée, propriétaires | le fichier déchiffré |
| `POST /onboarding-items/{id}/review` | responsable de l'arrivée, propriétaires | `{accepted, comment}` ; refusé : `comment` obligatoire, fichier supprimé |

`terms` : `{jobTitle, contractType: CDI|CDD|STAGE|ALTERNANCE|FREELANCE, salary (TND brut par mois), startDate, endDate|null (obligatoire en CDD),
trialMonths|null, location, benefits|null, answerBy}`. Champs d'une lettre : `{candidat} {entreprise} {poste} {contrat} {salaire} {debut} {fin} {essai}
{lieu} {avantages} {reponse}` ; un champ inconnu ou non renseigné, ou un caractère hors alphabet latin (que le PDF ne sait pas écrire), empêche l'envoi (400).

- Le candidat ne voit que la dernière version envoyée, figée à l'envoi. Pendant que l'entreprise en prépare une autre, il lit `status: REVISING` et ne
  peut plus l'accepter. L'historique qu'il reçoit exclut les étapes internes et l'identité des recruteurs.
- `revision` : version lue par la personne ; 409 si la lettre a changé entre-temps. Une version n'est ni validée, ni acceptée, ni signée à la place d'une autre.
- La signature est une **signature électronique simple** : compte connecté, nom saisi, consentement, date et empreinte SHA-256 du texte, repris sur la page de
  preuve du PDF (`documentHash` : empreinte du PDF). Ce n'est ni une signature qualifiée ni un certificat : **la valeur juridique est à vérifier avant tout
  contrat réel**.
- Le PDF signé et les documents reçus sont chiffrés en base (AES-256-GCM, `CV_ENCRYPTION_KEY`). Les consultations d'un document par l'entreprise sont auditées.
- La signature ouvre la liste d'arrivée : celle de l'entreprise, ou une liste standard. Une tâche sans personne désignée revient à l'auteur de la proposition.
- Le statut de la candidature ne change pas (`ACCEPTED`). Lettres, documents et listes sont exportés et supprimés avec les données du candidat : l'entreprise
  télécharge et archive la lettre signée.

### 7.18 Premier entretien mené par l'IA — application-service, ai-service (`BE-AIINT-01` à `05`, `AI-INT-05`, `FE-AIINT-01` à `03`)

Un entretien annoncé, que l'entreprise attache à une offre. Le candidat répond quand il veut, avec l'IA ou sur un formulaire sans IA ; un recruteur lit et décide.
À ne pas confondre avec la simulation (§7.11), que l'entreprise ne voit jamais. Préfixe : `/api/v1/applications/ai-interviews`.
RECRUITER : membre de l'entreprise de l'offre, sinon 403.

| Méthode et chemin | Rôle | Corps / réponse |
|---|---|---|
| `GET /jobs/{jobId}/announcement` | public | `{enabled, questions, daysToAnswer, retentionDays}` : le nombre de questions, jamais leur texte |
| `GET/PUT /jobs/{jobId}/setup` | RECRUITER | `{enabled, autoInvite, questions: [{criterion(≤60), text(≤500)}] (1 à 8, un critère différent chacune), followUps(0..2), daysToAnswer(2..30), retentionDays(30..365)}` ; réponse : plus `jobId` et `saved` (`false` : questions proposées) |
| `POST /jobs/{jobId}/invitations` | RECRUITER | `{applicationIds(≤100)}` → `{invited: [résumé], failed: [{applicationId, error}]}` ; 409 si l'entretien n'est pas activé. Réinviter après le délai garde les réponses |
| `GET /jobs/{jobId}` | RECRUITER | résumés : `{applicationId, status, mode, expired, expiresAt, completedAt, reviewed}` |
| `GET /{applicationId}` | RECRUITER | `{…, questions, exchanges, notes, notesPending, review}` ; `exchanges` est vide tant que l'entretien n'est pas terminé |
| `PUT /{applicationId}/review` | RECRUITER | `{ratings: {critère: 1..5} (tous les critères), comment(≤2000)}` |
| `GET /{applicationId}/recordings/{step}` | CANDIDATE, RECRUITER | le son déchiffré ; 403 pour l'entreprise avant la fin de l'entretien ou tant que l'identité est masquée |
| `GET /me`, `GET /me/{applicationId}` | CANDIDATE | `{status, mode, open, expired, expiresAt, questions, current, form, exchanges, notes, consentAt, withoutAiOnly, deleteAfter, …}` ; jamais l'avis de l'entreprise |
| `POST /me/{applicationId}/start` | CANDIDATE | `{mode: AI\|WITHOUT_AI, consent, voice}` ; 400 pour `AI` sans `consent: true` |
| `POST /me/{applicationId}/answers` | CANDIDATE | multipart `step`, `answer` (≤ 3000), `audio` facultatif (3 Mo au plus, 403 sans accord pour la voix) ; 409 si `step` n'est plus le bon |
| `POST /me/{applicationId}/form` | CANDIDATE | `{answers: [une par question]}` : termine l'entretien sans IA |
| `DELETE /me/{applicationId}/consent` | CANDIDATE | efface réponses, enregistrements et notes ; seul le formulaire sans IA reste proposé |

`status` : `INVITED | IN_PROGRESS | COMPLETED | ERASED`. `notes` : `{criteria: [{criterion, level: SOLID|PARTIAL|WEAK|TO_CHECK|NONE, evidence: [{quote, shows}], missing}], engine, preparedAt}`.

- Mêmes questions, même ordre pour tous. L'invitation garde les réglages du moment : un changement ne vaut que pour les invitations suivantes.
- L'IA relance sur une réponse incomplète et cite des passages mot pour mot. Le niveau suit des règles fixes. Ni score global, ni recommandation, ni changement de
  statut. Voix, émotion, personnalité et apparence ne sont jamais évaluées. Seul le modèle local de la plateforme est utilisé, jamais un service extérieur.
- Son seulement, jamais de vidéo, et seulement avec un accord séparé. Sans transcription installée (`docker-compose.interview-ai.yml`), le candidat répond par écrit.
  Les enregistrements sont chiffrés en base (AES-256-GCM, `CV_ENCRYPTION_KEY`).
- Tout est effacé `retentionDays` jours après la fin (ou après la date limite), et avec les données du candidat ; ses réponses et les notes figurent dans son export.
- ai-service : `POST /api/v1/ai/interview/first/follow-up` et `/notes`, appelés par application-service. Le gateway ne les expose pas.

### 7.19 Copilote des recruteurs et recherche par le sens — ai-service, user-service, application-service (`AI-COPILOT-01`, `AI-SEARCH-01`, `FE-COPILOT-01`)

| Méthode et chemin | Rôle | Corps / réponse |
|---|---|---|
| `GET /api/v1/ai/copilot/status` | RECRUITER | `{engine: "llm"\|"rules", limitation: RULES_ENGINE\|NO_KEY\|null}` |
| `POST /api/v1/ai/copilot/chat` | RECRUITER | `{message(≤1000), jobId?, history: [{role: user\|assistant, text}] (10 au plus), known: [Source] (200 au plus)}` → `CopilotAnswer` ; 429 au-delà de 20 messages par minute, 403 sans entreprise, 503 si les offres ne se lisent pas |
| `GET /api/v1/applications/past-finalists?jobId=` | RECRUITER de l'entreprise de l'offre | candidatures refusées après un entretien sur une autre offre de l'entreprise, plus récentes d'abord (500 au plus) ; sans les personnes recrutées depuis ni celles qui ont déjà postulé à l'offre |
| `GET /api/v1/users/candidates/search?q=` | RECRUITER, ADMIN | profils les plus proches de la description d'abord, avec les autres filtres ; `match: {score, reason}` dit pourquoi ; 503 si ai-service ne répond pas |
| `POST /api/v1/ai/talent-search/rank` | interne (user-service) | `{query, candidateIds (≤5000), limit (≤100)}` → `{engine: "semantic"\|"words", results: [{candidateId, score, reason}]}` |

`CopilotAnswer` = `{reply, sources: [Source], actions: [Action], engine, limitation: RULES_ENGINE|NO_KEY|LLM_FAILED|null, unverifiedNumbers: [string]}`.
`Source` = `{ref, kind: OFFER|APPLICATION|TALENT, label, detail, evidence[], jobId, applicationId, candidateId, firstName, anonymous}`. `reply` cite une source par sa
référence, `[C-1a2b3c4d]`, que l'interface remplace par `label`.
`Action` = `{type: REJECT|MESSAGE|MOVE|INVITE, jobId, jobTitle, recipients: [Source], message, rejectionReason, status, stageId, stageName}`.

- **Le copilote ne modifie rien.** ai-service lit les données avec l'identité signée du recruteur (`X-Auth-*`) : chaque service applique ses droits et son audit.
  Une action est une proposition ; après confirmation, l'interface appelle les endpoints habituels (`/applications/bulk/moves`, messages, invitations).
- **Recrutement anonyme** : une identité masquée s'appelle « Candidat n°X », comme sur la page de classement. Elle n'est pas trouvée par son nom, et ses employeurs et écoles ne sont pas lus.
- **Ce que reçoit le LLM** : références, scores, résultats de tests, étapes et CV analysés (sans nom, photo ni coordonnées), et ce que le recruteur écrit. Les fournisseurs
  qui conservent les données sont exclus (`data_collection: deny`). Les réponses au premier entretien ne sont jamais lues.
- `unverifiedNumbers` : nombres de la réponse absents des données lues. Une référence inconnue est retirée de la réponse.
- Un tri selon l'âge, le genre, l'origine, la santé ou un autre critère protégé est refusé. Un score écarté par une revue humaine (§7.16) ne sert pas au classement.
- **Sans LLM** (`AI_ENGINE=rules`, ou pas de clé), des règles reconnaissent : classer une offre, anciens finalistes, recherche dans la CVthèque, refus après un test échoué,
  invitation, point sur les offres. Si le LLM échoue, les mêmes règles répondent (`LLM_FAILED`).
- **Recherche par le sens** : vecteurs calculés par `OPENROUTER_EMBEDDING_MODEL`, gardés dans `ai_db.cv_embeddings` et effacés avec les données du candidat. Sans clé : mots,
  synonymes du catalogue de compétences et métiers voisins. `score` compare les profils d'une même recherche ; ce n'est pas un score de compatibilité.

### 7.20 Suivi des candidatures faites sur d'autres sites — application-service, ai-service (`BE-TRACK-01` à `09`, `AI-TRACK-01` à `08`, `FE-TRACK-01` à `14`)

Réservé au candidat (CANDIDATE) ; l'offre d'un autre candidat répond 404. Aucun recruteur ni administrateur ne lit ces données.

| Méthode et chemin | Corps / réponse |
|---|---|
| `POST /api/v1/ai/external-jobs/read` | `{url?, text?}` → `{title, company, location, contractType, workMode, salary, source, url, description, skills[], deadline, warnings[], engine}`, `null` pour ce qui n'est pas dans l'offre. Rien n'est enregistré. 422 si la page ne se lit pas (le texte est à coller), 429 au-delà de 20 par minute |
| `GET /api/v1/applications/tracked` | `[TrackedSummary]`, la plus récente d'abord |
| `POST /api/v1/applications/tracked` | `TrackedRequest` → 201 `Tracked` ; 500 offres au plus |
| `GET`, `PUT`, `DELETE /api/v1/applications/tracked/{id}` | `Tracked` ; `PUT` prend `TrackedRequest` et ignore `status` |
| `PATCH /api/v1/applications/tracked/{id}/status` | `{status}` → `Tracked` |
| `POST …/{id}/notes`, `PUT` et `DELETE …/{id}/notes/{noteId}` | `{text (≤ 5000)}` → `Tracked` ; 100 notes au plus |
| `POST …/{id}/events`, `PUT` et `DELETE …/{id}/events/{eventId}` | `{type: INTERVIEW\|FOLLOW_UP\|OTHER, title, startsAt, durationMinutes (5 à 1440), location?, remindBefore? (minutes, 0 à 10080)}` → `Tracked` ; 50 dates au plus |
| `PUT /api/v1/applications/tracked/{id}/cover-letter` | `{text (≤ 5000)}` → `Tracked` ; un texte vide efface la lettre |
| `POST /api/v1/ai/external-jobs/{id}/match` | `{match: MatchScore, missingSkills[]}` : CV du candidat face à l'offre. 422 sans CV. Rien n'est enregistré |
| `POST /api/v1/ai/external-jobs/{id}/cover-letter` | `{letter, matchedSkills[], engine}` : brouillon à relire. 422 sans CV. Rien n'est enregistré |
| `PUT /api/v1/applications/tracked/{id}/cv` | `{template: classique\|moderne\|compact, headline?, about?, skills[≤ 100]}` → `Tracked` (`adaptedCv`) |
| `PUT /api/v1/applications/tracked/{id}/offer` | `{monthlySalary?, yearlyBonus?, remoteDays?, commuteMinutes?, leaveDays?, startOn?, answerBy?, benefits?}` → `Tracked` (`receivedOffer`) ; tout vide : efface l'offre reçue. Montants nets, en dinars ; trajet : aller |
| `POST …/{id}/contacts`, `PUT` et `DELETE …/{id}/contacts/{contactId}` | `{name, role?, email?, phone?}` → `Tracked` ; 20 contacts au plus |
| `POST …/{id}/documents` | multipart `type` (`CV`, `COVER_LETTER`, `OTHER`) et `file` (PDF, JPEG ou PNG reconnu à son contenu, 5 Mo) → 201 `Tracked` ; 20 documents par offre, 100 fichiers par candidat |
| `POST …/{id}/documents/letter` | copie de la lettre enregistrée → 201 `Tracked` ; 409 sans lettre |
| `GET`, `DELETE …/{id}/documents/{documentId}` | le fichier ; `Tracked` après suppression |
| `POST /api/v1/ai/external-jobs/{id}/cv` | `{headline, about, skills[], missingSkills[], engine}` : CV adapté, à relire. 422 sans CV, 404 sans profil |
| `POST /api/v1/users/candidates/me/resume.pdf` | `{template, headline?, about?, skills[]}` → PDF (`BE-USER-16`) ; une compétence absente du profil n'est pas écrite |
| `POST /api/v1/ai/external-jobs/{id}/message` | `{kind: FOLLOW_UP\|THANK_YOU\|NEGOTIATE\|ACCEPT\|DECLINE, contactId?}` → `{subject, body, engine}` |
| `POST /api/v1/ai/external-jobs/{id}/warnings` | `[{code, title, advice, quote}]` ; `code` : `PAYMENT`, `PERSONAL_DATA`, `EASY_MONEY`, `PYRAMID`, `CONTACT`, `SALARY` |
| `POST /api/v1/ai/external-jobs/{id}/negotiation` | `{arguments[]}` ; 422 sans offre reçue |

`TrackedRequest` = `{title, company?, location?, contractType?, workMode?, salary?, source?, url? (http ou https), description? (≤ 20 000), skills[≤ 50], deadline?, appliedOn?, status?}`.
`Tracked` = la demande, plus `{id, statusHistory[]: {status, changedAt}, notes[], events[], coverLetter, adaptedCv, receivedOffer, contacts[],
documents[]: {id, type, name, contentType, text, addedAt}, createdAt, updatedAt}`. `TrackedSummary` : sans `description`, `skills`, `coverLetter`,
`adaptedCv`, `contacts`, `documents` ni le texte des notes (`notesCount`).
`status` : `TO_APPLY`, `APPLIED`, `INTERVIEW`, `OFFER`, `ACCEPTED`, `REJECTED`, `WITHDRAWN`, dans l'ordre que veut le candidat. `appliedOn` vaut aujourd'hui
quand la candidature part sans date.

- **Lecture d'un lien** : seulement une adresse publique, en 80 ou 443, vérifiée à chaque redirection ; 3 Mo et 10 s au plus. La page est lue sans compte : un site
  qui demande une connexion (LinkedIn, par exemple) n'est pas contourné, le candidat colle le texte. Les données `JobPosting` de la page passent avant le reste.
- **Moteur** : `rules`, ou `llm` avec `AI_ENGINE=llm` et une clé ; ce que le LLM ajoute sans que l'offre le dise est retiré.
- **Calendrier** : dates du candidat, dates limites des offres `TO_APPLY`, et entretiens confirmés sur la plateforme (`/applications/me`).
- **Rappels** : notification `TRACKED_REMINDER` et e-mail, `remindBefore` minutes avant la date, ou la veille à 9 h (Tunis) de la date limite d'une offre
  `TO_APPLY` ou de la réponse à une offre `OFFER` (`answerBy`). Aucun pour une offre `REJECTED` ou `WITHDRAWN`. Un rappel part une fois au plus ; un rappel dont l'heure est passée à l'enregistrement ne part pas.
- **Statistiques** : calculées dans la page à partir de `statusHistory`. Un statut remplacé en moins de quelques minutes est tenu pour une erreur de clic.
- **Extension de navigateur** (`frontend/extension`, Chrome et Edge, servie en `/smartrecruit-extension.zip`) : au clic, lit la page ouverte et ouvre
  `/candidate/tracker/new#offre={url, text}` ; ce qui suit `#` ne passe par aucun serveur. Droits : `activeTab`, `scripting`, `storage`.
- **CV adapté** : l'IA propose le titre, le profil et l'ordre des compétences. Expériences, formation et langues viennent toujours du profil.
- **Messages** : tirés du suivi (contact, dates, notes). Rien n'est envoyé : le candidat ouvre le message dans sa messagerie.
- **Alertes** : des règles, avec le passage qui les explique. Elles invitent à vérifier ; une liste vide ne garantit pas l'offre.
- **Négociation** : autres offres reçues, CV, salaires des offres comparables de la plateforme (bruts), télétravail et trajet. Aucun LLM.
- **Documents** : chiffrés au repos avec `CV_ENCRYPTION_KEY`, comme ceux de l'embauche.
- **Simulation d'entretien** : `external: true` (§7, simulation adaptative).
- Exporté et supprimé avec les données du candidat.

### 7.21 Statistiques dans le temps et origine des candidatures — application-service, dashboard-service (`BE-DASH-06`, `FE-DASH-05`)

| Méthode et chemin | Rôle | Réponse |
|---|---|---|
| `GET /api/v1/dashboard/stats/company/{id}/trends?from&to` | RECRUITER membre, ADMIN | `Trends` de l'entreprise |
| `GET /api/v1/dashboard/stats/global/trends?from&to` | ADMIN | `Trends` de la plateforme |
| `GET /internal/v1/applications/trends?companyId&from&to` | SERVICE | source des deux précédents |

`Trends` = `{from, to, unit: DAY|WEEK|MONTH, received, previousReceived, points[]: {start, received}, steps[]: {status, averageDays|null, left},
sources[]: {source|null, received, interviews, hired, averageScore|null}}`.

- **Période** : jours inclus, UTC. Sans `from`, les 12 derniers mois ; 5 ans au plus. `unit` : jour jusqu'à 14 jours, semaine jusqu'à 184, mois au-delà.
  Les candidatures retirées ne comptent pas. `previousReceived` : la période de même durée juste avant.
- **Étapes** : durée moyenne dans `RECEIVED`, `IN_REVIEW` et `INTERVIEW` des candidatures qui en sont sorties (`left`).
- **Origine** : `POST /applications` et `/applications/pending` acceptent `source` (`PLATFORM` par défaut, `CAREER_SITE`, `WIDGET`, `JOB_FEED`, `JOB_ALERT`,
  `INVITATION`, `SHARED_LINK`). `REFERRAL` n'est jamais pris de la demande : le service le pose quand l'adresse est cooptée (`BE-APP-10`).
  `null` : candidature d'avant la migration V10. L'origine n'apparaît que dans ces totaux, pas sur la candidature.
- **Page** : `?src=careers|widget|feed|alert|invitation|share` dans l'adresse de l'offre, gardé dans l'onglet jusqu'à l'envoi.

### 7.22 Parcours de carrière — ai-service (`AI-CAREER-01`, `FE-CAREER-01`)

Préfixe `/api/v1/ai/career-path`, CANDIDATE seulement ; l'identité vient de la passerelle. Rien n'est montré au recruteur.

| Méthode et chemin | Réponse |
|---|---|
| `GET /` | `{path: CareerPath\|null}` |
| `GET /targets` | `[{title, offers, match}]` : 8 métiers au plus, les plus proches du CV ; vide sans CV analysé |
| `PUT /` `{title}` | `CareerPath` ; 404 si aucune offre n'a tous les mots de l'intitulé. Rejoué, relit les offres et garde les étapes faites |
| `PUT /steps` `{skill, step: 0..2, done}` | `CareerPath` ; 404 si la compétence n'est pas dans le parcours |
| `DELETE /` | 204, idempotent |

`CareerPath` = `{title, offers, readiness, updatedAt, skills[≤ 12]: {name, offers, priority, inCv, steps[3], done[3]}}`.

- **Sans LLM** : les 12 compétences les plus demandées par les offres analysées de ce métier (en ligne ou closes). `priority` : `HIGH` à partir de la moitié
  des offres, `MEDIUM` d'un quart. Le genre et le niveau (« Senior », « Stage »…) sont ignorés dans l'intitulé.
- **`readiness`** (0 à 100) : part des demandes couvertes par le CV, relu à chaque lecture, ou par une compétence dont les trois étapes sont faites.
- Exporté (`careerPath`) et supprimé avec les données du candidat.

### 7.23 Import de CV en masse — ai-service (`AI-IMPORT-01`, `FE-IMPORT-01`)

Préfixe `/api/v1/ai/cv-imports`, RECRUITER seulement. L'entreprise est lue dans user-service avec l'identité signée du recruteur : ses membres partagent les
profils, personne d'autre ne les voit.

| Méthode et chemin | Réponse |
|---|---|
| `POST /` (multipart `file`) | `{outcome, profile}` ; un CV par requête (PDF, DOCX, PNG ou JPEG, 5 Mo). 422 fichier illisible, 409 au-delà de 2 000 CV |
| `GET /?jobId=` | `ImportedProfile[]`, les plus récents d'abord ; avec `jobId`, les plus proches de l'offre d'abord. 403 offre d'une autre entreprise, 409 offre pas encore analysée |
| `PUT /{id}` `{fullName, email, phone}` | `ImportedProfile` : corrige les coordonnées lues dans le CV |
| `DELETE /{id}` | 204, idempotent |

`ImportedProfile` = `{id, fullName, email, phone, fileName, importedAt, headline, sameName, cv: CVParsingResult, score, matchedSkills[], missingSkills[]}`.

- **Doublons** : `outcome` vaut `DUPLICATE` pour un fichier identique (rien ne change), `UPDATED` quand l'adresse e-mail est déjà connue (le nouveau CV remplace
  l'ancien), `CREATED` sinon. `sameName` signale un homonyme, à vérifier par le recruteur.
- **Lecture** : le CV est structuré comme celui d'un candidat (§4.2) ; le nom, l'e-mail et le téléphone sont lus par règles.
- **Classement** : règles du matching (§4.1), sans LLM.
- **Vie privée** : le fichier n'est pas gardé ; le profil est effacé deux ans après l'import. Aucun compte n'est créé : le recruteur écrit depuis sa messagerie, avec le
  lien de l'offre (`?src=invitation`).

### 7.24 Messages au vivier — user-service (`BE-CAMP-01`, `BE-CAMP-02`, `FE-CAMP-01`, `FE-CAMP-02`)

| Méthode et chemin | Rôle | Réponse |
|---|---|---|
| `GET /api/v1/users/talent-campaigns` | RECRUITER | `Campaign[]`, les 100 derniers messages de l'entreprise |
| `POST /api/v1/users/talent-campaigns` `{listId, tag, jobId, subject, message}` | RECRUITER | 201 `{campaign, skipped}` ; 404 liste inconnue, 409 s'il ne reste personne à qui écrire |
| `GET /api/v1/users/talent-campaigns/{id}/recipients` | RECRUITER | `[{id, candidate: CandidateSearchResult\|null, readAt, reply, replyText, repliedAt}]`, les partants d'abord |
| `GET /api/v1/users/candidates/me/company-messages` | CANDIDATE | `[{id, companyId, company, subject, message, jobId, sentAt, readAt, reply, replyText, repliedAt}]` |
| `PUT /api/v1/users/candidates/me/company-messages/{id}/read` | CANDIDATE | 204 |
| `PUT /api/v1/users/candidates/me/company-messages/{id}/reply` `{reply: INTERESTED\|DECLINED, text}` | CANDIDATE | 204 ; la réponse peut être changée |

`Campaign` = `{id, listName, tag, jobId, subject, message, sentAt, recipients, read, interested, declined}`.

- **Personnalisation** : `{prenom}` est remplacé par le prénom du candidat quand il lit le message.
- **Un message par semaine** : un candidat déjà contacté par l'entreprise depuis moins de sept jours est laissé de côté et compté dans `skipped`.
- **Vie privée** : seuls les candidats visibles dans la CVthèque reçoivent le message ; `candidate` devient null dès qu'ils se masquent. Les messages reçus sont exportés
  (`companyMessages`) et effacés avec le compte.
- **Notifications** : `COMPANY_MESSAGE` au candidat, `CAMPAIGN_REPLY` à l'auteur du message quand la réponse change.

### 7.25 Mentorat — application-service (`BE-MENT-01` à `03`, `FE-MENT-01` à `03`)

Un recruteur devient mentor et ouvre des créneaux ; un candidat en réserve un, pour un conseil ou un entretien blanc.

| Méthode et chemin (`/api/v1/mentoring`) | Rôle | Réponse |
|---|---|---|
| `GET /me` | RECRUITER | `{name, company, headline, bio, topics, active, rating, sessions}`, 204 s'il n'est pas mentor |
| `PUT /me` `{headline, bio, topics, active}` | RECRUITER | le même objet ; 403 sans entreprise, 409 sans nom dans son profil |
| `GET /me/sessions` | RECRUITER | `MentorSession[]`, séances et créneaux libres (`kind` null) |
| `POST /me/sessions` `{startsAt: Instant[], durationMinutes}` | RECRUITER | 201 `MentorSession[]` ; 409 si un créneau en chevauche un autre : rien n'est ajouté |
| `DELETE /me/sessions/{id}` | RECRUITER | 204 ; retire un créneau libre, annule une séance réservée |
| `PUT /me/sessions/{id}/feedback` `{feedback}` | RECRUITER | `MentorSession` ; 409 avant la séance |
| `GET /mentors` | CANDIDATE | `[{id, name, companyId, company, headline, bio, topics, rating, sessions, slots}]`, le créneau le plus proche d'abord |
| `GET /bookings` | CANDIDATE | `Booking[]` |
| `PUT /sessions/{id}/booking` `{kind: ADVICE\|MOCK_INTERVIEW, goal}` | CANDIDATE | `Booking` ; 409 si le créneau est pris, si le candidat est déjà occupé ou a trois séances à venir |
| `DELETE /sessions/{id}/booking` | CANDIDATE | 204 ; le créneau redevient libre |
| `PUT /sessions/{id}/rating` `{rating: 1..5, comment}` | CANDIDATE | `Booking` ; 409 avant la séance |
| `GET /sessions/{id}/room` | CANDIDATE, RECRUITER | `{id, kind, otherName, scheduledAt, durationMinutes, opensAt, closesAt, open}` |
| `/sessions/{id}/room/peers[...]` | CANDIDATE, RECRUITER | les mêmes appels que la salle d'un entretien (§7.3) |

- **Vie privée** : le mentor voit le nom du candidat et ce qu'il attend de la séance, ni son profil ni son CV. Le mot laissé avec la note n'est lu que par le mentor.
- **Notifications** : `MENTORING_BOOKED`, `MENTORING_CANCELLED`, `MENTORING_FEEDBACK`, et `MENTORING_REMINDER` aux deux dans l'heure qui précède.
- **Compte supprimé** : les séances à venir redeviennent des créneaux libres, les passées sont effacées. Elles figurent dans l'export (`mentoringSessions`).
- Un créneau que personne n'a réservé est effacé le lendemain.

### 7.26 Vérification des références — application-service (`BE-REF-01` à `03`, `FE-REF-01` à `03`)

L'entreprise demande des références à partir de l'entretien ; le candidat cite des personnes ; chacune répond sans compte.

| Méthode et chemin (`/api/v1/applications`) | Rôle | Réponse |
|---|---|---|
| `GET /{id}/references` | RECRUITER de l'entreprise | `{wanted, requestedAt, references}`, chaque référence avec sa réponse |
| `PUT /{id}/references/request` `{wanted: 1..3}` | RECRUITER de l'entreprise | le même objet ; 409 avant l'entretien |
| `GET /references/me` | CANDIDATE | `[{applicationId, companyName, wanted, requestedAt, references}]`, sans les réponses |
| `POST /{id}/references` `{name, email, relation, workedAt, consent}` | CANDIDATE | 201 ; `consent` doit être vrai ; 409 au-delà de cinq personnes ou pour un e-mail déjà cité |
| `POST /{id}/references/{refId}/reminder` | CANDIDATE | la référence, avec un nouveau lien ; 409 moins de deux jours après le dernier e-mail |
| `DELETE /{id}/references/{refId}` | CANDIDATE | 204 ; 409 si la personne a répondu |
| `POST /references/form` `{token}` | public | `{refereeName, candidateName, companyName, jobTitle, relation, workedAt, expiresAt}` ; 404 si le lien ne vaut plus rien |
| `POST /references/answer` `{token, ratings, strengths, improvements, workAgain}` | public | 204 ; une seule réponse |
| `POST /references/refusal` `{token}` | public | 204 |

- **Lien** : `/reference?token=…`, envoyé par e-mail, valable 14 jours. Le jeton voyage dans le corps des requêtes, et seule son empreinte est gardée. Les trois appels publics sont limités en débit par la gateway.
- **Vie privée** : le candidat sait qui a répondu, jamais quoi. Il peut demander ses données : l'export (`references`) liste les personnes citées.
- **Compte supprimé** : les demandes, les personnes citées et leurs réponses sont effacées.

### 7.27 Centre de contrôle — dashboard-service, gateway, ai-service (`BE-CTRL-01`, `02`, `AI-USAGE-01`, `FE-CTRL-01` à `03`)

| Méthode et chemin | Rôle | Réponse |
|---|---|---|
| `GET /api/v1/dashboard/admin/control/features` | ADMIN | `[{key, enabled, updatedAt}]` ; `enabled` null si personne n'y a touché : la configuration de la gateway s'applique |
| `PUT /api/v1/dashboard/admin/control/features/{key}` `{enabled}` | ADMIN | la fonctionnalité ; 404 si la clé est inconnue |
| `GET /api/v1/dashboard/admin/control/announcements` | ADMIN | `[{id, message, tone, audience, startsAt, endsAt}]`, y compris à venir et finies |
| `POST /api/v1/dashboard/admin/control/announcements` `{message, tone: INFO\|WARNING, audience: ALL\|CANDIDATE\|RECRUITER, startsAt, endsAt}` | ADMIN | 201 ; 400 si la fin précède le début ; 409 au-delà de vingt annonces |
| `DELETE /api/v1/dashboard/admin/control/announcements/{id}` | ADMIN | 204 |
| `GET /api/v1/dashboard/announcements` | public | `[{id, message, tone}]` en cours pour la personne connectée, ou pour un visiteur |
| `GET /api/v1/ai/usage?from&to` | ADMIN | `{llm, model, total, days, features}` ; chaque ligne porte `calls, failures, prompt_tokens, completion_tokens, cost` ; 30 jours par défaut, un an au plus |
| `GET /internal/v1/features` | SERVICE | `{clé: true\|false}`, seulement ce qu'un administrateur a choisi |

- **Clés** : `ai-recommendation`, `ai-skill-gap`, `ai-career-path`, `ai-practice`, `ai-assistant`, `ai-tracker`, `ai-copilot`, `ai-offer-writing`, `cv-import`, `campaigns`, `mentoring`, `events`. Les chemins gardés par chacune sont dans `features.paths` de la gateway.
- **Priorité** : le choix fait à l'écran, puis le fichier `FEATURE_FLAGS_FILE`, puis la configuration. La gateway relit les choix toutes les dix secondes ; si dashboard-service ne répond pas, les derniers connus restent.
- **Fonctionnalité coupée** : 404 à la gateway, et l'interface cache ses liens et ses pages (`GET /api/v1/flags`).
- **Consommation** : une ligne par appel à OpenRouter, sans texte ni identifiant de personne. Le coût est celui de la réponse (`usage.cost`, en crédits, soit des dollars). Les modèles locaux ne comptent pas.
- **Journal d'audit** : `FEATURE_ENABLED`, `FEATURE_DISABLED`, `ANNOUNCEMENT_PUBLISHED`, `ANNOUNCEMENT_REMOVED`.

### 7.28 Notes de l'IA pendant un entretien en visio — application-service, ai-service (`BE-NOTES-01` à `04`, `AI-INT-06`, `FE-NOTES-01` à `03`)

Avec l'accord du candidat, un entretien de la salle de visio (`BE-INT-05`) est transcrit, puis résumé en brouillon pour le recruteur.

| Méthode et chemin (`/api/v1/applications`) | Rôle | Réponse |
|---|---|---|
| `GET /{id}/interview/notes/state` | participants | `{available, status, agreedAt, rounds, retentionDays}` ; `status` null si rien n'a été demandé |
| `POST /{id}/interview/notes/request` | RECRUITER de l'entreprise | l'état ; 409 si le candidat a refusé ; 503 sans transcription |
| `PUT /{id}/interview/notes/consent` `{agreed}` | CANDIDATE | l'état ; 409 si rien n'a été demandé |
| `POST /{id}/interview/notes/stop` | participants | l'état |
| `PUT /{id}/interview/notes/passages/{uuid}?secondsAgo=` | participants, salle ouverte | corps WAV 16 kHz mono, 60 s au plus ; 204 ; 409 si les notes ne sont pas acceptées ; 429 si un passage est déjà en cours ; 503 si la transcription ne répond pas |
| `GET /{id}/interview/notes?round=` | RECRUITER de l'entreprise | `{applicationId, round, current, jobId, candidateId, jobTitle, status, agreedAt, deleteAfter, passages, draft, draftPending, outdated}` |
| `POST /{id}/interview/notes/draft?round=` | RECRUITER de l'entreprise | 202 ; le brouillon se prépare en arrière-plan |
| `GET /interview-notes/me` | CANDIDATE | `[{applicationId, round, jobTitle, status, agreedAt, deleteAfter, passages, points}]` |
| `DELETE /{id}/interview/notes/{round}` | CANDIDATE | 204 ; efface le texte et le brouillon, aussi pour l'entreprise |

- **États** : `REQUESTED`, `AGREED`, `REFUSED` (refus ou arrêt par le candidat, lui seul peut reprendre), `STOPPED` (arrêt par l'entreprise), `ERASED` (définitif).
- **Transcription** : chaque navigateur n'envoie que son propre micro, l'auteur d'une phrase est donc toujours connu. Le son est oublié dès que le texte est écrit. Un passage renvoyé avec le même identifiant n'est noté qu'une fois.
- **Brouillon** : `points` (`{question, summary, quote}`), `criteria` (`{key, label, evidence}`, vide si le sujet ne semble pas abordé), `asked` (questions du candidat), `leftOut` (phrases sur la vie privée laissées de côté). Chaque citation est mot pour mot dans le passage indiqué. Jamais de note, de recommandation ni de changement de statut. Demandé par le recruteur, ou préparé à la fermeture de la salle.
- **Modèle** : règles et modèle local seulement ; rien ne part vers un service externe. Un résumé qui n'est pas soutenu par la réponse est écarté, et la citation reste seule.
- **Ce que voit le candidat** : le texte et le résumé, jamais les critères ni l'évaluation de l'équipe.
- **Conservation** : 180 jours après le dernier passage. Tout part avec le compte, et figure dans l'export (`interviewNotes`).
- **ai-service (interne)** : `GET /api/v1/ai/interview/live/status`, `POST …/transcribe`, `POST …/draft`, refusés par la gateway.
- **Installation** : la transcription est celle de `docker-compose.interview-ai.yml` ; sans elle, `available` vaut `false` et rien n'est proposé.
- **Notification** : `CALL_NOTES`. **Audit** : `CALL_NOTES_AGREED`, `CALL_NOTES_REFUSED`, `CALL_NOTES_STOPPED`, `CALL_NOTES_VIEWED`, `CALL_NOTES_ERASED`.
