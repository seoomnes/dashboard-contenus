# Dashboard de suivi des contenus SEO d'Omnes Education

Dashboard de pilotage de la production de contenus SEO pour les écoles du groupe Omnes Education : **INSEEC**, **HEIP** et **IUM** (ECE et Sup de Pub sont annoncées « bientôt » dans le sélecteur).

Le projet est un fichier HTML autonome (`index.html`), exporté depuis un artefact claude.ai. Il contient le code et le style ; les données d'étude de chaque école sont dans la table Supabase `etudes` (lecture après connexion). Le suivi partagé (statuts, dates, consignes, etc.) était jusqu'ici stocké via `window.claude` ; voir [MIGRATION.md](MIGRATION.md) pour le passage prévu à Vercel + Supabase.

## Objectif

Suivre, école par école, l'avancement de la production des contenus issus de l'étude SEO :

- les pages à **optimiser** (scénario `opt`) et les pages à **créer** (scénario `cre`) ;
- le circuit de production : À planifier, Planifié, Brief envoyé, En rédaction, En validation école, Mis en ligne, Reporté ;
- les briefs SEO/GEO, le contrôle qualité des textes livrés et la performance Search Console avant / après mise en ligne ;
- les consignes éditoriales de chaque école (kit média, brand kit, templates de page).

L'école se choisit dans le sélecteur en haut de page (ou par l'ancre d'URL : `#inseec`, `#heip`, `#ium`). Le type de contenu se choisit via les axes : **Conversion SEO** (actif), **Éditorial** (V2, à venir) et **Discover & News**.

## Onglets et fonctions

| Onglet | Contenu |
|---|---|
| **Vue d'ensemble** | Pipeline de production par statut (clic sur une étape pour filtrer), indicateurs clés, objectifs de production (minimum / maximum par mois pour les pages à optimiser et à créer), génération du **planning automatique** des mises en ligne, tableau des contenus avec filtres (scénario, priorité, thème, statut) et fiche détaillée de chaque contenu. |
| **Calendrier** | Vue calendaire des dates de livraison et de mise en ligne prévues, alimentée par le planning automatique et les dates saisies. |
| **Performance** | Données Search Console : comparaison **avant / après mise en ligne** (fenêtre de 28 ou 90 jours) ou **relevé actuel vs étude**, suivi des 10 mots-clés témoins (position actuelle, avant puis après), tableau par contenu. Bouton « Actualiser depuis Search Console ». Les requêtes de marque sont exclues (mesure hors marque). |
| **Kit média & consignes** | Standard de brief SEO/GEO (Pixalione), **brand kit** de l'école (ton of voice, cibles, personas, concurrents, import de documents Word `.docx`), **templates de page** (page de référence, structure Hn, données structurées, modules GEO) et **consignes** de l'école (termes interdits, vocabulaire, retours). |
| **Historique** | Les 300 dernières modifications (contenus, briefs, kit, contrôles qualité), de la plus récente à la plus ancienne, avec l'auteur. |
| **Discover & News** (axe du même nom) | Pour chaque école, présence et performance de Discover et de Google News : import d'un export Search Console (Excel ou CSV) ou actualisation via le connecteur. |

Fonctions transverses de la fiche d'un contenu :

- modification du statut, du responsable, du rédacteur, des dates (livraison, mise en ligne), du template, du lien de brief, de l'URL finale et d'un commentaire ;
- **brief SEO/GEO** structuré en 5 blocs (mot-clé, balisage, gap sémantique, maillage interne, modules GEO), avec application de la structure d'un template et copie du brief pour l'agence ou l'outil IA ;
- **contrôle qualité** d'un texte livré (import de fichier ou collage) avec score de conformité au brief ;
- règle de gestion : une page à créer doit avoir son template avant de passer en « Brief envoyé » ou au-delà.

Les droits sont gérés côté plateforme : un lecteur voit tout en lecture seule, un éditeur peut modifier. Les noms des auteurs affichés dans l'historique proviennent des profils utilisateurs.

## Structure des données par école

Les données d'étude (liste des contenus, mots-clés, priorités, URL du site Search Console, top 10 des mots-clés témoins) ne sont **plus dans `index.html`** : elles sont stockées dans la table Supabase `etudes` (une ligne par école, colonne `data` jsonb), lisibles par les membres de l'école et les admins, modifiables par les admins seulement. Le dashboard charge l'étude de l'école choisie après connexion.

Pour importer ou mettre à jour l'étude d'une école (par exemple ECE ou Sup de Pub), à partir d'un fichier JSON au format de l'ancienne constante `ALL` (`ecole`, `site`, `gsc`, `sourceText`, `prios`, `items`, `kws`, `top10`) :

```bash
node scripts/import-etude.mjs <ecole> chemin/vers/etude.json [--nom "Nom affiché"]
```

Le script utilise `SUPABASE_ACCESS_TOKEN` et `SUPABASE_PROJECT_REF` (API de gestion, HTTPS). `--nom` crée l'école si elle n'existe pas ; il faut alors aussi l'ajouter à `ECOLES` et au sélecteur d'`index.html`. Ne committez pas les fichiers d'étude.

Le suivi vivant est stocké sous un préfixe `ecoles/<ecole>` où `<ecole>` vaut `inseec`, `heip` ou `ium`.

| Chemin | Type | Contenu |
|---|---|---|
| `ecoles/<ecole>/items/<id>` | collection | Surcouche de suivi d'un contenu (`id` du type `OPT-001`) : `statut`, `resp`, `redacteur`, `livraison`, `mel` (mise en ligne), `template`, `brief`, `urlFinale`, `commentaire`, plus `by` et `at`. Elle s'applique par-dessus les données d'étude. |
| `ecoles/<ecole>/briefs/<id>` | collection | Brief SEO/GEO d'un contenu (mot-clé, balisage, gap sémantique, maillage, modules GEO), `by`, `at`. |
| `ecoles/<ecole>/kit/<id>` | collection | Consignes de l'école (titre, texte, catégorie), `by`, `at`. |
| `ecoles/<ecole>/brandkit/blocs` | document | Blocs du brand kit : `ton`, `cibles`, `personas`, concurrents, etc. |
| `ecoles/<ecole>/brandkit/<id>` | collection | Documents Word importés (`kind: "doc"`, `titre`, `html` nettoyé), `by`, `at`. |
| `ecoles/<ecole>/templates/<id>` | collection | Templates de page (nom, page de référence, structure Hn, données structurées, modules GEO). |
| `ecoles/<ecole>/qc/<id>` | collection | Dernier contrôle qualité d'un contenu : `ok`, `warn`, `ko`, `total`, `words`, `fichier`, `at`, `by`. |
| `ecoles/<ecole>/perf/latest` | document | Dernier relevé Search Console : période, `pages` suivies, `queries` des mots-clés témoins, `by`, `at`. |
| `ecoles/<ecole>/perf/avantapres` | document | Comparaison avant / après par contenu (`items`) et par mot-clé témoin (`kws`), fenêtre `win`, `by`, `at`. |
| `ecoles/<ecole>/medias/discover` et `.../news` | collection | Série quotidienne (`series`), 50 premières pages (`pages`), totaux, `source` (`gsc` ou `import`), `fichier`, `by`, `at`. |
| `ecoles/<ecole>/config/objectifs` | document | Objectifs de production : `opt` et `cre` (min / max par mois), `debut`, `by`, `at`. |
| `ecoles/<ecole>/config/planning` | document | Planning automatique : `dates` par contenu, `debut`, `obj`, `by`, `at`. |
| `ecoles/<ecole>/history/<id>` | collection | Journal : `kind` (`item`, `brief`, `kit`, `qc`), `item`, `sujet`, `changes[]` (`field`, `from`, `to`), `by`, `at`. Lecture triée par `at` décroissant, limitée à 300. |

Les champs `by` (identifiant de l'auteur) et `at` (date ISO) sont ajoutés à chaque écriture.

## Utilisation

Servir le dossier en local (`python3 -m http.server 3000`) puis ouvrir `http://localhost:3000`. Le dashboard demande une connexion e-mail + mot de passe (compte créé par un admin avec `scripts/creer-utilisateur.mjs`, qui ajoute aussi la ligne `membres`) ; l'étude et le suivi sont lus après connexion. Le déploiement et Search Console sont décrits dans [MIGRATION.md](MIGRATION.md).

Dépendances chargées à la demande depuis un CDN : `mammoth` (import `.docx`) et `xlsx` (import des exports Discover / News).

## Comptes utilisateurs

Les inscriptions sont fermées : seuls les administrateurs créent des comptes (mot de passe de 10 caractères minimum, compte confirmé d'office).

```bash
node scripts/creer-utilisateur.mjs <email> <ecole> <role> <nom>   # role : lecteur | editeur | admin
node scripts/creer-utilisateur.mjs <email> --reset                # régénère le mot de passe
```

Le mot de passe généré est affiché une seule fois. La clé `service_role` est lue à l'exécution via l'API de gestion (variables `SUPABASE_ACCESS_TOKEN` et `SUPABASE_PROJECT_REF`) et n'est jamais écrite ni affichée. Chaque utilisateur peut changer son mot de passe depuis l'en-tête (« Changer mon mot de passe »).

## Publication et cache

GitHub Pages sert chaque fichier avec un cache d'environ 10 minutes. `index.html` charge `supabase-adapter.js` et `vendor/...` avec un paramètre `?v=` : **changez-le dans index.html à chaque modification de ces deux fichiers** pour qu'aucune ancienne copie ne soit réutilisée.
