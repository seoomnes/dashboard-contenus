// Exécute du SQL via l'API de gestion Supabase (HTTPS), sans connexion Postgres directe.
// Variables d'environnement requises : SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF.
export async function query(sql) {
  const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = process.env;
  if (!token || !ref) throw new Error("SUPABASE_ACCESS_TOKEN et SUPABASE_PROJECT_REF sont requis");
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`API ${res.status} : ${text.slice(0, 800)}`);
  return JSON.parse(text);
}

// Littéral SQL sûr via dollar-quoting avec une balise absente du contenu.
export function dollar(str) {
  let tag = "q", i = 0;
  while (str.includes(`$${tag}$`)) tag = `q${++i}`;
  return `$${tag}$${str}$${tag}$`;
}
