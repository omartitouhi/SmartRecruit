# SmartRecruit — Modèle de données partagé

Ce document est la **source de vérité** pour les structures de données échangées entre
`backend/` (6 microservices), `frontend/` et `ai-service/`.

**Règle d'équipe : toute modification d'un champ, d'un enum ou d'un contrat listé ici doit
être répercutée dans ce fichier dans la même PR.** Si un champ que vous consommez n'y est
pas, ajoutez-le avant de coder dessus plutôt que d'improviser un nom différent.

Chaque microservice reste propriétaire de sa base de données (schéma interne libre), mais
la **forme JSON exposée par ses endpoints REST doit respecter ce document**.

---

## 1. Conventions générales

| Sujet | Règle |
|---|---|
| Format des identifiants | UUID v4 (string), champ `id`. Exception : les IDs auto-incrémentés internes à une base ne sont jamais exposés tels quels dans l'API. |
| Dates / horodatages | ISO 8601 UTC, ex. `2026-09-26T14:32:00Z`. Champs `createdAt`, `updatedAt` (pas de `created_at`). |
| Casse JSON | `camelCase` partout (requêtes et réponses), y compris pour les réponses du service IA (Python/FastAPI doit sérialiser en camelCase, pas en snake_case). |
| Pagination | `{ "content": [...], "page": 0, "size": 20, "totalElements": 137, "totalPages": 7 }` |
| Erreurs | `{ "timestamp": "...", "status": 400, "error": "Bad Request", "message": "...", "path": "/api/v1/..." }` (format Spring Boot par défaut, à répliquer côté `ai-service`) |
| Auth | Header `Authorization: Bearer <jwt>` sur tous les endpoints protégés. Le JWT contient `sub` (userId), `role`, `emailVerified` (BE-AUTH-08), `exp`. |
| Base path | `/api/v1/<domaine>` partout, y compris `ai-service` (`/api/v1/ai/<module>`) — cf. table de routage dans `backend/README.md`. |
| Fichiers | Upload en `multipart/form-data`, champ `file`. Taille max CV : 5 Mo, type : `application/pdf` uniquement. Couverture d'une offre (`BE-JOB-23`) : 2 Mo, PNG, JPEG ou WebP. |

---

## 2. Enums partagés

Ces valeurs doivent être **identiques à la lettre** (majuscules, underscore) dans les 3 repos : les enums Java, les types TypeScript et les `Literal`/`Enum` Python.

```
Role            = CANDIDATE | RECRUITER | ADMIN
AccountStatus   = ACTIVE | DISABLED | DELETED
JobStatus       = DRAFT | PUBLISHED | CLOSED | MODERATED
ContractType    = CDI | CDD | STAGE | ALTERNANCE | FREELANCE
ExperienceLevel = JUNIOR | INTERMEDIATE | SENIOR | LEAD
ApplicationStatus = RECEIVED | IN_REVIEW | INTERVIEW | ACCEPTED | REJECTED | WITHDRAWN
EducationLevel  = BAC | BAC_2 | BAC_3 | BAC_5 | BAC_8      (BE-JOB-19)
LanguageLevel   = A1 | A2 | B1 | B2 | C1 | C2 | NATIVE     (BE-USER-11, BE-JOB-19)
RecruitmentStage = IN_REVIEW | INTERVIEW | ACCEPTED        (BE-JOB-21, backend + frontend)
JobCategory     = IT | DATA | DESIGN | MARKETING | SALES | FINANCE | HR | LEGAL | ENGINEERING | PRODUCTION | LOGISTICS
                  | HEALTH | EDUCATION | CUSTOMER_SERVICE | ADMINISTRATION | OTHER   (BE-JOB-22, backend + frontend)
WorkMode        = ON_SITE | HYBRID | REMOTE                (EXT-JOB-01, backend + frontend, pas l'IA)
InterviewMode   = VIDEO | ON_SITE | PHONE                  (EXT-APP-02, backend + frontend, pas l'IA)
InterviewType   = HR | TECHNICAL | MANAGER | OTHER         (BE-INT-05, backend + frontend)
InterviewStatus = PROPOSED | CONFIRMED | CANCELLED         (BE-INT-01/02, backend + frontend)
Availability    = ACTIVE | OPEN | NOT_AVAILABLE            (BE-USER-13, backend + frontend ; lue par l'IA via user-service)
```

Transitions autorisées pour `ApplicationStatus` (cf. `BE-APP-04`) :
`RECEIVED → {IN_REVIEW, INTERVIEW, REJECTED}`, `IN_REVIEW → {INTERVIEW, REJECTED}`, `INTERVIEW → {ACCEPTED, REJECTED}`, et `RECEIVED/IN_REVIEW → WITHDRAWN` (par le candidat uniquement). Toute autre transition est rejetée (400).
Les étapes d'un pipeline (`BE-PIPE-01`) détaillent `IN_REVIEW` et `INTERVIEW` ; on passe librement d'une étape à l'autre d'un même statut.

---

## 3. Entités par service

### 3.1 `auth-service` (Wael) — base `auth_db`

**Account**
| Champ | Type | Notes |
|---|---|---|
| id | UUID | |
| email | string | unique |
| passwordHash | string | jamais exposé dans l'API |
| role | Role | |
| status | AccountStatus | |
| emailVerified | boolean | `BE-AUTH-08` : `false` à l'inscription jusqu'à l'ouverture du lien reçu par e-mail ; colonne `default true` (comptes antérieurs et administrateur vérifiés) |
| createdAt / updatedAt | datetime | |
| lastActivityAt | datetime? | `BE-SEC-06` : dernière connexion ou dernier refresh (interne, jamais exposé) ; renseigné à la création ; `null` pour les comptes antérieurs à la fonctionnalité, initialisé à l'heure du **premier passage** du job de purge (jamais `createdAt`) pour que personne ne soit averti ni purgé juste après le déploiement |
| inactivityWarnedAt | datetime? | `BE-SEC-06` : envoi de l'e-mail « vos données seront supprimées dans 30 jours » ; remis à `null` par toute connexion ou refresh |

**EmailVerificationToken** (`BE-AUTH-08`, interne, jamais exposé)
| Champ | Type | Notes |
|---|---|---|
| id | UUID | |
| tokenHash | string | SHA-256 du jeton envoyé par e-mail (le jeton brut n'est jamais stocké) |
| accountId | UUID | |
| expiresAt | datetime | création + 24 h |
| usedAt | datetime? | renseigné à l'usage ou quand un nouveau lien le remplace |
| createdAt | datetime | |

**Account**, colonnes ajoutées (`BE-AUTH-09`, internes) : `totpSecret` (chiffré AES-256-GCM), `totpEnabledAt`, `totpLastStep`
(un code ne sert qu'une fois), `backupCodeHashes` (SHA-256 des codes de secours restants).

**RefreshToken**, colonnes ajoutées (`BE-AUTH-10`) : `sessionId` et `sessionStartedAt` (gardés à chaque renouvellement), `userAgent`,
`ip` (partielle). Nulles pour les jetons antérieurs.

**OAuthIdentity** (`BE-AUTH-07`) : `id, provider, subject, accountId, linkedAt` ; couple `provider + subject` unique.

### 3.2 `user-service` (Wael pour Candidate, Kadhem pour Company) — base `user_db`

**CandidateProfile**
| Champ | Type | Notes |
|---|---|---|
| id | UUID | = accountId (1:1 avec Account) |
| firstName, lastName | string | obligatoires |
| email | string | obligatoire — email de contact du candidat (visible par les recruteurs), pas forcément celui du compte |
| phone | string \| null | |
| location | string \| null | ville, pour le filtre de recherche d'offres |
| skills | CandidateSkill[] | `{name, level: BEGINNER\|INTERMEDIATE\|ADVANCED\|EXPERT\|null, years: 0..50\|null}` (`BE-USER-10`), table `candidate_skills` (colonnes `skills`, `level`, `years`) ; déclaratif, complété par l'extraction IA (`AI-CV-02`) avec un niveau `null` (« à confirmer ») |
| experiences | Experience[] | `{ title, company, startDate, endDate\|null, description }` |
| education | Education[] | `{ degree, institution, year }` |
| languages | CandidateLanguage[] | `{language, level: A1\|A2\|B1\|B2\|C1\|C2\|NATIVE\|null}` (`BE-USER-11`, CECRL), table `candidate_languages` (colonnes `languages`, `level`) |
| headline, about | string \| null | titre professionnel (≤ 120) et présentation (≤ 2000), visibles des recruteurs (`BE-USER-09`) |
| photoUrl | string \| null | `/api/v1/users/candidates/{id}/photo?v=…`, lue avec un jeton ; `v` change avec la photo. JPEG de 512 px au plus, sans métadonnées, table `candidate_photos` (`BE-USER-09`) |
| certifications | Certification[] | `{name, issuer, issuedAt, expiresAt\|null, credentialUrl\|null, expired}`, ≤ 30 ; dates `YYYY-MM-DD`, lien https ; `expired` calculé à la lecture (`BE-USER-12`) |
| softSkills, interests | string[] | ≤ 10 × 50 caractères chacun, sans doublon (`BE-USER-14`) |
| visibility | `{phone, location, expectedSalary, searchable}` \| null | `true` = visible des recruteurs, par défaut ; `searchable` = trouvable dans la CVthèque, `false` par défaut (`BE-USER-06`) ; `null` dans la vue recruteur (`BE-USER-15`) |
| cvUrl | string \| null | référence au fichier stocké (chiffré, cf. `BE-SEC-01`), jamais l'URL brute du stockage : endpoint de téléchargement `/api/v1/users/candidates/{id}/cv` |
| cvParsedAt | datetime \| null | horodatage de la dernière analyse IA réussie |
| cvAnalysisStatus | enum | `NONE` (pas de CV) \| `PENDING` (analyse en cours) \| `DONE` \| `FAILED` (IA indisponible : l'upload reste valide, mode dégradé) — `BE-CV-02` |
| createdAt / updatedAt | datetime | |
| deleted | boolean | réponse API uniquement : `true` si le candidat a supprimé son compte (`BE-USER-04`) ; tous les champs personnels sont alors `null` (afficher « Compte supprimé ») |
| preferences | CandidatePreferences | ce que recherche le candidat et sa disponibilité (`BE-USER-13`), objet toujours présent dans la réponse, visible des recruteurs |

**CandidatePreferences** (`BE-USER-13`, colonnes/tables nullable : les profils existants lisent des listes vides)
| Champ | Type | Notes |
|---|---|---|
| targetTitles | string[] | postes recherchés, ≤ 10 × 100 caractères |
| contractTypes | ContractType[] | ≤ 5, sans doublon |
| expectedSalary | int \| null | salaire brut mensuel attendu en TND (même unité que `salaryMin/salaryMax` des offres), 0..1 000 000 |
| remote | WorkMode[] | modes de travail acceptés |
| locations | string[] | villes souhaitées, ≤ 10 × 100 caractères |
| willingToRelocate | boolean | `false` par défaut |
| availability | Availability \| null | `ACTIVE` = badge « Disponible » côté recruteur ; null tant que non renseignée |
| availableFrom | date \| null | `YYYY-MM-DD` |
| noticePeriodWeeks | int \| null | préavis, 0..52 semaines |

**RecruiterProfile** (`BE-COMP-08`)
| Champ | Type | Notes |
|---|---|---|
| id | UUID | = accountId du recruteur (1:1) |
| firstName, lastName | string | obligatoires, ≤ 100 |
| photoUrl | string \| null | URL http(s) publique ≤ 500 (comme `Company.logoUrl`, pas d'upload) |
| jobTitle | string \| null | fonction, ≤ 100 |
| phone | string \| null | **jamais renvoyé à un CANDIDATE** (null dans sa réponse) |
| linkedinUrl | string \| null | adresse `linkedin.com`, ≤ 300 |
| bio | string \| null | ≤ 2000 |
| createdAt / updatedAt | datetime | |

Supprimé immédiatement avec le compte (`DELETE /api/v1/users/recruiters/me?confirm=true`), qui retire aussi le recruteur de son entreprise.

**Company**
| Champ | Type | Notes |
|---|---|---|
| id | UUID | |
| name, sector, description | string | |
| slug | string | adresse du site carrières `/careers/<slug>`, unique, 3 à 40 caractères (`BE-COMP-17`) |
| logoUrl | string \| null | |
| bannerUrl | string \| null | URL http(s) ≤ 500, affichée aussi sur les offres sans couverture (`BE-COMP-14`) |
| benefits | string[] | avantages, 20 au plus, table `company_benefits` ; hérités par les offres qui n'en ont pas (`BE-COMP-14`) |
| tagline, brandColor | string \| null | slogan ≤ 150 ; couleur `#rrggbb` (`BE-COMP-11`) |
| size, foundedYear, website, socialLinks | string \| null, integer \| null, string \| null, JSON | tranche d'effectif, année, adresses `https` (`BE-COMP-12`) |
| sites | CompanySite[] | `{id, name, address, city}` (`BE-COMP-13`) |
| photos | CompanyPhoto[] | 10 au plus, ordonnées ; `{id, contentType, content}` à part, les octets ne sont pas lus avec l'entreprise (`BE-COMP-15`) |
| videoUrl, values, testimonials | string \| null, string[], `{name, jobTitle, text}[]` | YouTube ou Vimeo seulement (`BE-COMP-15`) |
| technologies | string[] | 30 au plus, noms du catalogue de compétences (`BE-COMP-16`) |
| members | UUID[] | accountId des recruteurs rattachés (un recruteur n'appartient qu'à une entreprise) |

Contrats complets des entreprises, invitations, offres, candidatures, statistiques et administration : [API_CONTRACTS.md](API_CONTRACTS.md).

**Ajouts V2** (colonnes nulles pour les lignes antérieures)
- **Company** : `owners` (comptes propriétaires), `jobApprovalRequired`, `plan` (`FREE` si nul, ou `PREMIUM`), `planSince`.
- **ApiKey** : `id, companyId, name, prefix, keyHash (unique), createdAt, lastUsedAt, revokedAt` ; la clé brute n'est jamais stockée.
- **Portfolio** : `id` (candidat), `slug` (unique), `published`, `githubUrl, linkedinUrl, websiteUrl`, `projects[]`, `sections[]`, `updatedAt`.
- **RecruiterSettings** : `id` (recruteur), `signature`, `availability[]`, `mutedInApp[]`, `mutedEmail[]`, `language`, `timeZone`.

### 3.3 `job-service` (Kadhem) — base `job_db`

**Job**
| Champ | Type | Notes |
|---|---|---|
| id | UUID | |
| companyId | UUID | FK logique vers `Company` |
| title | string | |
| missions | string | texte de l'offre, obligatoire (`BE-JOB-17`) ; null sur une offre antérieure, lue alors comme sa `description` |
| profile | string \| null | « Profil recherché », facultatif (`BE-JOB-17`) |
| offer | string \| null | « Ce que nous offrons », facultatif (`BE-JOB-17`) |
| description | string | concaténation des sections, gardée pour compatibilité, la recherche par mot-clé et l'IA : les missions seules s'il n'y a qu'elles, sinon chaque section sous son titre (`Missions`, `Profil recherché`, `Ce que nous offrons`), séparées par une ligne vide (sections vides omises) |
| requiredSkills | JobSkill[] | alimenté manuellement, croisé avec `AI-JOB-01` ; au moins une obligatoire (`BE-JOB-18`) |
| experienceLevel | ExperienceLevel | |
| contractType | ContractType | |
| location | string | « adresse, ville » du site quand `siteId` est renseigné |
| siteId | UUID \| null | FK logique vers un site de l'entreprise (`BE-COMP-13`) |
| status | JobStatus | |
| publishedAt | datetime \| null | |
| updatedAt | datetime | dernière modification ; sert aussi d'invalidation au cache des scores |
| moderationReason | string \| null | raison du retrait par un admin (`BE-ADMIN-02`), visible du propriétaire et des admins seulement |
| workMode | WorkMode | présentiel / hybride / télétravail, défaut `ON_SITE` (`EXT-JOB-01`) |
| salaryMin, salaryMax | integer \| null | salaire brut mensuel en TND, `salaryMin ≤ salaryMax` (`EXT-JOB-01`) |
| applicationDeadline | date \| null | dernier jour de candidature ; l'offre passe en `CLOSED` le lendemain (`EXT-JOB-01`) |
| positions | integer | nombre de postes, 1..100, défaut 1 (`EXT-JOB-01`) |
| requiredLanguages | JobLanguage[] | `{language, minLevel}`, 10 au plus, table `job_required_languages` (`BE-JOB-19`) |
| minEducation | EducationLevel \| null | diplôme minimum (`BE-JOB-19`) |
| startDate | date \| null | début du contrat (`BE-JOB-20`) |
| durationMonths | integer \| null | 1..60, seulement `CDD`, `STAGE`, `ALTERNANCE` (`BE-JOB-20`) |
| recruitmentSteps | RecruitmentStep[] | `{name, duration\|null, stage}`, 6 au plus, ordonnées, table `job_recruitment_steps` (`BE-JOB-21`) |
| category | JobCategory \| null | stockée en texte, sans contrainte CHECK : une catégorie s'ajoute sans migration (`BE-JOB-22`) |
| tags | string[] | 5 au plus, table `job_tags` (`BE-JOB-22`) |
| benefits | string[] | avantages propres, 20 au plus, table `job_benefits` ; vide = ceux de l'entreprise (`BE-JOB-23`) |
| coverVersion | integer \| null | interne : version de l'image de couverture, exposée dans `coverUrl` ; null sans image (`BE-JOB-23`) |

**JobSkill** (`BE-JOB-18`, table `job_required_skills`) : `{name, mandatory, weight, minLevel|null}` — `mandatory` obligatoire ou seulement souhaitée, `weight` 1..5 (importance, défaut 3), `minLevel` niveau minimum facultatif 1..5 (1 notions, 2 débutant, 3 intermédiaire, 4 avancé, 5 expert). Les lignes antérieures (nom seul) se lisent obligatoires, poids 3. Le poids et le niveau minimum entrent dans le score (`AI-MATCH-05`, §4.1).

**JobCover** (`BE-JOB-23`, table `job_covers`) : `{jobId, contentType, content}`, une image de 2 Mo au plus par offre. Table à part, jamais liée à `Job` : lire ou lister des offres ne charge pas les octets.

**SavedJob** (`EXT-SAVED-01`) : `{candidateId, jobId, savedAt}`, unique par couple, 200 au plus par candidat.

**JobInvitation** (`BE-REC-02`) : `{jobId, candidateId, invitedAt}`, unique par couple ; exportée et effacée avec le candidat.

**TalentList** (`BE-COMP-07`, user-service) : `{id, companyId, name, createdAt}` ; **TalentEntry** : `{listId, candidateId, tags[], addedAt}`, unique par liste et candidat, supprimée dès que le candidat n'est plus visible des recruteurs. L'export du candidat donne l'entreprise et la date, pas les tags.

**Ajouts V2**
- **Job** : `anonymous`, `screeningQuestions[]`, `contactRecruiterId`, `publishAt`, `expiryWarnedFor`, `approvalRequestedAt`, `approvalRequestedBy`, `approvalRefusal`.
- **JobAlert** : `id, candidateId, name, keyword, location, skills[], contractType, experienceLevel, createdAt`.
- **JobReport** : `id, jobId, candidateId, reason, comment, createdAt, closedAt`.
- **JobTemplate** : `id, companyId, name, content (JSON de l'offre), createdBy, createdAt`.
- **TechnicalTest** : `jobId, durationMinutes, passScore, skill, questions[], exercises[] {id, title, statement, points, languages[], starters, cases[] {input, expected, hidden}}` ; **TestAttempt** : `id, jobId, candidateId, startedAt, expiresAt, submittedAt, score, rightAnswers, grading, submissions[] {exerciseId, language, code, results[]}` ; le code rendu fait partie de l'export RGPD du candidat.

### 3.4 `application-service` (Kadhem) — base `application_db`

**PushSubscription** (`BE-NOTIF-03`) : `{endpoint, userId, p256dh, auth, createdAt}`, un navigateur abonné ; effacé avec le candidat.

**Application**
| Champ | Type | Notes |
|---|---|---|
| id | UUID | |
| jobId | UUID | |
| candidateId | UUID | |
| companyId | UUID | entreprise propriétaire de l'offre, copiée à la candidature (stockage interne, non exposé) |
| status | ApplicationStatus | |
| matchScore | MatchScore \| null | voir §4 — objet complet, pas juste le nombre ; `null` tant que l'IA n'a pas répondu ou si elle a échoué |
| appliedAt | datetime | |
| statusHistory | `{ status, changedAt, changedBy, message\|null }[]` | pour l'audit (`BE-ADMIN-03`) ; `message` = explication au candidat (`EXT-APP-01`) |
| coverLetter | string \| null | lettre de motivation, ≤ 5000 caractères (`EXT-APP-01`) |
| interview | `{ scheduledAt\|null, durationMinutes, mode: InterviewMode, type: InterviewType\|null, location\|null, status: InterviewStatus\|null, slots: { id, startsAt }[]\|null, proposedBy\|null }` \| null | entretien (`EXT-APP-02`) ; créneaux proposés par le recruteur (`BE-INT-01`), `scheduledAt` = créneau confirmé par le candidat (`BE-INT-02`) ; `status` null = entretien planifié avant les créneaux, traité comme confirmé |
| source | ApplicationSource \| null | où le candidat a trouvé l'offre (`BE-DASH-06`), visible dans les statistiques seulement |
| notesCount, averageRating | integer, number \| null | vue recruteur/admin seulement, `null` pour le candidat (`EXT-APP-03`) |

**ApplicationNote** (`EXT-APP-03`) : `{id, applicationId, authorId, content, rating (1..5)|null, createdAt}`, jamais visible du candidat.

**InterviewEvaluation** (`BE-INT-03`, table `interview_evaluations`, unique `(applicationId, authorId, round)`) :
`{id, applicationId, authorId, round (tour d'entretiens, 1 par défaut), scores: critères de l'étape, ou {TECHNICAL_SKILLS, COMMUNICATION, MOTIVATION, CULTURE_FIT} (1..5, JSON), opinion (≤ 2000),
recommendation: FAVORABLE | RESERVE | DEFAVORABLE, createdAt, updatedAt}` — une par recruteur, candidature et tour, jamais visible du candidat,
supprimée avec ses données (droit à l'oubli). Contrat : `API_CONTRACTS.md` §7.7.

**CompanyReview** (`BE-COMP-06`, table `company_reviews`, unique `applicationId`) :
`{id, applicationId, companyId, candidateId, ratings: {PROCESS, COMMUNICATION, TRANSPARENCY, WELCOME} (1..5, JSON), comment (≤ 2000),
status: PENDING | PUBLISHED | HIDDEN, createdAt, reportedAt|null, reportReason|null, moderatedAt|null, moderationReason|null}` — `candidateId`
n'est jamais exposé ; exportée et supprimée avec les données du candidat. Contrat : `API_CONTRACTS.md` §7.8.

**HumanReview** (`BE-FAIR-03`, table `human_reviews`, une seule demande en attente par candidature) :
`{id, applicationId, jobId, companyId, candidateId, reason|null (≤ 1000), requestedAt, answeredAt|null, answeredBy|null,
outcome: CONFIRMED | SCORE_SET_ASIDE | REOPENED | null, message|null (≤ 2000)}` — en attente tant que `answeredAt` est nul ; exportée (sans
le recruteur) et supprimée avec les données du candidat. Contrat : `API_CONTRACTS.md` §7.16.

**OfferLetter** (`BE-OFFER-01`, table `offer_letters`, une seule en cours par candidature) : `{id, applicationId, jobId, companyId, candidateId,
status: DRAFT | PENDING_APPROVAL | SENT | NEGOTIATING | ACCEPTED | SIGNED | DECLINED | WITHDRAWN, revision, terms (JSON), content, sent|null (version figée
envoyée au candidat, JSON), history[] (JSON), createdBy, createdAt, updatedAt, signedAt|null, signerName|null, documentHash|null}`.
**Onboarding** (`BE-OFFER-04`, table `onboardings`, même `id` que la lettre signée) : `{id, applicationId, jobId, companyId, candidateId, responsibleId,
jobTitle, startDate, createdAt}` ; **OnboardingItem** (`onboarding_items`) : `{id, onboardingId, kind: DOCUMENT | TASK, title, description|null,
assigneeId|null (null : le candidat), dueOn, status: TODO | SUBMITTED | DONE, comment|null, fileName|null, fileSize|null, completedAt|null, completedBy|null}`.
Modèles de l'entreprise : `offer_templates`, `onboarding_templates`. `hiring_documents` garde le PDF signé et les documents reçus, chiffrés AES-256-GCM
(`CV_ENCRYPTION_KEY`). Tout est exporté et supprimé avec les données du candidat. Contrat : `API_CONTRACTS.md` §7.17.

**TrackedApplication** (`BE-TRACK-01`, table `tracked_applications`, candidature faite sur un autre site) : `{id, candidateId, title, company|null,
location|null, contractType|null, workMode|null, salary|null, source|null, url|null, description|null, skills[] (JSON), deadline|null, status, appliedOn|null,
statusHistory[] (JSON), notes[] (JSON), events[] (JSON, `remindBefore` en minutes ou null), coverLetter|null, adaptedCv|null (JSON), receivedOffer|null (JSON), contacts[] (JSON), documents[] (JSON ; fichiers chiffrés dans `hiring_documents`),
nextReminderAt|null (interne), createdAt, updatedAt}`. Lue par le candidat seul, exportée et supprimée avec ses données.
Contrat : `API_CONTRACTS.md` §7.20.

**AiInterviewSetup** (`BE-AIINT-01`, table `ai_interview_setups`, une par offre) : `{jobId, companyId, enabled, autoInvite, questions[] (JSON : criterion, text),
followUps, daysToAnswer, retentionDays, updatedBy|null, updatedAt|null}`.
**AiInterview** (`BE-AIINT-02`, table `ai_interviews`, une par candidature) : `{applicationId, jobId, companyId, candidateId, jobTitle|null,
status: INVITED | IN_PROGRESS | COMPLETED | ERASED, mode: AI | WITHOUT_AI | null, questions[], followUps, daysToAnswer, retentionDays (copiés du réglage à
l'invitation), invitedAt, invitedBy|null, expiresAt, consentAt|null, voiceConsent, withoutAiOnly, exchanges[] (JSON), pendingFollowUp|null, completedAt|null,
deleteAfter, notes|null (JSON), review|null (JSON)}`. `ai_interview_recordings` garde la voix, chiffrée AES-256-GCM (`CV_ENCRYPTION_KEY`), jamais d'image.
Effacé à `deleteAfter`, au retrait du consentement et avec les données du candidat ; exporté sans l'avis de l'entreprise. Contrat : `API_CONTRACTS.md` §7.18.

**Salle de visio** (`BE-INT-05`, stockage interne, effacé après 24 h et avec les données du candidat) : `interview_room_peers`
(participants présents, état du micro et de la caméra) et `interview_room_messages` (mise en relation WebRTC et discussion). L'image et
le son ne sont jamais stockés. Contrat : `API_CONTRACTS.md` §7.3.

**Agendas connectés** (`BE-INT-04`, stockage interne, jamais exposé tel quel) :

| Table | Champs | Notes |
|---|---|---|
| `calendar_connections` | `id, userId, provider (GOOGLE\|OUTLOOK), status (CONNECTED\|NEEDS_RECONNECT), accountEmail\|null, accessTokenEncrypted, refreshTokenEncrypted, accessTokenExpiresAt, connectedAt, updatedAt` | une par recruteur et fournisseur ; jetons chiffrés AES-256-GCM (`CALENDAR_TOKEN_ENCRYPTION_KEY`, même schéma que les CV de `BE-SEC-01`) |
| `calendar_authorizations` | `state (PK), userId, provider, codeVerifier, expiresAt` | autorisation OAuth en cours : usage unique, 10 min, purgée à chaque nouvelle autorisation |
| `calendar_event_links` | `id, applicationId, userId, provider, externalEventId, syncedAt` | événement créé dans l'agenda d'un recruteur pour l'entretien d'une candidature ; supprimé avec l'événement ou à la déconnexion |

Vue API : `CalendarConnection` = `{provider: "google"|"outlook", label, configured, status: CONNECTED|NEEDS_RECONNECT|DISCONNECTED|UNAVAILABLE, accountEmail|null, connectedAt|null}`.

**Ajouts V2**
- **Application** : `anonymous`, `screeningAnswers[]`, `outOfCriteria`, `referredBy` ; **StatusHistoryEntry** : `rejectionReason`, `missingSkills[]`.
- **Pipeline** (`BE-PIPE-01`, table `pipelines`) : `id` (celui de l'offre ou de l'entreprise), `companyId, jobId|null, stages[], rules[], updatedBy, updatedAt` ; **PipelineStage** : `id, name, phase (IN_REVIEW|INTERVIEW), criteria[], interviewers[]` ; **PipelineRule** : `trigger (SCREENING_PASSED|TEST_PASSED), targetStageId, message|null`.
- **Application** : `stageId|null` (null : première étape du statut), `interviewRound`, `pastInterviews[]` (`round, stageName, scheduledAt, durationMinutes, mode, type`) ; **StatusHistoryEntry** : `stageName|null`, `changedBy` null pour une règle.
- **PendingApplication** (`BE-APP-11`) : `id, candidateId, jobId, coverLetter, answers, createdAt` ; une par candidat et par offre, supprimée à la vérification de l'e-mail.
- **ApplicationMessage** : `id, applicationId, senderId, fromCandidate, content, sentAt` ; **MessageTemplate** : `id, companyId, name, content, updatedAt`.
- **Referral** : `id, jobId, companyId, email, message, referrerId, createdAt, applicationId`.
- **RecruitmentEvent** : `id, companyId, companyName, title, description, startsAt, location, onlineUrl, capacity, jobIds[], createdAt, cancelledAt` ; **EventRegistration** : `id, eventId, candidateId, registeredAt` (au-delà de `capacity`, liste d'attente par ordre d'arrivée).
- **Webhook** : `companyId, url, secret (chiffré), createdAt` ; **WebhookDelivery** : `id, companyId, event, payload, status, attempts, lastResult, createdAt, nextAttemptAt`.

### 3.5 `dashboard-service` (Omar pour Dashboard, Kadhem pour Administration) — base `dashboard_db`

**AuditLogEntry**
| Champ | Type | Notes |
|---|---|---|
| id | UUID | |
| actorId | UUID | qui a fait l'action |
| action | string | ex. `CV_VIEWED`, `USER_DISABLED`, `PERSONAL_DATA_EXPORTED` (un candidat a téléchargé l'export de ses données, `BE-USER-05` : `actorId` = `resourceId` = le candidat) |
| resourceType / resourceId | string / UUID | |
| timestamp | datetime | |

**Ajouts V2**
- **FaqArticle** : `id, question, answer, updatedAt`.
- **SupportRequest** : `id, authorId, authorRole, subject, message, status, reply, createdAt, repliedAt`.

### 3.6 `ai-service` (Omar) — base `ai_db`, LLM via OpenRouter

Tables `parsed_cvs` (dernier CV analysé par candidat), `job_analyses` (offre analysée) et `practice_reports`
(bilans de simulation que le candidat a choisi de garder, lisibles par lui seul), voir §4 pour les contrats d'API.
`cv_embeddings` garde le vecteur de chaque CV pour la recherche par le sens (`candidate_id`, `model`, `text_sha256`, `vector`), recalculé quand le CV
change et effacé avec lui ; la comparaison se fait en mémoire, sans `pgvector`. Le matching n'utilise pas ces vecteurs : il est évalué par un LLM ou des
règles, et le score global est calculé par le code.

---

## 4. Contrats inter-services critiques

Ce sont les formes JSON les plus sensibles du projet : c'est ce qui porte
**l'explicabilité**, le vrai différenciateur de SmartRecruit (cf. slide 7 du dossier).
Tout changement ici impacte au minimum `ai-service` + `application-service` + `frontend`.

### 4.1 `MatchScore` — réponse de `POST /api/v1/ai/matching/score`

```json
{
  "score": 78.5,
  "criteria": [
    {
      "label": "Compétences techniques",
      "weight": 0.5,
      "contribution": 42.0,
      "explanation": "8 des 10 compétences requises sont présentes dans le profil (Java, Spring Boot, ...)."
    },
    {
      "label": "Expérience",
      "weight": 0.3,
      "contribution": 24.0,
      "explanation": "4 ans d'expérience pour un niveau requis SENIOR (3-5 ans)."
    }
  ]
}
```
Miroir exact du schéma Pydantic `app/schemas/common.py` dans `ai-service/`
(`MatchScore`, `MatchCriterion`). Si vous ajoutez un champ ici, ajoutez-le aussi côté
Pydantic et dans le DTO Java de `application-service`.

**Score pondéré et plafond (`AI-MATCH-05`).** La requête accepte `candidateSkills: [{name, level|null, years|null}]`
(compétences du profil avec niveau, envoyées par application-service). Quand l'offre a des compétences déclarées
(`requiredSkills` reçues à l'analyse, §4.3), le critère « Compétences techniques » est calculé par le code, même avec le moteur LLM :

- niveau candidat sur l'échelle 1..5 de `minLevel` : `BEGINNER`=2, `INTERMEDIATE`=3, `ADVANCED`=4, `EXPERT`=5 ;
- crédit par compétence : 1 si possédée et (niveau inconnu ou ≥ `minLevel`, ou pas de `minLevel`) ; `niveau / minLevel` si possédée sous le minimum ; 0 si absente ;
- sous-score = 100 × Σ(`weight` × crédit) / Σ`weight`, arrondi à 0,1 ; possédée = présente dans le CV analysé ou dans `candidateSkills` (avec un niveau), casse et accents ignorés ;
- l'explication cite les manques obligatoires, les manques souhaités et les niveaux insuffisants (« Java (débutant, attendu avancé) ») ;
- **plafond** : une compétence obligatoire absente plafonne le score total à **49** (`MANDATORY_CAP`). La réponse porte alors
  `uncappedScore`, `cappedAt: 49` et `missingMandatorySkills[]` ; ces champs sont **absents** sinon.

Non-régression : sans compétences déclarées (offre analysée avant `AI-MATCH-05`) ni `candidateSkills`, le score et la forme
de la réponse sont identiques à avant ; poids égaux sans `minLevel` donnent la couverture simple d'avant.

```json
{"score": 49.0, "uncappedScore": 72.5, "cappedAt": 49, "missingMandatorySkills": ["Kubernetes"], "criteria": [...]}
```

**Traçabilité du score (`BE-FAIR-01`).** Chaque réponse porte `engine` (`rules` | `llm`), `model` (nom du modèle, seulement avec `llm`)
et `computedAt` ; application-service les garde avec le score. Ils sont absents des scores calculés avant.

**Langues et diplôme minimum (`AI-MATCH-06`).** `criteria` compte 3 entrées, ou 4 quand l'offre a des langues requises
(`requiredLanguages`, §4.3) : le critère « Langues » s'ajoute en dernier.

| Critère (`label`) | Sans langue requise | Avec langues requises |
|---|---|---|
| Compétences techniques | 0,50 | 0,45 |
| Expérience | 0,30 | 0,25 |
| Formation | 0,20 | 0,15 |
| Langues | — | 0,15 |

Langues, calculées par le code même avec le moteur LLM :
- sources : `candidateLanguages: [{language, level|null}]` de la requête (profil, envoyé par application-service) et langues du CV analysé ;
  le niveau du profil l'emporte sur un niveau écrit dans le CV ;
- noms comparés sans casse ni accents, formes françaises et anglaises confondues (« Anglais » = « English ») ;
- ordre des niveaux : `A1`=1 < `A2` < `B1` < `B2` < `C1` < `C2`=6 < `NATIVE`=7 ;
- crédit par langue : 1 si le niveau est atteint, ou si la langue est connue sans niveau (« à confirmer ») ; `niveau / minLevel` en dessous ; 0 si absente ;
- sous-score = 100 × moyenne des crédits, arrondi à 0,1 ; l'explication nomme les niveaux insuffisants, à confirmer et les langues manquantes ;
- aucune langue connue, ni au profil ni dans le CV : « Données insuffisantes », poids 0 réparti sur les autres critères. Les langues seules ne
  donnent jamais de score (`422`).

Diplôme minimum (`minEducation`, §4.3) : il remplace le diplôme déduit du niveau d'expérience pour le critère « Formation ».
Rangs : `BAC`=1, `BAC_2`=2, `BAC_3`=3, `BAC_5`=5, `BAC_8`=8 ; sous-score 100 si atteint, sinon 100 × rang du candidat / rang demandé, et
l'explication dit « inférieur au minimum demandé (bac +5) ». Un diplôme non reconnu n'est jamais annoncé comme inférieur : seul, il donne
« Données insuffisantes » ; à côté d'un diplôme reconnu, il est signalé « à confirmer ».

Le plafond des compétences obligatoires s'applique aussi à quatre critères. Non-régression : sans langue requise ni diplôme minimum,
score, poids et explications sont identiques à avant (`tests/test_score_non_regression.py`). Les recommandations du moteur à règles
(§4.7, §4.8) suivent les mêmes règles avec les seules langues du CV : ai-service ne connaît pas le profil à cet endroit.

### 4.2 `CVParsingResult` — réponse de `POST /api/v1/ai/cv-parsing/parse`

```json
{
  "skills": ["Java", "Spring Boot", "React"],
  "experiences": [
    { "title": "Backend Developer", "company": "Acme", "startDate": "2022-01", "endDate": null, "description": "..." }
  ],
  "education": [
    { "degree": "Master Génie Logiciel", "institution": "ESPRIT", "year": 2025 }
  ],
  "languages": ["Français", "Anglais"]
}
```

### 4.3 `JobAnalysisResult` — réponse de `POST /api/v1/ai/job-analysis/analyze`

La requête (job-service) porte, en plus du titre et des sections, `requiredSkills: [{name, mandatory, weight, minLevel|null}]`
et les faits `contractType`, `workMode`, `location`, `salaryMin|null`, `salaryMax|null` (`AI-MATCH-05`, `AI-REC-05`). Ils sont
conservés avec l'analyse (clés `declaredSkills` et `jobFacts` du JSON stocké, pas de migration) et servent au score (§4.1) et aux
préférences (§4.7). Elle porte aussi, omis quand ils sont vides, `requiredLanguages: [{language, minLevel}]` (`minLevel` `A1`..`C2` ou
`NATIVE`, 10 au plus) et `minEducation` (`BAC` | `BAC_2` | `BAC_3` | `BAC_5` | `BAC_8`), conservés sous les mêmes clés du JSON
(`AI-MATCH-06`). La réponse est inchangée.

```json
{
  "requiredSkills": ["Java", "Spring Boot", "PostgreSQL"],
  "experienceLevel": "SENIOR",
  "seniority": "SENIOR"
}
```

### 4.4 `SkillGapResult` — réponse de `GET /api/v1/ai/skill-gap/candidates/{id}/jobs/{jobId}`

```json
{
  "missingSkills": ["Kubernetes", "GraphQL"]
}
```

### 4.5 `TokenResponse` — réponse de `POST /api/v1/auth/login` et `POST /api/v1/auth/refresh`

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiJ9...",
  "refreshToken": "q3V0b2tlbi1vcGFxdWUtYmFzZTY0dXJs",
  "tokenType": "Bearer",
  "expiresIn": 3600
}
```
- `accessToken` : JWT HS256 (`sub` = accountId, `role`, `emailVerified`, `iat`, `exp`), valide 1 h.
- `refreshToken` : jeton opaque (pas un JWT), valide 7 jours, stocké haché (SHA-256) côté `auth-service`.
  Usage unique : `/refresh` le révoque et renvoie une nouvelle paire (rotation). Expiré / révoqué → `401`.
- `expiresIn` : durée de vie de l'`accessToken` en secondes.

Identifiants invalides → `401` avec un message générique (pas de distinction email / mot de passe).
5 échecs en 15 min sur le même compte → compte bloqué 15 min, `429`.

### 4.6 Effacement RGPD — `DELETE /api/v1/ai/candidates/{candidateId}/data` (`BE-SEC-02`)

Appelé par `user-service` après la suppression d'un compte candidat (`BE-USER-04`). Le
service IA doit supprimer **toutes** les données liées au candidat (résultats de parsing du CV, bilans de simulation,
embeddings `pgvector`, scores et recommandations en cache).

- Réponse attendue : `204` (ou tout `2xx`), y compris si aucune donnée n'existe (idempotent).
- Toute autre réponse est considérée comme un échec : `user-service` réessaie toutes les 5 min.
  Au-delà de 30 jours après la demande, l'échec est journalisé en erreur (`RGPD : effacement ... incomplet`).
- Appel de service à service (pas via le gateway), headers signés `X-Auth-User-Role: SERVICE`
  (cf. `README.md`, section sécurité).

L'équivalent côté `auth-service` est `DELETE /internal/v1/accounts/{accountId}` : le compte passe
en `DELETED`, email et mot de passe sont remplacés, toutes les sessions sont révoquées.

**Export RGPD (`BE-USER-05`).** `GET /api/v1/ai/candidates/{candidateId}/data` (même chemin, non routé par le gateway) renvoie
`{"parsedCv": CVParsingResult | null, "parsedAt": datetime | null, "practiceReports": PracticeReport[], "careerPath": {title, offers, skills[]} | null}` : le dernier CV analysé, jamais
le fichier ni son empreinte, et les bilans de simulation enregistrés ;
200 même sans donnée. Lu par `user-service` pour `GET /api/v1/users/candidates/me/export` (API_CONTRACTS.md §1).

### 4.7 Recommandations (`AI-REC-01` → `BE-REC-01`)

**Réponse attendue de l'IA** — `GET /api/v1/ai/recommendation/candidates/{candidateId}/jobs`
(appelé par `job-service`, pas via le gateway) :

```json
{
  "recommendations": [
    { "jobId": "7b0c...-uuid", "score": 91.0 },
    { "jobId": "1f3a...-uuid", "score": 72.5 }
  ]
}
```
`score` sur 100, même échelle que `MatchScore.score` (§4.1). Toute réponse non `2xx` est traitée
comme une indisponibilité (le frontend reçoit `503`).

**Réponse exposée au frontend** — `GET /api/v1/jobs/recommendations?limit=10` (rôle CANDIDATE) :

```json
[
  {
    "jobId": "7b0c...-uuid",
    "title": "Data Engineer",
    "companyId": "c41d...-uuid",
    "companyName": "Globex",
    "location": "Tunis",
    "contractType": "CDI",
    "experienceLevel": "SENIOR",
    "publishedAt": "2026-10-01T09:00:00Z",
    "score": 91.0
  }
]
```
Triée par score décroissant, uniquement les offres `PUBLISHED`, `limit` entre 1 et 50 (défaut 10).
`companyName` vaut `null` si `user-service` est momentanément indisponible.

**Préférences du candidat (`AI-REC-05`).** job-service lit les préférences (`BE-USER-13`) chez user-service puis appelle
`POST /api/v1/ai/recommendation/candidates/{candidateId}/jobs` avec `{"preferences": {...}}` (le `GET` reste, sans préférence).
Règles appliquées aux offres analysées avec leurs faits (§4.3 ; une offre sans faits n'est jamais filtrée) :

| Critère | Effet |
|---|---|
| `contractType` hors `contractTypes` | offre exclue |
| `workMode` hors `remote` | offre exclue |
| `location` hors `locations` (offre non `REMOTE`) | exclue ; score × 0,85 si `willingToRelocate` |
| salaire proposé (`salaryMax`, sinon `salaryMin`) < 80 % de `expectedSalary` | score × 0,6 |

Liste vide ou valeur `null` = critère ignoré ; aucune préférence = résultat d'avant. Chaque recommandation porte alors
`preferenceNotes` (texte français) : la raison de chaque pénalité, ou « Correspond à vos critères : CDI, hybride, Tunis, salaire attendu »
quand rien n'est pénalisé ; le champ est absent sans préférence applicable.

```json
{"jobId": "7b0c...-uuid", "score": 54.6,
 "preferenceNotes": ["Salaire proposé (jusqu'à 3 000 TND) inférieur de plus de 20 % à vos attentes (4 000 TND)"]}
```

### 4.8 Candidats recommandés pour une offre (`AI-REC-04` → `BE-REC-02`)

**Requête vers l'IA** — `POST /api/v1/ai/recommendation/candidates` (appelé par `job-service`) :
`{ "jobId": "uuid", "candidateIds": ["uuid", ...] }` — `candidateIds` = candidats opt-in (CVthèque).

```json
{
  "recommendations": [
    { "candidateId": "uuid", "score": 86.5, "matchedSkills": ["Java", "Spring Boot"],
      "explanation": "2 compétences requises sur 3 présentes dans le CV (...) ; manque : Kubernetes. ..." }
  ]
}
```
20 candidats au plus, score décroissant (même échelle que §4.1, moteur à règles, sans LLM).
Candidats sans CV analysé : ignorés. Offre jamais analysée : `404`.

**Réponse exposée au frontend** — `GET /api/v1/jobs/{id}/recommended-candidates` (RECRUITER de
l'entreprise de l'offre, sinon `403` ; IA indisponible : `503`) : même tableau que
`recommendations` ci-dessus, enrichi de `firstName`, `lastName` et `location` du candidat
(`null` si `user-service` est indisponible).

### 4.9 Questions d'entretien (`AI-INT-01` → `FE-INT-02`)

`POST /api/v1/ai/interview/questions` `{ "candidateId": "uuid", "jobId": "uuid" }` — appelé par le frontend via le
gateway, **RECRUITER uniquement** (`AiAccessFilter` : candidat, admin ou autre méthode → `403`).

```json
{
  "questions": [
    { "category": "TECHNIQUE", "question": "Décrivez un projet récent où vous avez utilisé Java : ...",
      "skills": ["Java"], "purpose": "Maîtrise concrète de Java et capacité à justifier ses choix." },
    { "category": "COMPETENCES_MANQUANTES", "question": "L'offre demande Kubernetes, qui n'apparaît pas dans votre CV : ...",
      "skills": ["Kubernetes"], "purpose": "Niveau réel sur Kubernetes, absent du CV." }
  ],
  "missingSkills": ["Kubernetes"],
  "engine": "rules"
}
```

- 8 à 10 questions, triées par catégorie : `TECHNIQUE`, `EXPERIENCE`, `COMPETENCES_MANQUANTES`, `COMPORTEMENTAL`.
  `skills` = compétences de l'offre visées (graphie de l'offre) ; `purpose` = ce que la réponse permet d'évaluer.
- `missingSkills` = skill gap (§4.4) ; chacune est citée dans au moins une question `COMPETENCES_MANQUANTES`.
- Moteur à règles (défaut, sans clé OpenRouter), déterministe : une question par compétence manquante (au-delà de 6,
  les dernières sont regroupées dans une sixième question) ; questions techniques sur les compétences de l'offre
  présentes dans le CV (ordre de l'offre) ; questions d'expérience sur les deux expériences les plus récentes du CV,
  plus une question sur le niveau quand les années d'expérience sont sous celles du niveau attendu ; une ou plusieurs
  questions comportementales. Départ 2 techniques / 2 expérience / 1 comportementale, complété à tour de rôle jusqu'à 9
  (10 si les compétences manquantes l'imposent), questions génériques quand le CV ou l'offre ne suffit pas.
- Moteur `llm` : le modèle rédige les questions ; une sortie hors 8..10, qui oublie une compétence manquante ou non
  conforme est remplacée par celle des règles (`engine: "rules"`) ; les compétences citées hors de l'offre sont retirées.
- CV du candidat jamais analysé → `422` ; offre jamais analysée → `404`.

---

## 5. Où modifier quoi

| Vous changez... | Répercutez dans... |
|---|---|
| Un champ d'entité (§3) | Le modèle JPA du service concerné + le type TypeScript frontend correspondant (`frontend/src/types/`) + ce fichier |
| Un contrat IA (§4) | Le schéma Pydantic (`ai-service/app/schemas/`) + le DTO Java qui le consomme (`application-service` ou `job-service`) + le type TypeScript frontend + ce fichier |
| Un enum (§2) | Les 3 repos (Java enum, TS union type, Python `Enum`/`Literal`) + ce fichier |

En cas de doute sur un nom de champ, ce fichier fait autorité — pas le code existant
(qui peut être en retard sur une décision d'équipe).

---

## 6. Où trouver les structures déjà codées

Les entités, enums et contrats ci-dessus existent déjà en code, prêts à être utilisés
(complétez-les, ne les redéfinissez pas ailleurs) :

| Repo | Emplacement |
|---|---|
| `backend/` | Un package `model/` (entités JPA + enums) et `dto/` (réponses API) par microservice, ex. `auth-service/src/main/java/com/smartrecruit/auth/model/Account.java` |
| `frontend/` | `src/types/enums.ts`, `src/types/entities.ts`, `src/types/contracts.ts`, `src/types/api.ts` — tout réexporté depuis `src/types/index.ts` |
| `ai-service/` | `app/schemas/enums.py` (enums partagés) et `app/schemas/common.py` (`MatchScore`, `CVParsingResult`, `JobAnalysisResult`, `SkillGapResult`) — sérialisés en camelCase via `CamelModel` |

Les routers `cv_parsing`, `job_analysis`, `matching`, `skill_gap` du service IA déclarent
déjà leur `response_model` avec ces schémas.
