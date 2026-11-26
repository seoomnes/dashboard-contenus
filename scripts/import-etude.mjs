// Importe ou met à jour l'étude d'une école (table etudes) à partir d'un fichier JSON,
// via l'API de gestion Supabase (HTTPS). Idempotent : une ligne par école, remplacée à chaque import.
//
// Usage : node scripts/import-etude.mjs <ecole> <fichier.json> [--nom "Nom affiché"]
//   <ecole>  code de l'école (inseec, heip, ium, ece, supdepub...)
//   --nom    crée l'école dans la table ecoles si elle n'existe pas encore
//            (il faut aussi l'ajouter à ECOLES et au sélecteur d'index.html)
//
// Format attendu du JSON (celui de l'ancienne constante ALL, pour une école) :
//   { ecole, site, gsc, sourceText, prios: [...], items: [...], kws: {...}, top10: [...] }
// Ne committez jamais les fichiers d'étude dans le dépôt.
import { readFileSync } from "node:fs";
import { query, dollar } from "./supabase-query.mjs";

const args = process.argv.slice(2);
const iNom = args.indexOf("--nom");
const nom = iNom >= 0 ? args.splice(iNom, 2)[1] : null;
const [ecole, fichier] = args;
if (!ecole || !fichier) {
  console.error('Usage : node scripts/import-etude.mjs <ecole> <fichier.json> [--nom "Nom affiché"]');
  process.exit(1);
}
if (!/^[a-z0-9-]+$/.test(ecole)) { console.error("Code d'école invalide (minuscules, chiffres, tirets)."); process.exit(1); }

let etude;
try { etude = JSON.parse(readFileSync(fichier, "utf8")); }
catch (e) { console.error("Lecture du JSON impossible : " + e.message); process.exit(1); }
if (!etude || typeof etude !== "object" || Array.isArray(etude)) { console.error("Le JSON doit être un objet."); process.exit(1); }

// Contrôle de forme : ce que le dashboard lit (voir index.html).
const erreurs = [];
if (typeof etude.ecole !== "string" || !etude.ecole) erreurs.push("ecole (texte) manquant");
if (!Array.isArray(etude.items)) erreurs.push("items (tableau) manquant");
else etude.items.forEach((it, n) => { if (!it || typeof it.id !== "string" || !it.id) erreurs.push(`items[${n}].id manquant`); });
if (etude.kws != null && (typeof etude.kws !== "object" || Array.isArray(etude.kws))) erreurs.push("kws doit être un objet {id: [...]}");
if (etude.top10 != null && !Array.isArray(etude.top10)) erreurs.push("top10 doit être un tableau");
if (etude.prios != null && !Array.isArray(etude.prios)) erreurs.push("prios doit être un tableau");
if (erreurs.length) { console.error("JSON refusé :\n - " + erreurs.slice(0, 10).join("\n - ")); process.exit(1); }
for (const [k, v] of [["kws", {}], ["top10", []], ["prios", []], ["site", ""], ["sourceText", ""]]) if (etude[k] == null) etude[k] = v;
if (etude.gsc === undefined) etude.gsc = null;

const existe = (await query(`select 1 from public.ecoles where code = ${dollar(ecole)}`)).length > 0;
if (!existe) {
  if (!nom) { console.error(`École « ${ecole} » inconnue. Relancez avec --nom "Nom affiché" pour la créer.`); process.exit(1); }
  await query(`insert into public.ecoles (code, nom) values (${dollar(ecole)}, ${dollar(nom)})`);
  console.log(`École créée : ${ecole} (${nom})`);
}

await query(`insert into public.etudes (ecole, data, "at") values (${dollar(ecole)}, ${dollar(JSON.stringify(etude))}::jsonb, now())
  on conflict (ecole) do update set data = excluded.data, "at" = excluded."at"`);

const [r] = await query(`select jsonb_array_length(data->'items') items, (select count(*) from jsonb_object_keys(data->'kws'))::int kws,
  jsonb_array_length(data->'top10') top10, pg_column_size(data) octets from public.etudes where ecole = ${dollar(ecole)}`);
console.log(`Étude « ${ecole} » enregistrée : ${r.items} contenus, ${r.kws} jeux de mots-clés, ${r.top10} mots-clés témoins (${Math.round(r.octets / 1024)} Ko).`);
