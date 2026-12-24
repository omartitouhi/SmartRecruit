# Audit d'accessibilité — WCAG 2.1 AA (FE-UI-04)

Date : 23 décembre 2026, mis à jour le 24 décembre 2026. Périmètre : tous les écrans de `frontend/src`.

## Méthode

1. **Relecture du code** : champs sans libellé, boutons sans nom, images sans alternative, éléments cliquables à la souris seulement.
2. **axe-core dans le navigateur** (`quality/e2e-ui/tests/a11y.spec.ts`), règles WCAG 2.1 A et AA : 38 écrans, en thème clair et
   sombre, sur les données de démonstration. Résultat : **0 violation critique ou sérieuse**.
3. **Contrastes mesurés à l'écran** par le même test : axe-core ne juge pas un texte posé sur un dégradé ou un panneau
   translucide. L'écran est photographié sans ses textes, et chaque texte est comparé aux pixels derrière lui.
4. **Parcours au clavier seul** (`quality/e2e-ui/tests/keyboard.spec.ts`) : inscription, connexion, profil, dépôt du CV,
   recherche et candidature, sans un clic. Le test vérifie que le focus est visible sur chaque élément utilisé.

Les étapes 2 à 4 tournent dans le CI à chaque push : une régression bloque le pipeline.

**Reste à faire à la main** : le même parcours avec le lecteur d'écran **NVDA**, qu'un test automatique ne remplace pas.
La salle d'entretien vidéo n'est pas dans la liste d'axe-core. Les écrans sont vérifiés en largeur ordinateur, pas en mobile.

## Écarts trouvés et corrigés

| Critère | Écart | Correction |
|---|---|---|
| 1.4.3 Contraste | Texte discret (3,8:1), badge bleu (3,9:1) et badge vert (4,3:1) sous 4,5:1 sur les zones colorées du thème clair | Couleurs foncées : 4,8:1, 4,7:1 et 5,0:1 |
| 2.4.3 Ordre du focus | Au changement de page, le focus restait dans la navigation | Le focus passe au contenu principal, sauf si un champ l'a déjà pris |
| 2.4.3 Ordre du focus | Échap fermait le menu du compte en perdant le focus | Le focus revient au bouton |
| 4.1.2 Nom, rôle, valeur | Menu du compte et notifications annoncés `menu`, sans la navigation aux flèches attendue | Rôles retirés : ce sont des listes de liens et de boutons, avec `aria-expanded` |
| 4.1.2 Nom, rôle, valeur | `aria-label` ignoré sur deux `div` (chargement, étiquettes ajoutées) | Rôles `status` et `group` |
| 1.3.1 Information et relations | Deux pages de retour de connexion sans titre `h1` en cas d'erreur | Titre ajouté |
| 3.1.1 Langue de la page | Interface en anglais (FE-UI-01) | `lang="en"` sur le document |
| 1.4.3 Contraste | Initiales des avatars (3,5:1 au début du dégradé), liens (4,4:1) et avertissements (4,1:1) sur les zones colorées, code de la page 404 et étoiles vides (1,4:1) | Couleurs foncées |
| 1.3.1 Information et relations | « Modifier l'offre » sans titre `h1` quand l'offre est clôturée | Titre toujours affiché |
| 1.4.10 Redistribution | Boutons de langue et de thème hors de la barre latérale | Ils passent à la ligne |

## Points vérifiés sans écart

- Chaque champ a un libellé ; aide et erreur sont reliées par `aria-describedby`, l'erreur est annoncée (`role="alert"`).
- Aucun bouton sans nom, aucune image sans `alt`, aucune vidéo sans titre.
- Lien « Aller au contenu », focus visible, zoom du navigateur autorisé.
- Le glisser-déposer (pipeline, photos, étapes) a toujours des boutons équivalents ; les lignes cliquables répondent au clavier.
- Thème sombre : textes entre 5,4:1 et 13,5:1.

## Pour terminer

Faire le parcours inscription → recherche → candidature avec NVDA et noter ici le résultat (date, version, écarts).
