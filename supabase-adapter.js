/* Adaptateur Supabase : expose les mêmes interfaces que window.claude.use("db") et use("user"),
 * pour que le code d'index.html (S.db, S.user) reste inchangé.
 *
 *   const A = SupabaseAdapter.create({ url, anonKey });
 *   A.db    : doc(chemin) / collection(chemin), chemins "ecoles/<ecole>/<collection>[/<id>]"
 *   A.user  : id(), can("data.write"), profiles(ids), setEcole(code), refreshRights()
 *   A.auth  : getSession(), onChange(cb), signInWithPassword(email, mdp), changePassword(ancien, nouveau), signOut()
 *
 * Correspondances : documents(ecole, collection, doc_id, data, by, at) pour toutes les collections,
 * history(id, ecole, data, by, at) pour "history". Les champs "by" et "at" que le code d'index.html
 * place dans ses objets sont déplacés vers les colonnes du même nom à l'écriture, et réinjectés
 * dans data() à la lecture.
 * Nécessite vendor/supabase-js-*.umd.js (global `supabase`). Aucune clé secrète ici : seule la clé
 * publique "anon" est utilisée, la sécurité repose sur la RLS.
 */
(function (global) {
  "use strict";
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const newId = () => (global.crypto && crypto.randomUUID ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); }));

  // Erreur Supabase/PostgREST -> erreur au format attendu par index.html.
  //  42501 (refus RLS)        -> invalid_argument (« Vous n'avez pas les droits de modification »)
  //  401 / JWT expiré / 403   -> revoked
  function mapError(error, status) {
    if (!error) return null;
    const code = String(error.code || "");
    let out = "unavailable";
    if (code === "42501" || /row-level security/i.test(error.message || "")) out = "invalid_argument";
    else if (status === 401 || code === "PGRST301" || code === "PGRST303" || /jwt/i.test(error.message || "")) out = "revoked";
    else if (status === 403) out = "revoked";
    else if (code === "54000" || status === 413) out = "quota_exceeded";
    const e = new Error(error.message || "Erreur Supabase");
    e.code = out; e.cause = error; return e;
  }

  function create({ url, anonKey }) {
    if (!global.supabase || !global.supabase.createClient) throw new Error("supabase-js non chargé");
    const client = global.supabase.createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: "implicit" },
    });

    let session = null;
    let ecoleCourante = null;
    let droits = null;            // [{ecole, role}] de l'utilisateur courant
    const noms = new Map();       // cache des profils

    const uid = () => (session && session.user && session.user.id) || null;
    const iso = v => { const d = new Date(v); return isNaN(d) ? null : d.toISOString(); };

    // ----- Authentification -----
    const auth = {
      async getSession() {
        const { data } = await client.auth.getSession();
        session = data.session || null; return session;
      },
      onChange(cb) {
        const { data } = client.auth.onAuthStateChange((event, s) => { session = s || null; if (!s) droits = null; cb(event, s || null); });
        return () => data.subscription.unsubscribe();
      },
      // Connexion e-mail + mot de passe. Retour : { ok:true } ou { ok:false, reason: "invalid" | "rate" | "server" | "network" }.
      async signInWithPassword(email, password) {
        let error;
        try { ({ error } = await client.auth.signInWithPassword({ email, password })); }
        catch (e) { return { ok: false, reason: "network" }; }
        if (!error) return { ok: true };
        if (error.status === 429 || /rate limit|too many/i.test(error.message || "")) return { ok: false, reason: "rate" };
        if (error.status >= 500) return { ok: false, reason: "server" };
        if (/fetch|network/i.test(error.message || "") && !error.status) return { ok: false, reason: "network" };
        return { ok: false, reason: "invalid" };
      },
      // Change le mot de passe après avoir vérifié l'ancien. Retour : { ok:true } ou { ok:false, reason: "current" | "weak" | "same" | "rate" | "server" }.
      async changePassword(current, next) {
        const email = session && session.user && session.user.email;
        if (!email) return { ok: false, reason: "server" };
        const chk = await client.auth.signInWithPassword({ email, password: current });
        if (chk.error) return { ok: false, reason: chk.error.status === 429 ? "rate" : "current" };
        const { error } = await client.auth.updateUser({ password: next });
        if (!error) return { ok: true };
        const m = error.message || "";
        if (/different from the old|same/i.test(m)) return { ok: false, reason: "same" };
        if (/password|weak|characters/i.test(m) && error.status < 500) return { ok: false, reason: "weak" };
        if (error.status === 429) return { ok: false, reason: "rate" };
        return { ok: false, reason: "server" };
      },
      async signOut() { droits = null; noms.clear(); await client.auth.signOut(); },
    };

    // ----- API user -----
    async function refreshRights() {
      if (!uid()) { droits = []; return droits; }
      const { data, error } = await client.from("membres").select("ecole, role").eq("user_id", uid());
      droits = error ? null : data; return droits;
    }
    const user = {
      async id() { if (!session) await auth.getSession(); return uid(); },
      setEcole(code) { ecoleCourante = code; },
      refreshRights,
      // true / false selon le rôle sur l'école courante ; null si les droits sont inconnus.
      // Retourne aussi `acces` via user.hasAccess() pour distinguer « lecteur » de « non membre ».
      async can(perm) {
        if (perm !== "data.write") return null;
        if (!droits) await refreshRights();
        if (!droits) return null;
        return droits.some(r => r.role === "admin" || (r.ecole === ecoleCourante && r.role === "editeur"));
      },
      hasAccess() {
        return !!droits && droits.some(r => r.role === "admin" || r.ecole === ecoleCourante);
      },
      async profiles(ids) {
        const need = [...new Set(ids.filter(Boolean))].filter(i => !noms.has(i));
        if (need.length) {
          const { data } = await client.from("profils").select("id, nom, email").in("id", need);
          (data || []).forEach(p => noms.set(p.id, p.nom || p.email || ""));
        }
        const out = {};
        ids.filter(Boolean).forEach(i => { out[i] = { name: noms.get(i) || "" }; });
        return out;
      },
    };

    // ----- Conversion lignes <-> documents -----
    function rowToDoc(table, row) {
      const id = table === "history" ? row.id : row.doc_id;
      return {
        id, exists: true,
        data: () => Object.assign({}, row.data, { by: row.by || null, at: iso(row.at) }),
        _row: row,
      };
    }
    // Sépare les champs by / at (colonnes) du reste (data jsonb).
    function splitData(obj) {
      const { at, by, ...data } = obj || {};
      return { data, at: (typeof at === "string" && iso(at)) || new Date().toISOString() };
    }
    function parsePath(path) {
      const seg = String(path).split("/").filter(Boolean);
      if (seg[0] !== "ecoles" || seg.length < 3) throw new Error("Chemin invalide : " + path);
      return { ecole: seg[1], collection: seg[2], id: seg[3] || null };
    }

    // ----- Abonnement temps réel + état initial -----
    // spec : { table, ecole, collection?, id?, order?, desc?, limit?, single? }
    function listen(spec, next, onError) {
      const key = r => (spec.table === "history" ? r.id : r.doc_id);
      const rows = new Map();
      let loading = false, pending = [], closed = false, channel = null;
      const fail = (e) => { if (!closed && onError) onError(e); };

      const matches = r => r.ecole === spec.ecole &&
        (spec.table === "history" || (r.collection === spec.collection && (!spec.id || r.doc_id === spec.id)));

      function emit() {
        let list = [...rows.values()];
        if (spec.order) list.sort((a, b) => {
          const x = a[spec.order], y = b[spec.order];
          return (x < y ? -1 : x > y ? 1 : 0) * (spec.desc ? -1 : 1);
        });
        if (spec.limit) list = list.slice(0, spec.limit);
        const docs = list.map(r => rowToDoc(spec.table, r));
        const metadata = { fromCache: false, hasPendingWrites: false };
        if (spec.single) {
          const d = docs[0];
          next({ exists: !!d, id: spec.id, data: () => (d ? d.data() : undefined), metadata });
        } else next({ docs, empty: !docs.length, size: docs.length, metadata });
      }

      async function load() {
        loading = true;
        let q = client.from(spec.table).select("*").eq("ecole", spec.ecole);
        if (spec.table === "documents") { q = q.eq("collection", spec.collection); if (spec.id) q = q.eq("doc_id", spec.id); }
        if (spec.order) q = q.order(spec.order, { ascending: !spec.desc });
        if (spec.limit) q = q.limit(spec.limit);
        const { data, error, status } = await q;
        loading = false;
        if (closed) return;
        if (error) { fail(mapError(error, status)); return; }
        rows.clear(); data.forEach(r => rows.set(key(r), r));
        const queued = pending; pending = []; queued.forEach(applyEvent);
        emit();
      }

      function applyEvent(p) {
        if (p.errors) { load(); return; }                 // ligne trop volumineuse : on relit
        if (loading) { pending.push(p); return; }
        if (p.eventType === "DELETE") {
          // Realtime ne filtre pas les DELETE et, RLS active, `old` ne contient que la clé primaire (id) :
          // on retrouve la ligne dans l'état local par cet id.
          const id = p.old && p.old.id; let hit = false;
          rows.forEach((r, k) => { if (r.id === id) { rows.delete(k); hit = true; } });
          if (hit) emit();
          return;
        }
        const r = p.new;
        if (!r || !matches(r)) return;
        rows.set(key(r), r);
        emit();
      }

      channel = client.channel("rt-" + spec.table + "-" + spec.ecole + "-" + (spec.collection || "") + "-" + newId())
        .on("postgres_changes", { event: "INSERT", schema: "public", table: spec.table, filter: "ecole=eq." + spec.ecole }, applyEvent)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: spec.table, filter: "ecole=eq." + spec.ecole }, applyEvent)
        .on("postgres_changes", { event: "DELETE", schema: "public", table: spec.table }, applyEvent)
        .subscribe(status => { if (status === "SUBSCRIBED") load(); });
      // Si le canal temps réel n'est pas joignable, on affiche quand même l'état courant.
      setTimeout(() => { if (!closed && !rows.size && !loading && channel && channel.state !== "joined") load(); }, 4000);

      return () => { closed = true; try { client.removeChannel(channel); } catch (_) {} };
    }

    // ----- Écritures -----
    async function writeRow(table, row, conflict) {
      const { error, status } = await client.from(table).upsert(row, conflict ? { onConflict: conflict } : undefined);
      if (error) throw mapError(error, status);
    }
    async function deleteDoc(p) {
      const { data, error, status } = await client.from("documents").delete()
        .eq("ecole", p.ecole).eq("collection", p.collection).eq("doc_id", p.id).select("id");
      if (error) throw mapError(error, status);
      if (!data || !data.length) {                       // 0 ligne : refus RLS silencieux ou document absent
        const { data: ex } = await client.from("documents").select("id").eq("ecole", p.ecole)
          .eq("collection", p.collection).eq("doc_id", p.id).limit(1);
        if (ex && ex.length) { const e = new Error("Suppression refusée"); e.code = "invalid_argument"; throw e; }
      }
    }

    // ----- API db -----
    function docRef(path) {
      const p = parsePath(path); if (!p.id) throw new Error("doc() attend un chemin de document : " + path);
      const table = p.collection === "history" ? "history" : "documents";
      return {
        id: p.id,
        async set(obj) {
          const { data, at } = splitData(obj);
          if (table === "history") {   // journal en ajout seul : INSERT, pas d'upsert (aucune politique UPDATE)
            const { error, status } = await client.from("history").insert({ id: p.id, ecole: p.ecole, data, by: uid(), at });
            if (error) throw mapError(error, status);
            return;
          }
          return writeRow("documents", { ecole: p.ecole, collection: p.collection, doc_id: p.id, data, by: uid(), at }, "ecole,collection,doc_id");
        },
        async delete() {
          if (table === "history") { const e = new Error("L'historique n'est pas modifiable"); e.code = "invalid_argument"; throw e; }
          return deleteDoc(p);
        },
        async get() {
          return new Promise((res, rej) => { const off = listen({ table, ecole: p.ecole, collection: p.collection, id: p.id, single: true }, s => { off(); res(s); }, rej); });
        },
        onSnapshot(next, onError) { return listen({ table, ecole: p.ecole, collection: p.collection, id: p.id, single: true }, next, onError); },
      };
    }
    function collectionRef(path, opts) {
      const p = parsePath(path);
      if (p.id) throw new Error("collection() attend un chemin de collection : " + path);
      const table = p.collection === "history" ? "history" : "documents";
      const o = opts || {};
      const spec = () => ({ table, ecole: p.ecole, collection: p.collection, order: o.order, desc: o.desc, limit: o.limit });
      return {
        orderBy(field, dir) { return collectionRef(path, Object.assign({}, o, { order: field, desc: String(dir).toLowerCase() === "desc" })); },
        limit(n) { return collectionRef(path, Object.assign({}, o, { limit: n })); },
        async add(obj) {
          const id = newId();
          await docRef(path + "/" + id).set(obj);
          return { id };
        },
        async get() {
          return new Promise((res, rej) => { const off = listen(spec(), s => { off(); res(s); }, rej); });
        },
        onSnapshot(next, onError) { return listen(spec(), next, onError); },
      };
    }
    const db = { doc: docRef, collection: p => collectionRef(p) };

    // ----- Études (contenus, mots-clés, volumes) : une ligne par école, lecture soumise à la RLS -----
    const etudes = {
      // Renvoie l'objet d'étude de l'école, ou null si aucune ligne n'est lisible.
      async get(ecole) {
        const { data, error, status } = await client.from("etudes").select("data").eq("ecole", ecole).maybeSingle();
        if (error) throw mapError(error, status);
        return data ? data.data : null;
      },
    };

    return { client, db, user, auth, etudes };
  }

  global.SupabaseAdapter = { create, mapError };
})(window);
