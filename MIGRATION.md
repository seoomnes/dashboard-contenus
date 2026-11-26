# Migration vers Vercel + Supabase

`index.html` dépend de l'objet `window.claude`, fourni uniquement par claude.ai. Il est utilisé à **quatre endroits** (lignes 1749 à 1753), via `window.claude.use("<service>")`, pour trois services : `db`, `user` et `mcp`. Tout le reste du code passe ensuite par les objets `S.db`, `S.user` et `S.mcp` (numéros de ligne indicatifs, à relire après tout changement du fichier).

## 1. Inventaire des usages de `window.claude`

| Ligne | Appel | Rôle |
|---|---|---|
| 1749 | `!window.claude \|\| !window.claude.use` | Détecte l'absence de la plateforme : bandeau « suivi partagé indisponible » et mode lecture seule sur les données d'étude. |
| 1751 | `window.claude.use("mcp")` | Récupère le client MCP, stocké dans `S.mcp`. Sa présence active les boutons d'actualisation Search Console. |
| 1753 | `window.claude.use("db")` et `window.claude.use("user")` | Récupèrent la base partagée (`S.db`) et l'utilisateur courant (`S.user`). |

### 1.1 `db` (base partagée) : `S.db`

API de type Firestore : `db.doc(chemin)`, `db.collection(chemin)`, `.set`, `.add`, `.delete`, `.onSnapshot`, `.orderBy().limit()`. Tous les chemins sont préfixés par `P = "ecoles/" + SCHOOL` (ligne 499).

**Lecture en temps réel** : `subscribe()` (lignes 1708 à 1732), rappelée à chaque changement d'école (`switchSchool`, ligne 1737). Elle ouvre 10 abonnements `onSnapshot` :

| Chemin | Variable d'état | Alimente |
|---|---|---|
| `items` | `S.edits` | Statuts et champs de suivi, tableau et fiches. Le premier snapshot non issu du cache passe `S.loaded` à vrai. |
| `brandkit` | `S.bk`, `S.bkDocs` | Brand kit (document `blocs`) et documents importés. |
| `config` | `S.obj`, `S.plan` | Documents `objectifs` et `planning`. |
| `qc` | `S.qc` | Contrôles qualité. |
| `templates` | `S.tpl` | Templates de page. |
| `kit` | `S.kit` | Consignes de l'école. |
| `history` (`orderBy("at","desc").limit(300)`) | `S.hist` | Onglet Historique. |
| `briefs` | `S.briefs` | Briefs SEO/GEO. |
| `perf/latest` | `S.perf` | Relevé Search Console courant. |
| `medias` | `S.med` | Discover et Google News. |
| `perf/avantapres` | `S.ba` | Comparaison avant / après. |

**Écritures** :

| Ligne(s) | Fonction | Opération |
|---|---|---|
| 582 | enregistrement des objectifs | `doc(config/objectifs).set` |
| 605-606 | planning automatique | `doc(config/planning).set` + `history.add` |
| 823, 832-833 | templates | `doc(templates/<id>).delete` / `.set` / `collection(templates).add` + `history.add` |
| 865-867 | application d'un template à un brief | `doc(briefs/<id>).set` + `history.add` |
| 976-978 | enregistrement d'un brief | `doc(briefs/<id>).set` + `history.add` |
| 1024-1026 | `persist()` : modification d'un contenu | `doc(items/<id>).set` + `history.add` |
| 1189 | `refreshGsc()` | `doc(perf/latest).set`, `doc(perf/avantapres).set` |
| 1344-1346 | brand kit (blocs) | `doc(brandkit/blocs).set` + `history.add` |
| 1459-1460 | contrôle qualité | `doc(qc/<id>).set` + `history.add` |
| 1488-1489, 1500 | documents Word du brand kit | `collection(brandkit).add`, `doc(brandkit/<id>).delete` |
| 1547-1556 | consignes (kit) | `doc(kit/<id>).set`, `collection(kit).add`, `.delete` + `history.add` |
| 1610, 1627 | `saveMed()` | `doc(medias/<discover\|news>).set` + `history.add` |

**Gestion d'erreur** : le code teste `e.code === "revoked"` (lignes 1757, 1713) et `e.code === "invalid_argument"` (lignes 582, 1031) pour basculer en lecture seule (`S.canWrite = false`) avec le message « Vous n'avez pas les droits de modification ».

### 1.2 `user` : `S.user`

| Ligne | Appel | Rôle |
|---|---|---|
| 1755 | `user.id()` | Identifiant de l'utilisateur, stocké dans `S.uid` et écrit dans le champ `by` de chaque document. |
| 1755 | `user.can("data.write")` | Droit d'écriture : `S.canWrite` (`true`, `false` ou `null` si inconnu). Pilote tous les états « lecture seule » de l'interface. |
| 1746 | `user.profiles(ids)` | Résolution des identifiants `by` en noms affichables (`S.names`), pour l'historique, le planning, la performance, le brand kit et les médias. Retombe sur « Quelqu'un ». |

### 1.3 `mcp` : `S.mcp`

Client du connecteur Search Console (serveur `GSC-MCP`, outil `search_analytics`, compte `compte1`, site `DATA.gsc` par école ; ligne 502). Appels `S.mcp.callTool(serveur, outil, arguments, {cache:false})` :

| Ligne | Fonction | Ce qu'elle fait |
|---|---|---|
| 1141 | `gscPages()` (appelée par `refreshGsc` et `gscQueries`) | Interroge `search_analytics` par `page` ou par `query` (`row_limit` 25000, repli à 5000 sur `tool_error`, une reprise sur erreur `retryable`). Paramètres : `start_date`, `end_date`, `dimensions`, `query_regex` (mots-clés témoins), `query_exclude_regex` (requêtes de marque, voir `BRAND`). Type de recherche : **web** (valeur par défaut, aucun `search_type` envoyé). |
| 1159 | `refreshGsc()` | Orchestre le relevé actuel, les périodes avant / après de chaque contenu mis en ligne et les mots-clés témoins ; enregistre `perf/latest` et `perf/avantapres`. |
| 1635 | `refreshMed(key)` | Pour Discover (`search_type: "discover"`) et Google News (`search_type: "googleNews"`) : deux appels par type, `dimensions: "date"` (1000 lignes) puis `"page"` (50 lignes), sur 16 mois. Enregistre `medias/<key>` avec `source: "gsc"`. |
| 1197, 1233, 1238, 1632, 1682 | divers | `S.mcp` sert uniquement de drapeau pour afficher ou masquer les boutons et messages. |

Le format de réponse est parsé par `parseGsc()` (lignes ~1125) : texte en colonnes séparées par `|` (clics, impressions, CTR, position, clé). Les erreurs sont traduites par `gscErrorText()` (codes `needs_reauth`, `server_not_connected`, `selection_required`, `not_in_manifest`, `approval_required`, `consent_required`, `blocked_by_policy`, `server_unavailable`, `tool_error`).

## 2. Remplacement par Supabase

### 2.1 Principe

Ajouter une fine couche d'adaptation (`supabase-adapter.js`, chargée avant le script principal) qui expose **la même interface** que `window.claude.use("db" | "user")`. Le reste du code d'`index.html` reste alors inchangé : seule l'initialisation (lignes 1749 à 1759) est modifiée pour utiliser le client Supabase (`@supabase/supabase-js`) à la place de `window.claude`.

### 2.2 Tables

Plutôt que 13 tables, une table par type de document, toujours avec la colonne `ecole`. Les `id` des documents sont conservés (`OPT-001`, `latest`, `blocs`, etc.).

```sql
-- Droits : une ligne par utilisateur et par école
create table membres (
  user_id uuid references auth.users on delete cascade,
  ecole text not null check (ecole in ('inseec','heip','ium')),
  role text not null check (role in ('lecteur','editeur','admin')),
  primary key (user_id, ecole)
);

create table profils (
  user_id uuid primary key references auth.users on delete cascade,
  nom text not null
);

-- Une table "documents" générique couvre items, briefs, kit, brandkit,
-- templates, qc, perf, medias et config
create table documents (
  ecole text not null,
  collection text not null,   -- items | briefs | kit | brandkit | templates | qc | perf | medias | config
  id text not null,           -- OPT-001, latest, blocs, objectifs, discover, ...
  data jsonb not null default '{}',
  by uuid references auth.users,
  at timestamptz not null default now(),
  primary key (ecole, collection, id)
);

create table history (
  id uuid primary key default gen_random_uuid(),
  ecole text not null,
  kind text,                  -- item | brief | kit | qc
  item text,
  sujet text,
  changes jsonb not null default '[]',
  by uuid references auth.users,
  at timestamptz not null default now()
);
create index on history (ecole, at desc);
```

Correspondance avec le code actuel :

| Chemin actuel | Supabase |
|---|---|
| `ecoles/<e>/items/<id>` | `documents` (`ecole=<e>`, `collection='items'`, `id=<id>`) |
| `ecoles/<e>/briefs`, `kit`, `brandkit`, `templates`, `qc`, `medias`, `perf`, `config` | `documents`, même schéma |
| `ecoles/<e>/history` | `history` (`order by at desc limit 300`) |
| `collection(...).add(...)` | `insert` avec `id` généré (`gen_random_uuid()::text`) |
| `doc(...).set(...)` | `upsert` sur `(ecole, collection, id)` |
| `doc(...).delete()` | `delete` |

Les champs `by` et `at` du code actuel passent dans les colonnes du même nom. L'adaptateur les remplit à partir de `data`, ou les laisse au serveur.

### 2.3 Temps réel (`onSnapshot`)

Remplacer chaque `onSnapshot` par un abonnement **Supabase Realtime** (`supabase.channel(...).on('postgres_changes', { table, filter: 'ecole=eq.<e>' }, ...)`), précédé d'un `select` initial pour le premier état. Activer la réplication Realtime sur `documents` et `history`. À chaque changement d'école, se désabonner (`removeChannel`) : c'est déjà le rôle du tableau `U` dans `subscribe()`. L'adaptateur renvoie des objets `snap.docs[].id / .data() / .exists` et `snap.metadata.fromCache = false`.

### 2.4 Authentification par e-mail et mot de passe

- Activer le fournisseur **Email** de Supabase Auth avec mot de passe (10 caractères minimum), lien magique désactivé.
- Écran de connexion : e-mail + mot de passe, `supabase.auth.signInWithPassword({ email, password })`, messages d'erreur en français ; changement de mot de passe via `updateUser({ password })`.
- Restreindre les inscriptions : liste blanche des domaines Omnes, ou création des comptes par un admin uniquement (`scripts/creer-utilisateur.mjs`, API admin d'Auth) ; inscription libre désactivée.
- Définir les URL de redirection autorisées (domaine Vercel et domaine personnalisé).

Remplacement de l'API `user` :

| Aujourd'hui | Demain |
|---|---|
| `user.id()` | `(await supabase.auth.getUser()).data.user.id` |
| `user.can("data.write")` | `true` si `membres.role in ('editeur','admin')` pour l'école affichée, sinon `false`. À recalculer au changement d'école (`switchSchool`). |
| `user.profiles(ids)` | `select user_id, nom from profils where user_id in (...)`, renvoyé sous la forme `{ [id]: { name } }`. |
| `db` absent : « Connectez-vous à Claude » | Session absente : afficher l'écran de connexion. |

### 2.5 Droits par école (RLS)

Activer la Row Level Security sur `documents`, `history`, `membres` et `profils`.

```sql
alter table documents enable row level security;
alter table history  enable row level security;

create function peut_lire(e text) returns boolean language sql stable security definer as $$
  select exists (select 1 from membres where user_id = auth.uid() and ecole = e);
$$;
create function peut_ecrire(e text) returns boolean language sql stable security definer as $$
  select exists (select 1 from membres where user_id = auth.uid()
                 and ecole = e and role in ('editeur','admin'));
$$;

create policy lecture  on documents for select using (peut_lire(ecole));
create policy insertion on documents for insert with check (peut_ecrire(ecole));
create policy maj      on documents for update using (peut_ecrire(ecole)) with check (peut_ecrire(ecole));
create policy suppr    on documents for delete using (peut_ecrire(ecole));

create policy hist_lecture on history for select using (peut_lire(ecole));
create policy hist_ajout   on history for insert with check (peut_ecrire(ecole));
```

Un utilisateur peut ainsi être éditeur sur INSEEC et lecteur sur HEIP. Un refus RLS (code Postgres `42501`) doit être traduit par l'adaptateur en `{ code: "invalid_argument" }` pour conserver le comportement actuel « Vous n'avez pas les droits de modification ». La révocation en cours de session (`revoked`) correspond à une réponse 401 / 403 : à convertir de la même façon.

### 2.6 Migration des données existantes

1. Exporter le contenu actuel de la base partagée (par collection et par école) depuis l'artefact claude.ai.
2. Le transformer en lignes `documents` et `history`, puis l'importer (`copy` ou script Node avec la clé `service_role`, jamais exposée au navigateur).
3. Créer les utilisateurs, leurs `profils` (nom affiché) et leurs `membres`.
4. Remplacer les identifiants `by` historiques (identifiants claude.ai) par les `user_id` Supabase correspondants, ou les conserver dans `data` pour l'affichage.

## 3. Route API Vercel pour la Search Console

Le client MCP disparaît du navigateur : les appels Search Console passent par une route serverless, qui garde les identifiants Google côté serveur.

### 3.1 Route

`api/gsc.js` (Vercel Function), appelée en `POST /api/gsc`.

Entrée (JSON) :

```json
{
  "ecole": "inseec",
  "searchType": "web",
  "startDate": "2026-01-01",
  "endDate": "2026-01-28",
  "dimensions": "page",
  "rowLimit": 25000,
  "queryRegex": null,
  "queryExcludeRegex": "\\b(inseec|omnes)\\b"
}
```

Traitement :

1. Vérifier le jeton Supabase (`Authorization: Bearer <access_token>`) avec `supabase.auth.getUser(token)`, puis vérifier que l'utilisateur est au moins `lecteur` de l'école (lecture) ; l'écriture des résultats reste faite par le navigateur, sous RLS, ce qui garantit le droit d'écriture.
2. Retrouver l'URL de la propriété Search Console de l'école (`DATA.gsc` actuel) dans une table de configuration ou une variable d'environnement.
3. Appeler l'API Google `searchanalytics.query` (`https://www.googleapis.com/webmasters/v3/sites/<site>/searchAnalytics/query`) avec un **compte de service** (ajouté en utilisateur de la propriété Search Console) ou un OAuth refresh token.
4. Traduire les paramètres :
   - `searchType` : `web` (défaut), `discover` ou `googleNews` (valeur API : `googleNews`) ;
   - `dimensions` : `page`, `query` ou `date` ;
   - `queryRegex` / `queryExcludeRegex` en `dimensionFilterGroups` avec les opérateurs `includingRegex` / `excludingRegex` sur la dimension `query` ;
   - `rowLimit` jusqu'à 25000, avec pagination `startRow` si besoin ;
   - Discover et Google News n'acceptent pas les dimensions `query` : `page` et `date` suffisent à `refreshMed`.
5. Renvoyer un JSON propre `{ rows: [{ keys, clicks, impressions, ctr, position }] }`.

### 3.2 Adaptation côté `index.html`

Remplacer `S.mcp` par un petit objet exposant `callTool`, qui appelle `/api/gsc`. Deux options :

- **Option minimale** : conserver `parseGsc` en faisant formater la réponse de la route en texte `clics | impressions | ctr | position | clé`, comme le fait le connecteur MCP actuel. Aucun changement dans `gscPages` et `refreshMed` hormis le transport.
- **Option propre** (recommandée) : renvoyer du JSON et simplifier `parseGsc` et `refreshMed`, qui découpent aujourd'hui du texte.

Dans les deux cas : renseigner `S.mcp` (ou un drapeau `S.gscDispo`) après le chargement de la session, car il conditionne l'affichage des boutons « Actualiser depuis Search Console » (lignes 1233 et 1682).

`refreshMed` enverra `searchType: "discover"` ou `"googleNews"` ; `refreshGsc` et `gscPages`, `searchType: "web"`. Le message d'erreur lié à un connecteur sans `search_type` (ligne 1646) devient sans objet.

### 3.3 Erreurs à reprendre dans `gscErrorText`

| Code actuel | Équivalent route Vercel |
|---|---|
| `needs_reauth`, `server_not_connected`, `selection_required`, `not_in_manifest`, `approval_required`, `consent_required` | Plus utilisés : à supprimer (aucune connexion par utilisateur). |
| `blocked_by_policy` | HTTP 403 (droits insuffisants ou compte de service non autorisé sur la propriété). |
| `server_unavailable` | HTTP 502 / 503 (API Google indisponible). |
| `tool_error` | HTTP 400 (paramètres rejetés par Google). |
| `retryable` + `retryAfterMs` | HTTP 429 avec en-tête `Retry-After`. |

### 3.4 Variables d'environnement Vercel

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GOOGLE_SERVICE_ACCOUNT_JSON` (ou `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`), éventuellement `GSC_SITE_INSEEC`, `GSC_SITE_HEIP`, `GSC_SITE_IUM`. Ne jamais les committer (`.env*` est dans `.gitignore`).

## 4. Déploiement et ordre conseillé

1. Créer le projet Supabase, appliquer le schéma et les politiques RLS (sections 2.2 et 2.5).
2. Activer l'authentification par mot de passe, créer les premiers utilisateurs et leurs lignes `membres`.
3. Écrire l'adaptateur `db` / `user` et remplacer l'initialisation (lignes 1749 à 1759) ; vérifier chaque onglet, école par école.
4. Migrer les données existantes (section 2.6).
5. Ajouter `api/gsc.js` et remplacer `S.mcp` (section 3).
6. Déployer sur Vercel (site statique + dossier `api/`), renseigner les variables d'environnement et les URL de redirection Supabase.
7. Recette : lecteur et éditeur sur deux écoles différentes, actualisation Search Console (web, Discover, Google News), temps réel avec deux navigateurs ouverts.

## 5. Points d'attention

- **Cache hors ligne** : le code teste `snap.metadata.fromCache`. L'adaptateur doit renvoyer `false` une fois le premier `select` terminé, sinon le bandeau « le suivi partagé ne répond pas » reste affiché.
- **Taille des documents** : les documents Word importés (`brandkit`) et les séries `medias` sont volumineux ; `jsonb` les supporte, mais éviter de les relire inutilement (sélection par colonne).
- **Concurrence** : l'application fait un `set` complet du document (surcouche `items`). Avec plusieurs éditeurs simultanés, privilégier un `update` partiel ou un champ `updated_at` pour détecter les conflits.
- **Aucun secret côté navigateur** : seules l'URL Supabase et la clé `anon` sont publiques ; la sécurité repose sur la RLS.
