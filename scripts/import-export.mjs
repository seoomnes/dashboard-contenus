// Importe export-db.zip (export claude.ai : ecoles/<ecole>/<collection>/<id>.json)
// dans Supabase via l'API de gestion (HTTPS). Idempotent : peut être relancé sans doublon.
//   - collection "history" -> table history (id déterministe dérivé du chemin)
//   - toute autre collection -> table documents (upsert sur ecole, collection, doc_id)
// Les champs "at" et "by" sortent de data pour alimenter les colonnes du même nom.
// "by" n'étant pas un UUID Supabase (identifiant claude.ai), la colonne reste null et
// l'ancien identifiant est conservé dans data._by_claude.
// Usage : node scripts/import-export.mjs [chemin/vers/export-db.zip]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { query, dollar } from "./supabase-query.mjs";

const zip = process.argv[2] ?? new URL("../export-db.zip", import.meta.url).pathname;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lire = (args) => execFileSync("unzip", args, { encoding: "utf8", maxBuffer: 1 << 28 });

const chemins = lire(["-Z1", zip]).split("\n").filter(p => /\/ecoles\/[^/]+\/[^/]+\/[^/]+\.json$/.test(p));
const lignes = chemins.map(chemin => {
  const [, ecole, collection, nom] = chemin.match(/\/ecoles\/([^/]+)\/([^/]+)\/([^/]+)\.json$/);
  const { at, by, ...data } = JSON.parse(lire(["-p", zip, chemin]));
  const byUuid = typeof by === "string" && UUID.test(by) ? by : null;
  if (by && !byUuid) data._by_claude = by;
  return { ecole, collection, doc_id: nom, data, at: at ?? null, by: byUuid };
});

const sqlAt = (at) => (at ? `${dollar(at)}::timestamptz` : "now()");
const sqlBy = (by) => (by ? `'${by}'::uuid` : "null");
const sqlData = (d) => `${dollar(JSON.stringify(d))}::jsonb`;

const stmts = [];
for (const l of lignes) {
  if (l.collection === "history") {
    const id = createHash("md5").update(`${l.ecole}/${l.collection}/${l.doc_id}`).digest("hex")
      .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
    stmts.push(`insert into public.history (id, ecole, data, "by", "at")
      values ('${id}', '${l.ecole}', ${sqlData(l.data)}, ${sqlBy(l.by)}, ${sqlAt(l.at)})
      on conflict (id) do update set data = excluded.data, "by" = excluded."by", "at" = excluded."at";`);
  } else {
    stmts.push(`insert into public.documents (ecole, collection, doc_id, data, "by", "at")
      values ('${l.ecole}', '${l.collection}', '${l.doc_id}', ${sqlData(l.data)}, ${sqlBy(l.by)}, ${sqlAt(l.at)})
      on conflict (ecole, collection, doc_id) do update
        set data = excluded.data, "by" = excluded."by", "at" = excluded."at";`);
  }
}

await query(stmts.join("\n"));
const nbHistory = lignes.filter(l => l.collection === "history").length;
console.log(`${lignes.length} fichiers traités : ${lignes.length - nbHistory} documents, ${nbHistory} history`);
