// Crée un compte (e-mail + mot de passe) ou régénère son mot de passe.
//
// Usage :
//   node scripts/creer-utilisateur.mjs <email> <ecole> <role> <nom>
//   node scripts/creer-utilisateur.mjs <email> --reset
//
//   <ecole>  code de l'école (inseec, heip, ium...)
//   <role>   lecteur | editeur | admin
//   <nom>    nom affiché (plusieurs mots possibles, sans guillemets)
//   --reset  régénère le mot de passe d'un compte existant (école, rôle et nom, s'ils sont
//            fournis, sont aussi mis à jour)
//
// Variables d'environnement : SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF (comme les autres scripts).
// La clé service_role est récupérée via l'API de gestion à chaque exécution, gardée en mémoire,
// jamais écrite sur le disque ni affichée. Le mot de passe généré est affiché une seule fois.
import { randomInt } from "node:crypto";
import { query, dollar } from "./supabase-query.mjs";

const ROLES = ["lecteur", "editeur", "admin"];
const args = process.argv.slice(2);
const reset = args.includes("--reset");
const [email, ecole, role, ...reste] = args.filter(a => a !== "--reset");
const nom = reste.join(" ").trim();

function usage(msg) {
  if (msg) console.error(msg + "\n");
  console.error("Usage : node scripts/creer-utilisateur.mjs <email> <ecole> <role> <nom>\n        node scripts/creer-utilisateur.mjs <email> --reset");
  process.exit(1);
}
if (!email || !/^\S+@\S+\.\S+$/.test(email)) usage("Adresse e-mail manquante ou invalide.");
if (!reset || ecole || role) {
  if (!ecole || !/^[a-z0-9-]+$/.test(ecole)) usage("École manquante ou invalide.");
  if (!ROLES.includes(role)) usage("Rôle invalide : lecteur, editeur ou admin.");
}
if (!reset && !nom) usage("Nom manquant.");

// Mot de passe fort : 20 caractères, tirage cryptographique, sans caractères ambigus.
function genererMotDePasse() {
  const groupes = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!#$%*+-=?@_"];
  const tous = groupes.join("");
  const c = groupes.map(g => g[randomInt(g.length)]);
  while (c.length < 20) c.push(tous[randomInt(tous.length)]);
  for (let i = c.length - 1; i > 0; i--) { const j = randomInt(i + 1); [c[i], c[j]] = [c[j], c[i]]; }
  return c.join("");
}

async function cleServiceRole() {
  const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = process.env;
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys?reveal=true`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Récupération des clés impossible (API ${res.status}).`);
  const keys = await res.json();
  const k = keys.find(k => k.name === "service_role") || keys.find(k => k.type === "secret");
  if (!k || !k.api_key) throw new Error("Clé service_role introuvable.");
  return k.api_key;
}

async function authAdmin(cle, method, path, body) {
  const res = await fetch(`https://${process.env.SUPABASE_PROJECT_REF}.supabase.co/auth/v1/admin${path}`, {
    method,
    headers: { apikey: cle, Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`API Auth ${res.status} : ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

try {
  const mail = email.trim().toLowerCase();
  const existant = await query(`select id, raw_user_meta_data ->> 'nom' as nom from auth.users where lower(email) = ${dollar(mail)}`);
  const user = existant[0] || null;

  if (reset && !user) usage("Aucun compte avec cette adresse : lancez la commande sans --reset pour le créer.");
  if (!reset && user) usage("Ce compte existe déjà : ajoutez --reset pour régénérer son mot de passe.");

  if (ecole) {
    const ok = await query(`select 1 from public.ecoles where code = ${dollar(ecole)}`);
    if (!ok.length) usage(`École inconnue : ${ecole}.`);
  }

  const cle = await cleServiceRole();
  const motDePasse = genererMotDePasse();
  let id;
  if (user) {
    await authAdmin(cle, "PUT", `/users/${user.id}`, {
      password: motDePasse, email_confirm: true,
      ...(nom ? { user_metadata: { nom } } : {}),
    });
    id = user.id;
  } else {
    const created = await authAdmin(cle, "POST", "/users", {
      email: mail, password: motDePasse, email_confirm: true, user_metadata: { nom },
    });
    id = created.id;
  }

  const nomFinal = nom || (user && user.nom) || "";
  await query(`insert into public.profils (id, nom, email) values (${dollar(id)}::uuid, ${dollar(nomFinal)}, ${dollar(mail)})
    on conflict (id) do update set nom = case when excluded.nom <> '' then excluded.nom else public.profils.nom end, email = excluded.email`);
  if (ecole) {
    await query(`insert into public.membres (user_id, ecole, role) values (${dollar(id)}::uuid, ${dollar(ecole)}, ${dollar(role)})
      on conflict (user_id, ecole) do update set role = excluded.role`);
  }

  console.log(`${reset ? "Mot de passe régénéré" : "Compte créé"} : ${mail}${ecole ? ` (${ecole}, ${role})` : ""}`);
  console.log(`Mot de passe (affiché une seule fois) : ${motDePasse}`);
} catch (e) {
  console.error("Erreur : " + e.message);
  process.exit(1);
}
