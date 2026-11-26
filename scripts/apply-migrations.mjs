// Applique les fichiers de supabase/migrations non encore enregistrés, dans l'ordre,
// puis les inscrit dans supabase_migrations.schema_migrations (synchro avec le CLI).
// Usage : node scripts/apply-migrations.mjs
import { readdirSync, readFileSync } from "node:fs";
import { query, dollar } from "./supabase-query.mjs";

const dir = new URL("../supabase/migrations/", import.meta.url);
await query(`create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (
    version text not null primary key, statements text[], name text);`);
const faites = new Set((await query("select version from supabase_migrations.schema_migrations")).map(r => r.version));

for (const f of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
  const [, version, name] = f.match(/^(\d+)_(.+)\.sql$/);
  if (faites.has(version)) { console.log(`déjà appliquée : ${f}`); continue; }
  const sql = readFileSync(new URL(f, dir), "utf8");
  // Une seule requête : la migration et son enregistrement réussissent ou échouent ensemble.
  await query(`${sql}\n;\ninsert into supabase_migrations.schema_migrations (version, name, statements)
    values ('${version}', '${name}', array[${dollar(sql)}]);`);
  console.log(`appliquée : ${f}`);
}
