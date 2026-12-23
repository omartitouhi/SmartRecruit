# Audit d'accessibilité — WCAG 2.1 AA (FE-UI-04)

Date : 23 décembre 2026. Périmètre : tous les écrans de `frontend/src`.

## Méthode, et ce qui n'a pas été fait

Cet audit est une **relecture du code** : un script a parcouru l'arbre syntaxique de chaque composant (champs sans
libellé, boutons sans nom, images sans alternative, éléments cliquables à la souris seulement, titres de page), et les
contrastes ont été calculés à partir des variables de `styles/tokens.css` et `styles/dark.css`.

Restent à faire, donc **la conformité n'est pas encore prouvée** :

- **axe-core dans les tests** : la dépendance (`axe-core` ou `vitest-axe`) n'est pas installée ;
- **parcours réel au clavier et avec NVDA** (inscription, recherche, candidature) ;
- contrastes mesurés à l'écran : les panneaux translucides sont ici estimés sur les fonds les plus défavorables.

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

## Points vérifiés sans écart

- Chaque champ a un libellé ; aide et erreur sont reliées par `aria-describedby`, l'erreur est annoncée (`role="alert"`).
- Aucun bouton sans nom, aucune image sans `alt`, aucune vidéo sans titre.
- Lien « Aller au contenu », focus visible, zoom du navigateur autorisé.
- Le glisser-déposer (pipeline, photos, étapes) a toujours des boutons équivalents ; les lignes cliquables répondent au clavier.
- Thème sombre : textes entre 5,4:1 et 13,5:1.

## Pour terminer

1. Installer `axe-core` en dépendance de développement et l'exécuter sur les pages principales dans Vitest.
2. Faire le parcours inscription → recherche → candidature au clavier seul, puis avec NVDA, et noter ici le résultat.
