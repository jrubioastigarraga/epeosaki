(function () {
  'use strict';

  // Datos embebidos: se usan como respaldo si Supabase no está disponible.
  const datasetEl = document.getElementById('dataset');
  const EMBEDDED = datasetEl ? JSON.parse(datasetEl.textContent || '{}') : {};
  let RAW = EMBEDDED;
  let FUENTES = [];
  let questions = {};
  let cases = {};
  let unitCache = {};
  const BATS = {
    comun: { data: { meta: {}, preguntas: [] }, label: 'Batería común', sub: 'Temario común · 200 preguntas' },
    fem: { data: { meta: {}, preguntas: [] }, label: 'INF Enfermedades Infecciosas', sub: 'Enfermedades Infecciosas · 500 preguntas' },
    mi: { data: { meta: {}, preguntas: [] }, label: 'Medicina Interna', sub: 'Medicina Interna · 500 preguntas' },
    end: { data: { meta: {}, preguntas: [] }, label: 'Endocrinología y Nutrición', sub: 'Endocrinología y Nutrición · 500 preguntas' },
    diet: { data: { meta: {}, preguntas: [] }, label: 'Nutrición Humana y Dietética', sub: 'Nutrición Humana y Dietética · 500 preguntas' }
  };
  const BAT_KEYS = Object.keys(BATS);
  const BAT_SHORT = { comun: 'Común', fem: 'INF', mi: 'MI', end: 'END', diet: 'DIET' };
  const emptyActive = () => { const o = {}; for (const k of BAT_KEYS) o[k] = null; return o; };

  function rebuildDataset(raw) {
    if (raw) RAW = raw;
    FUENTES = RAW.fuentes || [];
    questions = {};
    for (const k of BAT_KEYS) {
      BATS[k].data = RAW[k] || { meta: {}, preguntas: [] };
      for (const q of BATS[k].data.preguntas || []) {
        questions[k + '-' + q.numero] = Object.assign({}, q, { uid: k + '-' + q.numero, bat: k });
      }
    }

    // Agrupación de casos clínicos por batería (INF y Medicina Interna).
    cases = {};
    for (const q of Object.values(questions)) {
      if (q.caso == null) continue;
      const key = q.bat + ':' + q.caso;
      const c = cases[key] || (cases[key] = { key: key, id: q.caso, bat: q.bat, questions: [], contexto: '' });
      c.questions.push(q);
    }
    for (const c of Object.values(cases)) {
      c.questions.sort((a, b) => a.numero - b.numero);
      c.desde = c.questions[0].numero;
      c.hasta = c.questions[c.questions.length - 1].numero;
      c.contexto = (c.bat === 'mi' || c.bat === 'end')
        ? String(c.questions[0].contexto || '').trim()
        : cleanCaseContext(c.questions);
    }

    // En el dataset original, la última opción de algunos casos arrastra el
    // enunciado del caso siguiente. Lo recortamos para no mostrar texto ajeno.
    const caseStarts = Object.values(cases)
      .map(c => ({ bat: c.bat, id: c.id, text: c.contexto.slice(0, 60) }))
      .filter(x => x.text.length > 20);
    for (const q of Object.values(questions)) {
      if (!q.opciones) continue;
      for (const k of Object.keys(q.opciones)) {
        const v = q.opciones[k];
        for (const c of caseStarts) {
          if (c.bat === q.bat && c.id === q.caso) continue;
          const i = v.indexOf(c.text);
          if (i > 0) { q.opciones[k] = v.slice(0, i).trim(); break; }
        }
      }
    }

    unitCache = {};
  }

  // El campo `contexto` de los casos incluye el enunciado + todas las preguntas
  // y opciones del caso. Para mostrar el caso agrupado dejamos solo el enunciado.
  function cleanCaseContext(qs) {
    const ctx = String(qs[0].contexto || '').trim();
    if (!ctx) return '';
    const words = String(qs[0].pregunta || '').trim().split(/\s+/).slice(0, 10)
      .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (words.length) {
      try {
        const m = new RegExp(words.join('\\s+'), 'i').exec(ctx);
        if (m && m.index > 40) return ctx.slice(0, m.index).replace(/\s*\d+\s*\.\s*-\s*$/, '').trim();
      } catch (e) { /* expresión no válida: seguimos con el texto completo */ }
    }
    const m2 = ctx.search(new RegExp('\\b' + qs[0].numero + '\\.\\s*-'));
    if (m2 > 40) return ctx.slice(0, m2).replace(/\s*\d+\s*\.\s*-\s*$/, '').trim();
    return ctx;
  }

  const DS_CACHE = 'epeosaki-dataset-v1';
  function readCacheMeta() {
    try { return JSON.parse(localStorage.getItem(DS_CACHE) || 'null'); } catch (e) { return null; }
  }
  function readDatasetCache() {
    try {
      const c = JSON.parse(localStorage.getItem(DS_CACHE) || 'null');
      return c && c.data && c.data.comun ? c.data : null;
    } catch (e) { return null; }
  }
  rebuildDataset(readDatasetCache() || EMBEDDED);

  // Copia local de Endocrinología (modo sin Supabase o si aún no está en la
  // base de datos). No bloquea el arranque: si falla, la web sigue igual.
  if (!(RAW.end && RAW.end.preguntas && RAW.end.preguntas.length)) {
    fetch('data/endocrino.json', { cache: 'force-cache' })
      .then(r => (r.ok ? r.json() : null))
      .then(b => {
        if (!b || !Array.isArray(b.preguntas)) return;
        if (RAW.end && RAW.end.preguntas && RAW.end.preguntas.length) return;
        RAW.end = { meta: b.meta || {}, preguntas: b.preguntas };
        rebuildDataset(RAW);
        renderAttemptSelect();
        renderAll(false);
      })
      .catch(() => { /* sin copia local: la batería aparecerá vacía */ });
  }

  // Copia local de Nutrición Humana y Dietética (mismo comportamiento que Endocrinología).
  if (!(RAW.diet && RAW.diet.preguntas && RAW.diet.preguntas.length)) {
    fetch('data/dietetica.json', { cache: 'force-cache' })
      .then(r => (r.ok ? r.json() : null))
      .then(b => {
        if (!b || !Array.isArray(b.preguntas)) return;
        if (RAW.diet && RAW.diet.preguntas && RAW.diet.preguntas.length) return;
        RAW.diet = { meta: b.meta || {}, preguntas: b.preguntas };
        rebuildDataset(RAW);
        renderAttemptSelect();
        renderAll(false);
      })
      .catch(() => { /* sin copia local: la batería aparecerá vacía */ });
  }

  // ============================================================
  //  Utilidades
  // ============================================================
  const $ = (s) => document.querySelector(s);
  // Enlaza un evento solo si el elemento existe (evita romper el arranque
  // si el HTML es de una versión distinta o llega incompleto).
  const bind = (sel, ev, fn) => { const n = typeof sel === 'string' ? $(sel) : sel; if (n) n.addEventListener(ev, fn); return n; };
  const el = (t, c, h) => { const n = document.createElement(t); if (c) n.className = c; if (h != null) n.innerHTML = h; return n; };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const norm = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const LS = 'ope-ana-v1';
  const CONFIG = window.OPE_CONFIG || {};
  const HAS_CONFIG = !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY &&
    !/TU-PROYECTO|TU-ANON-KEY/i.test(CONFIG.SUPABASE_URL + ' ' + CONFIG.SUPABASE_ANON_KEY));
  function unitsFor(bat) {
    if (unitCache[bat]) return unitCache[bat];
    const list = [];
    const seen = new Set();
    const arr = Object.values(questions).filter(q => q.bat === bat).sort((a, b) => a.numero - b.numero);
    for (const q of arr) {
      if (q.caso != null) {
        const key = bat + ':' + q.caso;
        if (seen.has(key)) continue;
        seen.add(key);
        const c = cases[key];
        if (c) {
          list.push({ type: 'case', key: key, id: c.id, order: c.desde, desde: c.desde, hasta: c.hasta, questions: c.questions });
          continue;
        }
      }
      list.push({ type: 'q', uid: q.uid, order: q.numero, questions: [q] });
    }
    unitCache[bat] = list;
    return list;
  }
  const unitKey = (u) => u.type === 'case' ? 'case-' + (u.key || u.id) : u.uid;
  function unitForUid(uid) {
    const q = questions[uid];
    if (!q) return null;
    return unitsFor(q.bat).find(u => u.questions.includes(q)) || null;
  }

  function topicOf(q) {
    if (q.tema) return q.tema;
    if (q.caso != null) return 'Casos clínicos';
    if (q.bat === 'fem') return 'INF · general';
    if (q.bat === 'mi') return 'MI · general';
    if (q.bat === 'end') return 'END · general';
    if (q.bat === 'diet') return 'DIET · general';
    return 'General';
  }

  // ============================================================
  //  Estado local: intentos agrupados
  // ============================================================
  // Cada intento guarda solo las preguntas que el usuario haya respondido.
  // Puede quedar incompleto y se puede revisar cuando quiera.
  const EMPTY = Object.freeze({});
  const newId = () => (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : 'g-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

  function emptyStore() {
    return { v: 2, owner: null, groups: [], active: emptyActive() };
  }

  function migrateLegacyStore(s) {
    const st = emptyStore();
    st.owner = s.owner || null;
    const answers = s.answers || {};
    for (const bat of BAT_KEYS) {
      const subset = {};
      for (const [uid, a] of Object.entries(answers)) {
        if (uid.startsWith(bat + '-')) subset[uid] = a;
      }
      if (Object.keys(subset).length) {
        const id = newId();
        st.groups.push({
          id,
          battery: bat,
          name: 'Progreso anterior',
          created_at: new Date().toISOString(),
          answers: subset
        });
        st.active[bat] = id;
      }
    }
    return st;
  }

  let store = emptyStore();
  try {
    const s = JSON.parse(localStorage.getItem(LS) || 'null');
    if (s && s.v === 2 && Array.isArray(s.groups)) store = s;
    else if (s && s.answers) store = migrateLegacyStore(s);
  } catch (e) { /* almacenamiento no disponible */ }
  if (!store.active) store.active = emptyActive();
  for (const b of BAT_KEYS) if (!(b in store.active)) store.active[b] = null;
  if (!Array.isArray(store.groups)) store.groups = [];
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) { /* almacenamiento no disponible */ } };

  const state = {
    bat: 'comun',
    uid: 'comun-1',
    page: 'preguntas',      // 'preguntas' | 'bibliografia' | 'ranking'
    view: 'q',              // 'q' | 'case'
    caseId: null,
    text: '',
    status: 'all',
    conf: 'all',
    topic: 'all',
    shuffle: null,
    reviewGroupId: null     // null = intento actual; id = revisando un intento pasado
  };

  // ---------- helpers de intentos ----------
  function groupById(id) { return store.groups.find(g => g.id === id) || null; }
  function groupsFor(bat) {
    return store.groups
      .filter(g => g.battery === bat)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }
  function activeGroup(bat) {
    return groupById(store.active[bat || state.bat]);
  }
  function reviewGroup() {
    return state.reviewGroupId ? groupById(state.reviewGroupId) : null;
  }
  function viewGroup() {
    return reviewGroup() || activeGroup(state.bat);
  }
  function viewAnswers() {
    const g = viewGroup();
    return g ? g.answers : EMPTY;
  }
  // Mezcla de opciones por intento (determinista: mismo orden al revisar).
  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function seededRandom(seed) {
    let t = seed >>> 0;
    return function () {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ t >>> 15, 1 | t);
      r ^= r + Math.imul(r ^ r >>> 7, 61 | r);
      return ((r ^ r >>> 14) >>> 0) / 4294967296;
    };
  }
  function optionOrder(q) {
    const keys = Object.keys(q.opciones || {});
    const g = viewGroup();
    if (!g || !g.shuffle) return keys;
    const order = keys.slice();
    const rand = seededRandom(hashStr(g.id + ':' + q.uid));
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    return order;
  }
  function displayLetter(q, originalKey) {
    const order = optionOrder(q);
    const i = order.indexOf(originalKey);
    return i >= 0 ? String.fromCharCode(97 + i) : String(originalKey || '').toLowerCase();
  }
  function groupStats(g) {
    if (!g) return { answered: 0, correct: 0, pct: 0 };
    const answers = Object.values(g.answers || {});
    const correct = answers.filter(a => a.ok).length;
    return {
      answered: answers.length,
      correct,
      pct: answers.length ? Math.round(correct * 100 / answers.length) : 0
    };
  }
  function nextAttemptName(bat) {
    let max = 0;
    for (const g of groupsFor(bat)) {
      const m = /^Intento\s+(\d+)$/i.exec(g.name || '');
      if (m) max = Math.max(max, Number(m[1]));
    }
    return 'Intento ' + (max + 1);
  }
  function createGroup(bat, opts) {
    opts = opts || {};
    const g = {
      id: newId(),
      battery: bat,
      name: nextAttemptName(bat),
      created_at: new Date().toISOString(),
      shuffle: !!opts.shuffle,
      answers: {}
    };
    store.groups.push(g);
    store.active[bat] = g.id;
    save();
    if (SB && session) {
      SB.from('attempt_groups').upsert({
        id: g.id,
        user_id: session.user.id,
        battery: g.battery,
        name: g.name,
        shuffle: !!g.shuffle,
        created_at: g.created_at
      }, { onConflict: 'id' }).then(({ error }) => {
        if (error) console.warn('[intentos]', error.message);
      });
    }
    return g;
  }
  function ensureActiveGroup(bat) {
    return activeGroup(bat) || createGroup(bat);
  }

  // ============================================================
  //  Supabase: sesión, perfil, confirmaciones, progreso
  // ============================================================
  let SB = null;
  let session = null;
  let profile = null;
  let confirmStats = {};   // question_uid -> { confirms, disputes, confirmers, last_at }
  let myConf = {};         // question_uid -> fila de confirmación del usuario
  let overrides = {};      // question_uid -> { answer, previous_answer }
  let notes = {};          // question_uid -> { body, shared, updated_at }
  let groupNotes = {};     // question_uid -> [{ name, body, updated_at }]
  let myGroups = [];       // grupos de estudio del usuario
  let activeGroupId = null;
  let noteTimer = null;
  notes = readLocalNotes();
  let authMode = 'login';
  let autoHome = false;
  let disputeUid = null;
  let adminTab = 'users';
  let adminConfFilter = 'all';
  let adminProposalFilter = 'pending';
  let statsBat = 'all';

  function toast(msg, type) {
    let t = $('#toast');
    if (!t) { t = el('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.className = 'toast' + (type ? ' ' + type : '');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, 4200);
  }
  toast._t = null;

  async function copyText(text) {
    const value = String(text || '').trim();
    if (!value) return;
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        copied = true;
      }
    } catch (e) { /* probamos el método clásico */ }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch (e) { copied = false; }
    }
    if (copied) toast('Copiado al portapapeles', 'ok');
    else toast('No se pudo copiar el texto', 'err');
  }

  function authError(err) {
    const m = String((err && err.message) || '').toLowerCase();
    if (m.includes('invalid login')) return 'Email o contraseña incorrectos.';
    if (m.includes('already registered') || m.includes('already been registered')) return 'Ese email ya tiene una cuenta. Prueba a iniciar sesión.';
    if (m.includes('password should be')) return 'La contraseña debe tener al menos 6 caracteres.';
    if (m.includes('email not confirmed')) return 'Debes confirmar tu email antes de entrar. Revisa tu correo.';
    if (m.includes('rate limit')) return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
    if (m.includes('unable to validate email')) return 'El email no es válido.';
    return (err && err.message) ? err.message : 'No se ha podido completar la operación.';
  }

  const fmtDate = (s) => {
    try { return new Date(s).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }); }
    catch (e) { return String(s || ''); }
  };

  async function loadRemoteDataset() {
    if (!SB) return false;
    // Comprobación barata: si el número de preguntas coincide con la caché
    // y esta es reciente, no se descarga el dataset (ahorra ~250 KB por visita).
    const meta = readCacheMeta();
    try {
      const { count, error } = await SB.from('questions').select('*', { count: 'exact', head: true });
      if (!error && meta && meta.data && meta.data.comun && meta.count === count && meta.ts && (Date.now() - meta.ts) < 6 * 3600 * 1000) {
        return false;
      }
    } catch (e) { /* si falla la comprobación, se descarga con normalidad */ }
    try {
      const questionPage = (from) => SB.from('questions')
        .select('battery,numero,contexto,caso,pregunta,opciones,answer,confidence,source,tags,notas,tema,tema_id')
        .order('battery', { ascending: true })
        .order('numero', { ascending: true })
        .range(from, from + 999);
      const [batRes, bibRes, q0, q1] = await Promise.all([
        SB.from('batteries').select('id,meta'),
        SB.from('bibliography').select('id,grupo,data'),
        questionPage(0),
        questionPage(1000)
      ]);
      if (batRes.error) throw batRes.error;
      if (bibRes.error) throw bibRes.error;
      if (q0.error) throw q0.error;
      if (q1.error) throw q1.error;

      let rows = (q0.data || []).concat(q1.data || []);
      if ((q1.data || []).length === 1000) {
        for (let from = 2000; ; from += 1000) {
          const { data, error } = await questionPage(from);
          if (error) throw error;
          rows = rows.concat(data || []);
          if (!data || data.length < 1000) break;
        }
      }
      if (!rows.length) return false;

      const remote = {};
      for (const k of BAT_KEYS) remote[k] = { meta: {}, preguntas: [] };
      for (const b of batRes.data || []) {
        remote[b.id] = { meta: b.meta || {}, preguntas: [] };
      }
      for (const r of rows) {
        const b = remote[r.battery];
        if (!b) continue;
        b.preguntas.push({
          numero: r.numero,
          contexto: r.contexto || '',
          caso: r.caso,
          pregunta: r.pregunta,
          opciones: r.opciones || {},
          answer: r.answer,
          confidence: r.confidence,
          source: r.source,
          tags: r.tags || [],
          notas: r.notas,
          tema: r.tema,
          tema_id: r.tema_id
        });
      }
      // Copia local de la batería de Endocrinología mientras no esté cargada
      // en Supabase (data/endocrino.json). Si ya existe en la base de datos,
      // se usa la de Supabase y no se descarga nada.
      if (!remote.end || !(remote.end.preguntas || []).length) {
        try {
          const res = await fetch('data/endocrino.json', { cache: 'force-cache' });
          if (res.ok) {
            const bundle = await res.json();
            if (bundle && Array.isArray(bundle.preguntas) && bundle.preguntas.length) {
              remote.end = { meta: bundle.meta || {}, preguntas: bundle.preguntas };
            }
          }
        } catch (e) {
          console.warn('[dataset] Sin copia local de Endocrinología:', e.message || e);
        }
      }
      // Copia local de Nutrición Humana y Dietética mientras no esté cargada en Supabase.
      if (!remote.diet || !(remote.diet.preguntas || []).length) {
        try {
          const res = await fetch('data/dietetica.json', { cache: 'force-cache' });
          if (res.ok) {
            const bundle = await res.json();
            if (bundle && Array.isArray(bundle.preguntas) && bundle.preguntas.length) {
              remote.diet = { meta: bundle.meta || {}, preguntas: bundle.preguntas };
            }
          }
        } catch (e) {
          console.warn('[dataset] Sin copia local de Dietética:', e.message || e);
        }
      }
      remote.fuentes = (bibRes.data || []).map(r =>
        Object.assign({}, r.data || {}, { id: r.id, grupo: r.grupo || (r.data || {}).grupo })
      );
      if (!remote.fuentes.length) remote.fuentes = EMBEDDED.fuentes || [];

      const total = BAT_KEYS.reduce((n, k) => n + (remote[k].preguntas.length || 0), 0);
      if (!total) return false;
      try { localStorage.setItem(DS_CACHE, JSON.stringify({ ts: Date.now(), count: total, data: remote })); } catch (e) { /* cuota llena: se carga siempre desde Supabase */ }
      rebuildDataset(remote);
      return true;
    } catch (e) {
      console.warn('[dataset] No se pudo cargar desde Supabase; se usa la copia embebida.', e.message || e);
      return false;
    }
  }

  function ensureSB() {
    if (SB) return SB;
    if (!HAS_CONFIG || !window.supabase) return null;
    try {
      SB = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
    } catch (e) { console.warn('[supabase]', e); }
    return SB;
  }

  async function initSupabase() {
    if (!HAS_CONFIG) { if (location.hash === '#/admin') setPage('preguntas'); showSetupBanner('local'); return; }
    if (!window.supabase) { if (location.hash === '#/admin') setPage('preguntas'); showSetupBanner('cdn'); return; }
    try {
      ensureSB();
      if (!SB) throw new Error('No se pudo crear el cliente de Supabase');
      trackPage(state.page);
      const remoteP = loadRemoteDataset();
      const overP = loadQuestionOverrides();
      const sessP = SB.auth.getSession();
      const remoteLoaded = await remoteP;
      await overP;
      if (remoteLoaded) {
        renderAttemptSelect();
        setPage(state.page, { skipHash: true, render: true });
      }
      const { data } = await sessP;
      await setSession(data.session || null);
      if (autoHome && session) { autoHome = false; setPage('preguntas', { skipHash: true, render: false }); }
      if (remoteLoaded) {
        renderAttemptSelect();
        setPage(state.page, { skipHash: true, render: true });
      }
      SB.auth.onAuthStateChange((event, sess) => {
        if (event === 'SIGNED_OUT') { setSession(null); return; }
        if (event === 'PASSWORD_RECOVERY') openAuth('newpass');
        if (sess && (!session || sess.user.id !== session.user.id)) setTimeout(() => setSession(sess), 0);
      });
    } catch (e) {
      console.error('[supabase]', e);
      toast('No se pudo conectar con Supabase. Revisa config.js y el SQL.', 'err');
    }
  }

  function showSetupBanner(reason) {
    const b = $('#setupBanner');
    if (!b) return;
    b.hidden = false;
    if (reason === 'cdn') b.querySelector('.banner-txt').textContent = 'No se ha podido cargar el cliente de Supabase. Comprueba que vendor/supabase.js se ha subido al servidor.';
  }

  async function setSession(sess) {
    session = sess || null;
    profile = null;
    myConf = {};
    if (!session) {
      await Promise.all([loadConfirmationStats(), loadNotes()]);
      myGroups = [];
      activeGroupId = null;
      groupNotes = {};
      renderAuthUI();
      applyBlockVisibility();
      renderGroupChip();
      renderHomeGroup();
      renderAll(false);
      if (state.page === 'propuestas') openProposals();
      if (location.hash === '#/admin') routeFromHash();
      return;
    }
    await Promise.all([loadProfile(), loadConfirmationStats(), loadMyConfirmations(), syncAttempts(), loadNotes(), loadMyGroups()]);
    await loadGroupNotes();
    renderAuthUI();
    applyBlockVisibility();
    renderGroupChip();
    renderHomeGroup();
    renderAll(false);
    if (state.page === 'propuestas') openProposals();
    if (location.hash === '#/admin') routeFromHash();
  }

  async function loadProfile() {
    if (!session || !SB) return;
    try {
      const { data, error } = await SB.from('profiles')
        .select('id,email,display_name,role,blocks')
        .eq('id', session.user.id)
        .maybeSingle();
      if (!error && data) profile = data;
    } catch (e) { /* la tabla puede no existir todavía */ }
    if (!profile) {
      const meta = session.user.user_metadata || {};
      const email = session.user.email || '';
      profile = {
        id: session.user.id,
        email,
        display_name: meta.display_name || email.split('@')[0] || 'Usuario',
        role: 'user',
        blocks: []
      };
    }
  }

  async function loadConfirmationStats() {
    if (!SB) return;
    try {
      const { data, error } = await SB.rpc('question_confirmation_stats');
      if (error) { console.warn('[confirmaciones]', error.message); return; }
      const map = {};
      for (const r of data || []) map[r.question_uid] = r;
      confirmStats = map;
    } catch (e) { console.warn('[confirmaciones]', e); }
  }

  async function loadMyConfirmations() {
    if (!SB || !session) return;
    try {
      const { data, error } = await SB.from('confirmations')
        .select('question_uid,is_correct,suggested_answer,comment,created_at')
        .eq('user_id', session.user.id);
      if (error) { console.warn('[mis confirmaciones]', error.message); return; }
      const map = {};
      for (const r of data || []) map[r.question_uid] = r;
      myConf = map;
    } catch (e) { console.warn('[mis confirmaciones]', e); }
  }

  // ============================================================
  //  Anotaciones por pregunta (privadas, opcionalmente para el grupo)
  // ============================================================
  const NOTES_LS = 'ope-notes-v1';
  function readLocalNotes() {
    try { return JSON.parse(localStorage.getItem(NOTES_LS) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeLocalNotes(map) {
    try { localStorage.setItem(NOTES_LS, JSON.stringify(map)); } catch (e) { /* cuota llena */ }
  }
  function noteOf(uid) { return notes[uid] || null; }

  async function loadNotes() {
    if (!SB || !session) {
      notes = readLocalNotes();
      groupNotes = {};
      return;
    }
    try {
      const { data, error } = await SB.from('question_notes')
        .select('question_uid,body,shared,updated_at')
        .eq('user_id', session.user.id);
      if (error) { console.warn('[anotaciones]', error.message); notes = readLocalNotes(); return; }
      const map = {};
      for (const r of data || []) map[r.question_uid] = r;
      // Subir las notas que el usuario escribió sin sesión.
      const local = readLocalNotes();
      const pending = Object.entries(local).filter(([uid, n]) => n && n.body && !map[uid]);
      if (pending.length) {
        const rows = pending.map(([uid, n]) => ({
          user_id: session.user.id,
          question_uid: uid,
          body: String(n.body).slice(0, 4000),
          shared: !!n.shared
        }));
        const { error: e2 } = await SB.from('question_notes').upsert(rows, { onConflict: 'user_id,question_uid' });
        if (!e2) {
          for (const [uid, n] of pending) map[uid] = n;
        }
      }
      notes = map;
    } catch (e) { console.warn('[anotaciones]', e); notes = readLocalNotes(); }
  }

  async function loadGroupNotes() {
    if (!SB || !session) { groupNotes = {}; return; }
    try {
      const { data, error } = await SB.rpc('group_question_notes');
      if (error) { console.warn('[anotaciones de grupo]', error.message); return; }
      const map = {};
      for (const r of data || []) {
        (map[r.question_uid] = map[r.question_uid] || []).push(r);
      }
      groupNotes = map;
    } catch (e) { console.warn('[anotaciones de grupo]', e); }
  }

  async function saveNote(uid, body, shared) {
    const clean = String(body || '').trim().slice(0, 4000);
    if (!clean) return deleteNote(uid);
    if (!SB || !session) {
      const map = readLocalNotes();
      map[uid] = { body: clean, shared: !!shared, updated_at: new Date().toISOString() };
      writeLocalNotes(map);
      notes = map;
      return { local: true };
    }
    const { error } = await SB.from('question_notes').upsert({
      user_id: session.user.id,
      question_uid: uid,
      body: clean,
      shared: !!shared
    }, { onConflict: 'user_id,question_uid' });
    if (error) throw error;
    notes[uid] = { body: clean, shared: !!shared, updated_at: new Date().toISOString() };
    await loadGroupNotes();
    return { local: false };
  }

  async function deleteNote(uid) {
    if (!SB || !session) {
      const map = readLocalNotes();
      delete map[uid];
      writeLocalNotes(map);
      notes = map;
    } else {
      const { error } = await SB.from('question_notes').delete()
        .eq('user_id', session.user.id).eq('question_uid', uid);
      if (error) throw error;
      delete notes[uid];
      await loadGroupNotes();
    }
  }

  // ============================================================
  //  Grupos de estudio
  // ============================================================
  const GROUP_LS = 'ope-study-group';
  function currentStudyGroup() {
    return myGroups.find(g => g.id === activeGroupId) || myGroups[0] || null;
  }

  async function loadMyGroups() {
    if (!SB || !session) { myGroups = []; activeGroupId = null; return; }
    try {
      const { data, error } = await SB.rpc('my_study_groups');
      if (error) { console.warn('[grupos]', error.message); return; }
      myGroups = data || [];
      try { activeGroupId = localStorage.getItem(GROUP_LS) || null; } catch (e) { activeGroupId = null; }
      if (activeGroupId && !myGroups.some(g => g.id === activeGroupId)) activeGroupId = null;
    } catch (e) { console.warn('[grupos]', e); }
  }

  async function createStudyGroup(name) {
    if (!SB || !session) throw new Error('Inicia sesión para crear un grupo.');
    const { data, error } = await SB.rpc('create_study_group', { p_name: name });
    if (error) throw error;
    await loadMyGroups();
    activeGroupId = data && data.id ? data.id : null;
    try { if (activeGroupId) localStorage.setItem(GROUP_LS, activeGroupId); } catch (e) { /* sin almacenamiento */ }
    return data;
  }

  async function joinStudyGroup(code) {
    if (!SB || !session) throw new Error('Inicia sesión para unirte a un grupo.');
    const { data, error } = await SB.rpc('join_study_group', { p_code: code });
    if (error) throw error;
    await loadMyGroups();
    activeGroupId = data && data.id ? data.id : null;
    try { if (activeGroupId) localStorage.setItem(GROUP_LS, activeGroupId); } catch (e) { /* sin almacenamiento */ }
    return data;
  }

  async function leaveStudyGroup(id) {
    if (!SB || !session) return;
    const { error } = await SB.from('study_group_members').delete()
      .eq('group_id', id).eq('user_id', session.user.id);
    if (error) throw error;
    if (activeGroupId === id) activeGroupId = null;
    try { localStorage.removeItem(GROUP_LS); } catch (e) { /* sin almacenamiento */ }
    await loadMyGroups();
  }

  async function setActiveStudyGroup(id) {
    activeGroupId = id;
    try { if (id) localStorage.setItem(GROUP_LS, id); else localStorage.removeItem(GROUP_LS); } catch (e) { /* sin almacenamiento */ }
    await Promise.all([loadConfirmationStats(), loadGroupNotes()]);
    renderGroupChip();
    renderHomeGroup();
    renderAll(true);
  }

  // ------------------------------------------------------------
  //  Correcciones de la respuesta correcta (administración)
  // ------------------------------------------------------------
  async function loadQuestionOverrides() {
    if (!SB) return;
    try {
      const { data, error } = await SB.from('question_overrides')
        .select('question_uid,answer,previous_answer,updated_at');
      if (error) { console.warn('[correcciones]', error.message); return; }
      const map = {};
      for (const r of data || []) map[r.question_uid] = r;
      overrides = map;
      applyQuestionOverrides();
    } catch (e) { console.warn('[correcciones]', e); }
  }

  function applyQuestionOverrides() {
    let changed = false;
    for (const [uid, o] of Object.entries(overrides)) {
      const q = questions[uid];
      if (!q || !o || !o.answer) continue;
      q.answer = o.answer;
    }
    // Recalcular el resultado local de las respuestas ya guardadas.
    for (const g of store.groups) {
      for (const [uid, a] of Object.entries(g.answers || {})) {
        const q = questions[uid];
        if (!q) continue;
        const ok = a.pick === q.answer;
        if (ok !== a.ok) { a.ok = ok; changed = true; }
      }
    }
    if (changed) save();
  }

  function canAdmin() {
    return !!(session && profile && profile.role === 'admin');
  }

  async function applyAnswerCorrection(uid, newAnswer) {
    const q = questions[uid];
    if (!q || !canAdmin() || !SB) return;
    if (!newAnswer || !q.opciones[newAnswer]) return;
    if (newAnswer === q.answer) {
      toast('Esa ya es la respuesta correcta.', 'ok');
      return;
    }
    const oldAnswer = q.answer;
    const label = String(newAnswer) + ') ' + String(q.opciones[newAnswer] || '').slice(0, 90);
    const ok = await openAsk({
      title: 'Cambiar respuesta correcta',
      text: '¿Cambiar la respuesta correcta de la pregunta ' + q.numero + ' a «' + label + '»?\n\nEl cambio se aplica a todos los usuarios y recalcula sus intentos.',
      okText: 'Cambiar',
      danger: true
    });
    if (!ok) return;
    const now = new Date().toISOString();
    const { error } = await SB.from('question_overrides').upsert({
      question_uid: uid,
      answer: newAnswer,
      previous_answer: oldAnswer,
      updated_by: session.user.id,
      updated_at: now
    }, { onConflict: 'question_uid' });
    if (error) {
      toast('No se pudo guardar la corrección: ' + error.message + '. ¿Has ejecutado sql/migrate_question_overrides.sql?', 'err');
      return;
    }
    const { error: qErr } = await SB.from('questions').update({ answer: newAnswer }).eq('uid', uid);
    if (qErr) console.warn('[questions] no se pudo actualizar la respuesta base:', qErr.message);
    overrides[uid] = { question_uid: uid, answer: newAnswer, previous_answer: oldAnswer, updated_at: now };
    q.answer = newAnswer;
    applyQuestionOverrides();
    toast('Respuesta correcta actualizada y guardada.', 'ok');
    renderAll(true);
    renderAdmin();
  }

  async function syncAttempts() {
    if (!SB || !session) return;
    try {
      // Aislamiento en dispositivos compartidos: los intentos locales
      // pertenecen al último usuario que inició sesión.
      if (store.owner && store.owner !== session.user.id) {
        store.groups = [];
        store.active = emptyActive();
        save();
      }
      store.owner = session.user.id;
      save();

      const { data: rgroups, error: eg } = await SB.from('attempt_groups')
        .select('id,battery,name,created_at,shuffle')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: true });
      if (eg) { console.warn('[intentos]', eg.message); return; }

      // Descarga paginada de todas las respuestas del usuario.
      let rows = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await SB.from('attempts')
          .select('group_id,question_uid,pick,is_correct,answered_at')
          .eq('user_id', session.user.id)
          .order('answered_at', { ascending: true })
          .range(from, from + 999);
        if (error) { console.warn('[intentos]', error.message); break; }
        rows = rows.concat(data || []);
        if (!data || data.length < 1000) break;
      }

      const remoteById = new Map();
      for (const g of rgroups || []) remoteById.set(g.id, Object.assign({}, g, { answers: {} }));
      for (const r of rows) {
        const g = remoteById.get(r.group_id);
        if (!g || !questions[r.question_uid]) continue;
        g.answers[r.question_uid] = {
          pick: r.pick,
          ok: !!r.is_correct,
          ts: Date.parse(r.answered_at) || 0
        };
      }

      const localById = new Map(store.groups.map(g => [g.id, g]));
      const uploadGroups = [];
      const uploadAnswers = [];

      // Fusionar lo remoto con lo local (gana la respuesta más reciente).
      for (const [id, rg] of remoteById) {
        const lg = localById.get(id);
        if (!lg) { store.groups.push(rg); continue; }
        if (rg.shuffle != null) lg.shuffle = !!rg.shuffle;
        if (!lg.answers) lg.answers = {};
        for (const [uid, ra] of Object.entries(rg.answers)) {
          const la = lg.answers[uid];
          if (!la || (la.ts || 0) < (ra.ts || 0)) {
            lg.answers[uid] = ra;
          } else if ((la.ts || 0) > (ra.ts || 0)) {
            uploadAnswers.push({ group_id: id, uid, a: la });
          }
        }
      }

      // Subir intentos y respuestas que solo existen en local.
      for (const lg of store.groups) {
        if (!lg.answers) lg.answers = {};
        if (!remoteById.has(lg.id)) {
          uploadGroups.push(lg);
          for (const [uid, a] of Object.entries(lg.answers)) {
            uploadAnswers.push({ group_id: lg.id, uid, a });
          }
        } else {
          const rg = remoteById.get(lg.id);
          for (const [uid, a] of Object.entries(lg.answers)) {
            if (!rg.answers[uid]) uploadAnswers.push({ group_id: lg.id, uid, a });
          }
        }
      }

      // Elegir intento activo si no hay uno válido.
      for (const bat of BAT_KEYS) {
        if (!store.active[bat] || !groupById(store.active[bat])) {
          const gs = groupsFor(bat);
          store.active[bat] = gs.length ? gs[0].id : null;
        }
      }
      save();

      if (uploadGroups.length) {
        const payload = uploadGroups.map(g => ({
          id: g.id,
          user_id: session.user.id,
          battery: g.battery,
          name: g.name,
          shuffle: !!g.shuffle,
          created_at: g.created_at
        }));
        const { error } = await SB.from('attempt_groups').upsert(payload, { onConflict: 'id' });
        if (error) console.warn('[intentos]', error.message);
      }

      if (uploadAnswers.length) {
        const payload = uploadAnswers.map(x => ({
          group_id: x.group_id,
          user_id: session.user.id,
          question_uid: x.uid,
          pick: x.a.pick,
          is_correct: !!x.a.ok,
          answered_at: new Date(x.a.ts || Date.now()).toISOString()
        }));
        for (let i = 0; i < payload.length; i += 500) {
          const { error } = await SB.from('attempts').upsert(payload.slice(i, i + 500), { onConflict: 'group_id,question_uid' });
          if (error) { console.warn('[intentos]', error.message); break; }
        }
      }

      updateStats();
      renderAttemptSelect();
    } catch (e) { console.warn('[intentos]', e); }
  }

  // ============================================================
  //  Intentos: selector, revisión y arranque
  // ============================================================
  function fmtShortDate(s) {
    try {
      const d = new Date(s);
      return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' }) + ' ' +
        d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return ''; }
  }

  function renderAttemptSelect() {
    const sel = $('#fAttempt');
    if (!sel) return;
    const active = activeGroup(state.bat);
    const groups = groupsFor(state.bat);
    let html = '';
    if (active) {
      const s = groupStats(active);
      html += `<option value="active">${esc(active.name)} (actual) · ${s.answered} resp.${s.answered ? ' · ' + s.pct + '%' : ''}</option>`;
    } else {
      html += '<option value="">Sin intento activo</option>';
    }
    for (const g of groups) {
      if (active && g.id === active.id) continue;
      const s = groupStats(g);
      html += `<option value="g:${g.id}">${esc(g.name)} · ${fmtShortDate(g.created_at)} · ${s.answered} resp.${s.answered ? ' · ' + s.pct + '%' : ''}</option>`;
    }
    sel.innerHTML = html;
    sel.value = state.reviewGroupId && groupById(state.reviewGroupId)
      ? 'g:' + state.reviewGroupId
      : (active ? 'active' : '');
  }

  function applyBatteryUI(bat, opts) {
    state.bat = bat;
    state.topic = 'all';
    state.status = 'all';
    state.text = '';
    state.shuffle = null;
    $('#search').value = '';
    if (!opts || !opts.keepReview) state.reviewGroupId = null;
    $('#subtitle').textContent = BATS[bat].sub;
    document.querySelectorAll('.tab[data-bat]').forEach(x => x.classList.toggle('on', x.dataset.bat === bat));
    const sel = $('#batSelect');
    if (sel) sel.value = bat;
    renderAttemptSelect();
  }

  function allowedBats() {
    const mine = session && profile && Array.isArray(profile.blocks) ? profile.blocks : [];
    return mine.length ? BAT_KEYS.filter(k => mine.includes(k)) : BAT_KEYS.slice();
  }

  function batCount(k) {
    const m = /(\d+)\s*preguntas/.exec(BATS[k].sub || '');
    return m ? m[1] : '';
  }

  // Con sesión se muestran pestañas con tus bloques; sin sesión (o si hay
  // muchas baterías) se usa un desplegable, que escala mejor.
  function syncBatterySelector(allowed) {
    const tabs = document.querySelector('.aside-head .tabs');
    const wrap = $('#batPickWrap');
    const sel = $('#batSelect');
    if (!sel || !wrap) return;
    const useSelect = !session || allowed.length > 4;
    if (tabs) tabs.hidden = useSelect;
    wrap.hidden = !useSelect;
    sel.innerHTML = allowed.map(k => {
      const n = batCount(k);
      return `<option value="${k}">${esc(BAT_SHORT[k] + (n ? ' ' + n : ''))}</option>`;
    }).join('');
    sel.value = allowed.includes(state.bat) ? state.bat : allowed[0];
  }

  function switchBattery(bat) {
    state.view = 'q';
    state.caseId = null;
    applyBatteryUI(bat);
    trackPage('preguntas');
    const arr = poolUnits();
    if (arr.length) goUnit(arr[0]);
    else { state.uid = state.bat + '-1'; renderAll(false); }
  }

  function applyBlockVisibility() {
    const allowed = allowedBats();
    document.querySelectorAll('.tab[data-bat]').forEach(t => { t.hidden = !allowed.includes(t.dataset.bat); });
    syncBatterySelector(allowed);
    if (statsBat !== 'all' && !allowed.includes(statsBat)) statsBat = 'all';
    $('#statsBat').innerHTML = '<option value="all">Todas</option>' +
      allowed.map(k => `<option value="${k}">${BAT_SHORT[k]}</option>`).join('');
    $('#statsBat').value = statsBat;
    if (!allowed.includes(state.bat)) {
      const first = unitsFor(allowed[0])[0];
      applyBatteryUI(allowed[0]);
      state.view = first && first.type === 'case' ? 'case' : 'q';
      state.caseId = first && first.type === 'case' ? first.key : null;
      state.uid = first ? first.questions[0].uid : allowed[0] + '-1';
    }
  }

  function startNewAttempt() {
    const active = activeGroup(state.bat);
    if (active && Object.keys(active.answers).length === 0 && !state.reviewGroupId) {
      toast('Ya estás en un intento vacío.', 'ok');
      return;
    }
    const m = $('#newAttemptModal');
    if (!m) { beginNewAttempt(false); return; }
    const cb = $('#newAttemptShuffle');
    if (cb) {
      try {
        const saved = localStorage.getItem('epeosaki-shuffle-options');
        cb.checked = saved === null ? false : saved === '1';
      } catch (e) { cb.checked = false; }
    }
    m.classList.add('open');
  }
  function closeNewAttemptModal() {
    const m = $('#newAttemptModal');
    if (m) m.classList.remove('open');
  }
  function beginNewAttempt(shuffle) {
    closeNewAttemptModal();
    try { localStorage.setItem('epeosaki-shuffle-options', shuffle ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
    state.reviewGroupId = null;
    const g = createGroup(state.bat, { shuffle: !!shuffle });
    renderAttemptSelect();
    renderAll(false);
    toast(g.name + ' iniciado' + (g.shuffle ? ' · respuestas mezcladas' : ''), 'ok');
  }

  function groupFirstQuestion(g) {
    const uids = Object.keys(g.answers || {}).filter(uid => questions[uid]);
    uids.sort((a, b) => questions[a].numero - questions[b].numero);
    return uids.length ? questions[uids[0]] : null;
  }

  function enterReview(id) {
    const g = groupById(id);
    if (!g) return;
    state.shuffle = null;
    if (g.battery !== state.bat) {
      state.reviewGroupId = g.id;
      applyBatteryUI(g.battery, { keepReview: true });
    } else {
      state.reviewGroupId = g.id;
      renderAttemptSelect();
    }
    const q = groupFirstQuestion(g);
    if (q) go(q.uid);
    else renderAll(false);
  }

  function exitReview() {
    state.reviewGroupId = null;
    renderAttemptSelect();
    renderAll(false);
  }

  function reviewBanner() {
    const g = reviewGroup();
    if (!g) return '';
    const s = groupStats(g);
    return `<div class="review-banner">
      <div><b>Revisando ${esc(g.name)}</b> &middot; ${fmtDate(g.created_at)} &middot;
        ${s.answered} respondidas &middot; ${s.pct}% aciertos</div>
      <button class="btn" id="exitReviewBtn" type="button">Salir de la revisión</button>
    </div>`;
  }


  // ============================================================
  //  Autenticación (UI)
  // ============================================================
  function renderAuthUI() {
    const box = $('#authBox');
    if (!box) return;
    const adminItem = $('#adminMenuItem');
    if (adminItem) adminItem.hidden = !canAdmin();
    if (!HAS_CONFIG) {
      box.innerHTML = '<button class="btn" id="authBtn" type="button" title="Configura Supabase para activar el registro y las confirmaciones">Iniciar sesión</button>';
      $('#authBtn').onclick = () => openAuth();
      return;
    }
    if (session) {
      const name = (profile && profile.display_name) || session.user.email || 'Usuario';
      const initial = String(name).trim().charAt(0) || 'U';
      const isAdmin = profile && profile.role === 'admin';
      box.innerHTML = `
        <button class="userchip" id="userChip" type="button" title="${esc(session.user.email || '')}">
          <span class="avatar">${esc(initial)}</span>
          <span class="uname">${esc(name)}</span>
          ${isAdmin ? '<span class="role">admin</span>' : ''}
        </button>
        <div class="user-menu" id="userMenu" hidden>
          <div class="um-head">${esc(session.user.email || '')}</div>
          <button type="button" id="blocksBtn">Mis bloques</button>
          <button type="button" id="deleteBtn">Eliminar cuenta y datos</button>
          ${isAdmin ? '<button type="button" id="adminBtn">Panel de administración</button>' : ''}
          <button type="button" id="logoutBtn">Cerrar sesión</button>
        </div>`;
      $('#userChip').onclick = (e) => { e.stopPropagation(); const m = $('#userMenu'); m.hidden = !m.hidden; };
      if (isAdmin) $('#adminBtn').onclick = () => { $('#userMenu').hidden = true; setPage('admin', { push: true }); };
      $('#blocksBtn').onclick = () => { $('#userMenu').hidden = true; openBlocks(); };
      $('#deleteBtn').onclick = () => { $('#userMenu').hidden = true; openDelete(); };
      $('#logoutBtn').onclick = async () => {
        $('#userMenu').hidden = true;
        if (SB) await SB.auth.signOut();
        session = null; profile = null; myConf = {}; confirmStats = {}; notes = {}; groupNotes = {}; myGroups = []; activeGroupId = null;
        // No dejar intentos del usuario anterior en el navegador.
        store.groups = [];
        store.active = emptyActive();
        store.owner = null;
        state.reviewGroupId = null;
        applyBlockVisibility();
        setPage('inicio', { render: false });
        save();
        renderAuthUI();
        renderAttemptSelect();
        renderAll(false);
        toast('Sesión cerrada', 'ok');
      };
    } else {
      box.innerHTML = '<button class="btn primary" id="authBtn" type="button">Iniciar sesión</button>';
      $('#authBtn').onclick = () => openAuth();
    }
  }

  function openBlocks() {
    if (!session) return openAuth();
    const mine = profile && Array.isArray(profile.blocks) ? profile.blocks : [];
    document.querySelectorAll('input[name="blockopt"]').forEach(i => { i.checked = mine.includes(i.value); });
    $('#blocksMsg').textContent = '';
    $('#blocksModal').classList.add('open');
  }

  async function saveBlocks() {
    if (!session || !SB) return;
    const picked = [...document.querySelectorAll('input[name="blockopt"]:checked')].map(i => i.value);
    const btn = $('#blocksSubmit');
    btn.disabled = true;
    const { data, error } = await SB.rpc('set_my_blocks', { p_blocks: picked });
    btn.disabled = false;
    if (error) { $('#blocksMsg').textContent = 'No se pudo guardar: ' + error.message; return; }
    profile.blocks = Array.isArray(data) ? data : picked;
    $('#blocksModal').classList.remove('open');
    toast('Bloques guardados', 'ok');
    applyBlockVisibility();
    renderAll(true);
  }

  // ---- Modal genérico de confirmación/aviso (sustituye a confirm/alert nativos) ----
  let askResolve = null;
  function openAsk(opts) {
    const m = $('#askModal');
    if (!m) return Promise.resolve(!opts || !opts.info);
    $('#askTitle').textContent = opts.title || 'Confirmar';
    $('#askText').textContent = opts.text || '';
    const ok = $('#askOk'), cancel = $('#askCancel');
    ok.textContent = opts.okText || 'Aceptar';
    if (opts.danger) { ok.style.background = 'var(--bad)'; ok.style.borderColor = 'var(--bad)'; ok.style.color = '#fff'; }
    else { ok.style.background = ''; ok.style.borderColor = ''; ok.style.color = ''; }
    cancel.hidden = !!opts.info;
    m.classList.add('open');
    setTimeout(() => { if (ok) ok.focus(); }, 40);
    return new Promise(res => { askResolve = res; });
  }
  function closeAsk(result) {
    const m = $('#askModal');
    if (!m || !m.classList.contains('open')) return;
    m.classList.remove('open');
    if (askResolve) { const r = askResolve; askResolve = null; r(!!result); }
  }

  function openDelete() {
    if (!session) return openAuth();
    $('#deleteInput').value = '';
    $('#deleteMsg').textContent = '';
    $('#deleteModal').classList.add('open');
    setTimeout(() => { const i = $('#deleteInput'); if (i) i.focus(); }, 40);
  }

  async function deleteAccount() {
    if (!session || !SB) return;
    if ($('#deleteInput').value.trim().toUpperCase() !== 'ELIMINAR') {
      $('#deleteMsg').textContent = 'Escribe ELIMINAR para confirmar.';
      return;
    }
    const btn = $('#deleteSubmit');
    btn.disabled = true;
    const { error } = await SB.rpc('delete_my_account');
    btn.disabled = false;
    if (error) { $('#deleteMsg').textContent = 'No se pudo eliminar la cuenta: ' + error.message; return; }
    try { await SB.auth.signOut(); } catch (e) { /* la sesión ya no es válida */ }
    session = null; profile = null; myConf = {}; confirmStats = {}; notes = {}; groupNotes = {}; myGroups = []; activeGroupId = null;
    store.groups = [];
    store.active = emptyActive();
    store.owner = null;
    state.reviewGroupId = null;
    save();
    $('#deleteModal').classList.remove('open');
    await loadConfirmationStats();
    applyBlockVisibility();
    setPage('inicio', { render: false });
    renderAuthUI();
    renderAttemptSelect();
    renderAll(false);
    toast('Tu cuenta y todos tus datos se han eliminado.', 'ok');
  }

  function openAuth(mode) {
    if (HAS_CONFIG && !SB) ensureSB();
    if (!HAS_CONFIG || !SB) {
      toast(HAS_CONFIG
        ? 'No se ha podido cargar el cliente de Supabase. Recarga la página.'
        : 'Supabase no está disponible. Revisa config.js y vendor/supabase.js (ver README).', 'err');
      return;
    }
    setAuthMode(mode || 'login');
    $('#authMsg').textContent = '';
    $('#authModal').classList.add('open');
    setTimeout(() => { const e = $('#authEmail'); if (e) e.focus(); }, 40);
  }

  function setAuthMode(mode) {
    authMode = mode;
    const signup = mode === 'signup';
    const recover = mode === 'recover';
    const newpass = mode === 'newpass';
    document.querySelectorAll('[data-auth]').forEach(t => t.classList.toggle('on', t.dataset.auth === mode));
    $('#authTabs').hidden = recover || newpass;
    $('#authTitle').textContent = { login: 'Iniciar sesión', signup: 'Crear cuenta', recover: 'Recuperar contraseña', newpass: 'Nueva contraseña' }[mode];
    $('#authSubmit').textContent = { login: 'Entrar', signup: 'Crear cuenta', recover: 'Enviar enlace', newpass: 'Guardar contraseña' }[mode];
    $('#nameField').hidden = !signup;
    $('#termsField').hidden = !signup;
    $('#termsBox').hidden = !signup;
    $('#termsBox').open = signup;
    $('#blocksPickField').hidden = !signup;
    if (signup) document.querySelectorAll('input[name="signupBlock"]').forEach(i => { i.checked = true; });
    if (!signup) {
      $('#authTerms').checked = false;
      $('#termsBox').open = false;
    }
    $('#emailField').hidden = newpass;
    $('#authEmail').required = !newpass;
    $('#passField').hidden = recover;
    $('#authPass').required = !recover;
    $('#authPassLabel').textContent = newpass ? 'Nueva contraseña' : 'Contraseña';
    $('#authPass').autocomplete = signup || newpass ? 'new-password' : 'current-password';
    $('#forgotBtn').hidden = mode !== 'login';
    $('#backLoginBtn').hidden = !recover;
    $('#authMsg').textContent = '';
    $('#authMsg').className = 'auth-msg';
  }

  function setAuthMsg(msg, cls) {
    const n = $('#authMsg');
    n.textContent = msg || '';
    n.className = 'auth-msg' + (cls ? ' ' + cls : '');
  }

  async function onAuthSubmit(e) {
    e.preventDefault();
    if (!SB) return;
    const email = $('#authEmail').value.trim();
    const pass = $('#authPass').value;
    const name = $('#authName').value.trim();
    if (authMode === 'signup' && !$('#authTerms').checked) {
      setAuthMsg('Para crear la cuenta tienes que aceptar las condiciones de uso y la política de datos.', 'err');
      return;
    }
    const btn = $('#authSubmit');
    btn.disabled = true;
    setAuthMsg('');
    try {
      if (authMode === 'recover') {
        const { error } = await SB.auth.resetPasswordForEmail(email, {
          redirectTo: location.origin + location.pathname
        });
        if (error) throw error;
        setAuthMsg('Si existe una cuenta con ese email, te hemos enviado un enlace para crear una nueva contraseña. Revisa también la carpeta de spam.', 'ok');
      } else if (authMode === 'newpass') {
        const { error } = await SB.auth.updateUser({ password: pass });
        if (error) throw error;
        $('#authModal').classList.remove('open');
        toast('Contraseña actualizada. Ya puedes seguir practicando.', 'ok');
      } else if (authMode === 'signup') {
        if (!$('#termsBox').open) $('#termsBox').open = true;
        const blocks = [...document.querySelectorAll('input[name="signupBlock"]:checked')].map(i => i.value);
        const { data, error } = await SB.auth.signUp({
          email,
          password: pass,
          options: {
            data: {
              display_name: name || email.split('@')[0],
              blocks,
              terms_accepted_at: new Date().toISOString(),
              terms_version: '2026-11'
            }
          }
        });
        if (error) throw error;
        if (data.session) {
          $('#authModal').classList.remove('open');
          toast('Cuenta creada. ¡Bienvenido!', 'ok');
          if (state.page === 'inicio') setPage('preguntas', { push: true });
        } else {
          setAuthMsg('Cuenta creada. Revisa tu correo para confirmarla y después inicia sesión.', 'ok');
        }
      } else {
        const { error } = await SB.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;
        $('#authModal').classList.remove('open');
        toast('Sesión iniciada', 'ok');
        if (state.page === 'inicio') setPage('preguntas', { push: true });
      }
    } catch (err) {
      setAuthMsg(authError(err), 'err');
    } finally {
      btn.disabled = false;
    }
  }

  // ============================================================
  //  Analítica propia (sin cookies ni terceros)
  // ============================================================
  function visitorId() {
    try {
      let v = localStorage.getItem('ope-visitor');
      if (!v) {
        v = (window.crypto && crypto.randomUUID)
          ? crypto.randomUUID()
          : 'v-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        localStorage.setItem('ope-visitor', v);
      }
      return v;
    } catch (e) { return 'anonimo'; }
  }

  let lastTrack = { path: '', ts: 0 };
  function trackPage(page) {
    if (!SB) return;
    const p = page === 'preguntas' ? 'preguntas/' + state.bat : String(page || 'inicio');
    const now = Date.now();
    if (lastTrack.path === p && now - lastTrack.ts < 10000) return;
    lastTrack = { path: p, ts: now };
    try {
      SB.rpc('log_page_view', { p_path: p, p_visitor: visitorId() })
        .then(r => { if (r && r.error) console.warn('[analitica]', r.error.message); })
        .catch(() => { /* sin analítica */ });
    } catch (e) { /* la web sigue funcionando */ }
  }

  // ============================================================
  //  Confirmaciones
  // ============================================================
  async function confirmAnswer(uid) {
    if (!session) return openAuth();
    const { error } = await SB.from('confirmations').upsert({
      user_id: session.user.id,
      question_uid: uid,
      is_correct: true,
      suggested_answer: null,
      comment: null
    }, { onConflict: 'question_uid,user_id' });
    if (error) { toast('No se pudo guardar la confirmación: ' + error.message, 'err'); return; }
    toast('Respuesta confirmada. ¡Gracias!', 'ok');
    await Promise.all([loadConfirmationStats(), loadMyConfirmations()]);
    renderAll(true);
  }

  async function withdrawConfirmation(uid) {
    if (!session) return;
    const { error } = await SB.from('confirmations').delete()
      .eq('question_uid', uid).eq('user_id', session.user.id);
    if (error) { toast('No se pudo retirar: ' + error.message, 'err'); return; }
    toast('Confirmación retirada', 'ok');
    await Promise.all([loadConfirmationStats(), loadMyConfirmations()]);
    renderAll(true);
  }

  function openDispute(uid) {
    if (!session) return openAuth();
    const q = questions[uid];
    if (!q) return;
    disputeUid = uid;
    $('#disputeQ').innerHTML = `<b>Pregunta ${q.numero}.</b> ${esc(q.pregunta)}`;
    $('#disputeOpts').innerHTML = optionOrder(q).map((k, i) => {
      const v = (q.opciones || {})[k];
      const label = String.fromCharCode(97 + i);
      return `<label class="disopt"><input type="radio" name="disopt" value="${k}"><span><b>${label})</b> ${esc(v)}</span></label>`;
    }).join('');
    $('#disputeComment').value = '';
    $('#disputeMsg').textContent = '';
    $('#disputeModal').classList.add('open');
  }

  async function submitDispute() {
    if (!session || !disputeUid) return;
    const picked = document.querySelector('input[name="disopt"]:checked');
    if (!picked) { $('#disputeMsg').textContent = 'Selecciona la opción que crees que es correcta.'; return; }
    const comment = $('#disputeComment').value.trim() || null;
    const btn = $('#disputeSubmit');
    btn.disabled = true;
    const { error } = await SB.from('confirmations').upsert({
      user_id: session.user.id,
      question_uid: disputeUid,
      is_correct: false,
      suggested_answer: picked.value,
      comment
    }, { onConflict: 'question_uid,user_id' });
    btn.disabled = false;
    if (error) { $('#disputeMsg').textContent = 'No se pudo guardar: ' + error.message; return; }
    $('#disputeModal').classList.remove('open');
    toast('Gracias. Tu corrección queda registrada para revisión.', 'ok');
    await Promise.all([loadConfirmationStats(), loadMyConfirmations()]);
    renderAll(true);
  }

  function confirmBadges(q) {
    const st = confirmStats[q.uid] || {};
    const n = st.confirms || 0;
    const d = st.disputes || 0;
    const mine = myConf[q.uid];
    const names = Array.isArray(st.confirmers) ? st.confirmers.filter(Boolean) : [];
    let html = '';
    if (n > 0) {
      const onlyMe = mine && mine.is_correct && n === 1;
      const who = names.length ? ` (${names.join(', ')})` : '';
      const label = onlyMe ? '&#10003; Confirmada por ti' : `&#10003; Confirmada por ${n} usuario${n === 1 ? '' : 's'}`;
      html += `<span class="tag conf-ok" title="${esc((onlyMe ? 'Tu confirmación' : 'Confirmada por' + who))}">${label}</span>`;
    } else {
      html += '<span class="tag conf-none">Sin confirmar</span>';
    }
    if (d > 0) {
      html += `<span class="tag conf-bad" title="${esc(d + ' usuario(s) creen que la respuesta es incorrecta')}">&#9888; ${d} en desacuerdo</span>`;
    }
    if (mine && mine.is_correct && n > 1) html += '<span class="tag conf-me">Tu confirmación</span>';
    return html;
  }

  function confirmRow(q) {
    if (!HAS_CONFIG) return '';
    const st = confirmStats[q.uid] || {};
    const mine = myConf[q.uid];
    if (!session) {
      return `<div class="confirm-row">
        <span class="confirm-hint">Inicia sesión para confirmar si esta respuesta es correcta.</span>
        <button class="btn" type="button" data-auth-open="1">Iniciar sesión</button>
      </div>`;
    }
    if (mine && mine.is_correct) {
      return `<div class="confirm-row">
        <span class="confirm-done">&#10003; Has confirmado esta respuesta como correcta</span>
        <button class="btn ghost" type="button" data-unconfirm="${q.uid}">Retirar</button>
      </div>`;
    }
    if (mine && !mine.is_correct) {
      return `<div class="confirm-row">
        <span class="confirm-done bad">&#9888; Has indicado que la respuesta correcta es <b>${esc(mine.suggested_answer ? displayLetter(q, mine.suggested_answer) : '?')})</b></span>
        <button class="btn ghost" type="button" data-unconfirm="${q.uid}">Retirar</button>
      </div>`;
    }
    const count = st.confirms
      ? `<span class="confirm-count">${st.confirms} confirmación${st.confirms === 1 ? '' : 'es'} tuya${st.confirms === 1 ? '' : 's'} o de tu grupo</span>`
      : '';
    return `<div class="confirm-row">
      <button class="btn confirm" type="button" data-confirm="${q.uid}">&#10003; Confirmar respuesta correcta</button>
      <button class="btn ghost" type="button" data-dispute="${q.uid}">No es correcta</button>
      ${count}
    </div>`;
  }

  // ============================================================
  //  Lista lateral y filtros
  // ============================================================
  function matchesFilters(unit) {
    const st = state;
    if (st.topic !== 'all') {
      const topics = new Set(unit.questions.map(topicOf));
      if (!topics.has(st.topic)) return false;
    }
    if (st.status !== 'all') {
      const has = unit.questions.some(q => {
        const a = viewAnswers()[q.uid];
        if (st.status === 'pending') return !a;
        if (st.status === 'wrong') return a && !a.ok;
        if (st.status === 'right') return a && a.ok;
        return true;
      });
      if (!has) return false;
    }
    if (st.conf !== 'all') {
      const has = unit.questions.some(q => {
        const c = q.confidence || 0;
        if (st.conf === 'hi') return c >= 80;
        if (st.conf === 'mid') return c >= 60 && c < 80;
        return c < 60;
      });
      if (!has) return false;
    }
    if (st.text.trim()) {
      const t = norm(st.text);
      let hay = unit.questions.map(q =>
        norm(String(q.numero)) + ' ' + norm(q.pregunta) + ' ' +
        Object.values(q.opciones || {}).map(norm).join(' ') + ' ' + norm(q.tema || '')
      ).join(' ');
      if (unit.type === 'case') hay += ' ' + norm(cases[unit.key].contexto);
      if (!hay.includes(t)) return false;
    }
    return true;
  }

  function poolUnits() {
    let base = unitsFor(state.bat);
    const rg = reviewGroup();
    if (rg) {
      base = base.map(u => {
        const qs = u.questions.filter(q => rg.answers[q.uid]);
        if (!qs.length) return null;
        return Object.assign({}, u, { questions: qs, reviewTotal: u.questions.length });
      }).filter(Boolean);
    }
    let arr = base.filter(matchesFilters);
    if (state.shuffle) {
      const pos = new Map(state.shuffle.map((u, i) => [u, i]));
      arr = arr.slice().sort((a, b) => {
        const pa = pos.has(unitKey(a)) ? pos.get(unitKey(a)) : 1e9;
        const pb = pos.has(unitKey(b)) ? pos.get(unitKey(b)) : 1e9;
        return pa - pb;
      });
    }
    return arr;
  }

  function currentUnitKey() {
    return state.view === 'case' ? 'case-' + state.caseId : state.uid;
  }

  function stats() {
    const all = Object.values(questions).filter(q => q.bat === state.bat);
    let done = 0, ok = 0;
    const ans = viewAnswers();
    for (const q of all) { const a = ans[q.uid]; if (a) { done++; if (a.ok) ok++; } }
    return { total: all.length, done, ok };
  }

  function updateStats() {
    const s = stats();
    $('#statDone').textContent = s.done + '/' + s.total;
    $('#statOK').textContent = s.done ? Math.round(s.ok * 100 / s.done) + '%' : '0%';
    $('#bar').style.width = (s.done * 100 / s.total) + '%';
  }

  function collapsePicker() {
    if (window.innerWidth >= 900) return;
    const pick = $('#asideQuestions');
    if (pick && pick.open !== undefined) pick.open = false;
  }

  function renderList() {
    const arr = poolUnits();
    const ans = viewAnswers();
    const rg = reviewGroup();
    const box = $('#qlist');
    box.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const u of arr) {
      const cur = unitKey(u) === currentUnitKey();
      if (u.type === 'case') {
        const total = rg ? (u.reviewTotal || u.questions.length) : u.questions.length;
        const answered = rg ? u.questions.length : u.questions.filter(q => ans[q.uid]).length;
        const anyDone = answered > 0;
        const anyWrong = u.questions.some(q => { const a = ans[q.uid]; return a && !a.ok; });
        const allDone = !rg && answered === total;
        const allCorrect = allDone && !anyWrong;
        const allConf = u.questions.every(q => (confirmStats[q.uid] || {}).confirms > 0);
        const stateCls = rg
          ? (anyWrong ? ' bad' : ' ok')
          : (allDone ? (allCorrect ? ' ok' : ' bad') : (anyWrong ? ' bad' : ''));
        const dotCls = rg || allDone || anyWrong ? '' : (anyDone ? ' part' : '');
        const b = el('button', 'qitem caseitem' + stateCls + (cur ? ' cur' : ''));
        b.innerHTML = `<span class="dot${dotCls}"></span>` +
          `<span class="casename">Caso ${u.id}</span><small>${u.desde}&ndash;${u.hasta}</small>` +
          (allConf ? '<span class="confmark" title="Todas las preguntas confirmadas">&#10003;</span>' : '');
        b.title = `Caso clínico ${u.id} · preguntas ${u.desde}-${u.hasta}` +
          (rg ? ` · ${answered}/${total} en este intento` : (answered ? ` · ${answered}/${total} respondidas` : '')) +
          (anyWrong ? ' · con fallos' : '');
        b.onclick = () => { goUnit(u); closeSidebar(true); collapsePicker(); };
        frag.appendChild(b);
      } else {
        const q = u.questions[0];
        const a = ans[q.uid];
        const confirmed = (confirmStats[q.uid] || {}).confirms > 0;
        const b = el('button', 'qitem' + (a ? (a.ok ? ' ok' : ' bad') : '') + (cur ? ' cur' : '') + (confirmed ? ' confirmed' : ''));
        b.innerHTML = `<span class="dot"></span>${q.numero}`;
        b.title = q.pregunta.slice(0, 90) + (confirmed ? ' · Respuesta confirmada' : '');
        b.onclick = () => { go(q.uid); closeSidebar(true); collapsePicker(); };
        frag.appendChild(b);
      }
    }
    box.appendChild(frag);
    const totalQ = arr.reduce((n, u) => n + u.questions.length, 0);
    const nCases = arr.filter(u => u.type === 'case').length;
    $('#viewCount').textContent = totalQ + ' pregunta' + (totalQ === 1 ? '' : 's') +
      (rg ? ' en este intento' : (nCases ? ' · ' + nCases + ' caso' + (nCases === 1 ? '' : 's') : ''));
    const cur = box.querySelector('.cur');
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }

  // ============================================================
  //  Tarjeta principal
  // ============================================================
  function confidenceBadge(c) {
    const cls = c >= 80 ? 'conf-hi' : c >= 60 ? 'conf-mid' : 'conf-low';
    return `<span class="tag ${cls}">Seguridad ${c}%</span>`;
  }

  function sourceHtml(q) {
    const s = q.source || {};
    if (!s.documento && !s.extracto) return '';
    const refDiff = s.referencia && s.referencia !== s.documento;
    const qq = encodeURIComponent((s.documento || '') + ' ' + (s.referencia || ''));
    const esGuia = /bib\.\s*(8|11|12)\b/.test(s.documento || '');
    const searchUrl = 'https://www.google.com/search?q=' + qq + (esGuia ? '' : '&tbm=bks');
    return `<div class="source show">
      <h4>Dónde está la respuesta</h4>
      <div class="doc">${esc(s.documento || '')}</div>
      ${refDiff ? `<div class="ref">${esc(s.referencia)}</div>` : ''}
      ${s.extracto ? `<blockquote>${esc(s.extracto)}</blockquote>` : ''}
      ${s.linea ? `<div class="lines">Archivo: ${esc(s.texto || s.archivo || '')} &middot; línea ${s.linea}${s.linea_fin && s.linea_fin !== s.linea ? '&ndash;' + s.linea_fin : ''}</div>` : ''}
      <div class="src-actions">
        ${s.visor ? `<a class="btn" href="${esc(s.visor)}" target="_blank" rel="noopener">Abrir texto${s.linea ? ' (línea ' + s.linea + ')' : ''}</a>` : ''}
        ${s.pdf ? `<a class="btn" href="${esc(s.pdf)}" target="_blank" rel="noopener">Abrir PDF</a>` : ''}
        ${s.url ? `<a class="btn" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.urlLabel || 'Consultar fuente')}</a>` : (!s.disponible ? `<a class="btn" href="${searchUrl}" target="_blank" rel="noopener">Buscar esta referencia</a>` : '')}
      </div>
      ${!s.disponible ? '<div class="lines">El texto completo no está disponible en local: es un libro o recurso con copyright. Se indica la referencia y el tema donde se encuentra.</div>' : ''}
      ${(q.confidence || 0) < 60 ? '<div class="lines">&#9888; Respuesta de baja seguridad: conviene verificarla en la fuente original.</div>' : ''}
    </div>`;
  }

  function questionCopyText(q) {
    const lines = [];
    lines.push('Pregunta ' + q.numero + (q.tema ? ' · ' + q.tema : ''));
    if (q.caso != null) lines.push('Caso clínico ' + q.caso);
    if (q.contexto) { lines.push(''); lines.push(String(q.contexto).trim()); }
    lines.push('');
    lines.push(String(q.pregunta || '').trim());
    lines.push('');
    const order = optionOrder(q);
    order.forEach((k, i) => lines.push(String.fromCharCode(97 + i) + ') ' + (q.opciones || {})[k]));
    return lines.join('\n');
  }

  function correctionNotice(q) {
    const o = overrides[q.uid];
    if (!o) return '';
    const oldK = o.previous_answer;
    const newK = o.answer;
    const oldTxt = oldK && q.opciones ? q.opciones[oldK] : null;
    const newTxt = newK && q.opciones ? q.opciones[newK] : null;
    return `<div class="correction-notice">
      <b class="title">Respuesta modificada</b>
      <div class="row old">Antes: <b>${oldK ? esc(displayLetter(q, oldK)) + ')' : '—'}</b> ${oldTxt ? esc(oldTxt) : ''}</div>
      <div class="row new">Ahora: <b>${newK ? esc(displayLetter(q, newK)) + ')' : '—'}</b> ${newTxt ? esc(newTxt) : ''}</div>
      ${o.updated_at ? `<div class="date">Fecha del cambio: ${esc(fmtDate(o.updated_at))}</div>` : ''}
    </div>`;
  }

  function confCommentsHtml(q) {
    const st = confirmStats[q.uid] || {};
    const list = Array.isArray(st.comments) ? st.comments : [];
    if (!list.length) return '';
    return `<div class="notes-group"><b>Comentarios del grupo</b>${list.map(c => {
      const ans = c.answer ? `<b>${esc(c.answer)})</b> ` : '';
      return `<div class="note-group-item"><span class="note-author">${esc(c.name || 'Usuario')}</span>
        <span class="note-date">${esc(fmtDate(c.at))}</span>
        <div class="note-body">${ans}${esc(c.comment || '')}</div></div>`;
    }).join('')}</div>`;
  }

  function notesHtml(q) {
    const n = noteOf(q.uid) || {};
    const shared = groupNotes[q.uid] || [];
    const groupBlock = shared.length
      ? `<div class="notes-group"><b>Comentarios del grupo</b>${shared.map(c =>
          `<div class="note-group-item"><span class="note-author">${esc(c.name || 'Usuario')}</span>
            <span class="note-date">${esc(fmtDate(c.updated_at))}</span>
            <div class="note-body">${esc(c.body)}</div></div>`).join('')}</div>`
      : '';
    return `<div class="notes-box" data-note-box="${q.uid}">
      <div class="notes-head"><b>Mis anotaciones</b><span class="notes-state" data-note-state>${n.body ? 'Guardadas' : 'Sin anotaciones'}</span></div>
      <textarea class="notes-input" data-note-input="${q.uid}" rows="3" placeholder="Escribe aquí tus anotaciones para esta pregunta. Solo las ves tú.">${esc(n.body || '')}</textarea>
      <div class="notes-actions">
        <label class="notes-share"><input type="checkbox" data-note-share="${q.uid}" ${n.shared ? 'checked' : ''} ${session ? '' : 'disabled'}> Compartir con mi grupo</label>
        <button class="btn" type="button" data-note-save="${q.uid}">Guardar</button>
        <button class="btn ghost" type="button" data-note-del="${q.uid}" ${n.body ? '' : 'hidden'}>Borrar</button>
      </div>
      ${session && !currentStudyGroup() ? '<div class="notes-hint">Las anotaciones son privadas. Crea o únete a un grupo para compartirlas.</div>' : ''}
      ${groupBlock}
    </div>`;
  }

  async function persistNote(uid) {
    const box = document.querySelector(`[data-note-box="${uid}"]`);
    if (!box) return;
    const input = box.querySelector('[data-note-input]');
    const share = box.querySelector('[data-note-share]');
    const state = box.querySelector('[data-note-state]');
    const del = box.querySelector('[data-note-del]');
    const body = input ? input.value : '';
    try {
      if (!String(body).trim()) {
        await deleteNote(uid);
        if (state) state.textContent = 'Sin anotaciones';
        if (del) del.hidden = true;
        return;
      }
      await saveNote(uid, body, share ? share.checked : false);
      if (state) state.textContent = 'Guardadas ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
      if (del) del.hidden = false;
    } catch (e) {
      if (state) state.textContent = 'No se pudo guardar';
      toast('No se pudo guardar la anotación: ' + (e.message || e), 'err');
    }
  }

  function questionHtml(q, opts) {    opts = opts || {};
    const a = viewAnswers()[q.uid];
    const review = !!reviewGroup();
    const entries = optionOrder(q).map(k => [k, (q.opciones || {})[k]]);
    let html = `<div class="qhead">
      <span class="num">Pregunta ${q.numero}</span>
      ${opts.caseView ? '' : `<span class="tag">${esc(topicOf(q))}</span>`}
      ${confirmBadges(q)}
      ${!q.answer ? '<span class="tag conf-bad">Sin respuesta válida</span>' : ''}
      ${review && !a
        ? '<span class="tag conf-none">No respondida en este intento</span>'
        : (a ? confidenceBadge(q.confidence || 0) : '<span class="tag">Respuesta deducida · no oficial</span>')}
      <button class="btn q-copy" type="button" data-copy-question="${q.uid}" title="Copiar la pregunta y sus opciones">Copiar</button>
    </div>
    ${correctionNotice(q)}`;

    if (q.contexto && !opts.caseView) {
      html += `<div class="case">
        <div class="case-top"><b>Caso clínico ${q.caso || ''}</b><button class="btn case-copy" type="button" data-copy-case="1">Copiar</button></div>
        <div class="txt">${esc(q.contexto)}</div>${q.caso != null ? figuresHtml(q.bat + ':' + q.caso) : ''}
      </div>`;
    }
    html += `<h2 class="question">${esc(q.pregunta)}</h2>`;
    if (!q.answer) {
      html += `<div class="notes">${esc(q.notas || 'Pregunta defectuosa: no tiene una respuesta correcta validada.')} No se puede responder hasta que un administrador establezca la respuesta correcta.</div>`;
    }
    html += '<div class="options">' + entries.map(([k, v], i) => {
      let cls = 'opt';
      if (a) {
        if (k === q.answer) cls += ' correct';
        else if (k === a.pick) cls += ' wrong';
        else cls += ' dim';
      }
      const label = String.fromCharCode(97 + i);
      return `<button class="${cls}" type="button" data-k="${k}" data-uid="${q.uid}" ${(a || review || !q.answer) ? 'disabled' : ''}><span class="k">${label}</span><span class="t">${esc(v)}</span></button>`;
    }).join('') + '</div>';

    if (a) {
      const ok = a.pick === q.answer;
      html += `<div class="feedback show ${ok ? 'ok' : 'bad'}">${ok ? '&#10003; Correcto' : '&#10007; Incorrecto'}
        <small>Tu respuesta: <b>${esc(displayLetter(q, a.pick))})</b> ${esc(q.opciones[a.pick] || '')} &middot;
        Correcta: <b>${esc(displayLetter(q, q.answer))})</b> ${esc(q.opciones[q.answer])}</small></div>`;
      html += sourceHtml(q);
      if (q.notas) html += `<div class="notes">${esc(q.notas)}</div>`;
    } else if (review) {
      html += '<div class="notes">Esta pregunta no se respondió en este intento.</div>';
    }
    if (!review && q.answer) html += confirmRow(q);
    html += confCommentsHtml(q);
    html += notesHtml(q);
    return html;
  }

  function navHtml() {
    const arr = poolUnits();
    const key = currentUnitKey();
    const idx = arr.findIndex(u => unitKey(u) === key);
    const cur = idx >= 0 ? arr[idx] : null;
    const label = cur && cur.type === 'case'
      ? `Caso ${cur.id} · preguntas ${cur.desde}&ndash;${cur.hasta}`
      : '';
    return `<div class="nav">
      <button class="btn" id="prevBtn" type="button" ${idx <= 0 ? 'disabled' : ''}>&larr; Anterior</button>
      <span class="mid">${idx >= 0 ? (idx + 1) + ' de ' + arr.length : ''}${label ? ' &middot; ' + label : ''}</span>
      <button class="btn primary" id="nextBtn" type="button" ${idx < 0 || idx >= arr.length - 1 ? 'disabled' : ''}>Siguiente &rarr;</button>
    </div>`;
  }

  // Figuras de casos clínicos: imágenes locales en img/ (no en Supabase)
  const CASE_FIGURES = {
    'fem:9': [
      { src: 'img/infecciosas/caso9-figura1.jpg', cap: 'Figura 1', alt: 'Lesiones cutáneas en el tronco' },
      { src: 'img/infecciosas/caso9-figura2.jpg', cap: 'Figura 2', alt: 'Radiografía de tórax' }
    ]
  };
  function figuresHtml(key) {
    const figs = CASE_FIGURES[key];
    if (!figs || !figs.length) return '';
    return '<div class="case-figs">' + figs.map(f => `<figure><img src="${esc(f.src)}" alt="${esc(f.alt)}" loading="lazy" onerror="this.closest('figure').hidden=true"><figcaption>${esc(f.cap)}</figcaption></figure>`).join('') + '</div>';
  }

  function caseHtml(c) {
    const rg = reviewGroup();
    const ans = viewAnswers();
    const qs = rg ? c.questions.filter(q => ans[q.uid]) : c.questions;
    const answered = qs.filter(q => ans[q.uid]).length;
    const confirmed = qs.filter(q => (confirmStats[q.uid] || {}).confirms > 0).length;
    let html = `<div class="case-head">
      <span class="num">Caso clínico ${c.id}</span>
      <span class="tag">Preguntas ${c.desde}&ndash;${c.hasta}</span>
      <span class="tag">${rg ? `${answered} de ${c.questions.length} en este intento` : `${answered}/${c.questions.length} respondidas`}</span>
      <span class="tag ${confirmed ? 'conf-ok' : 'conf-none'}">${confirmed ? '&#10003; ' + confirmed + ' confirmada' + (confirmed === 1 ? '' : 's') : 'Sin confirmar'}</span>
    </div>`;
    if (c.contexto) {
      html += `<div class="case case-full">
        <div class="case-top"><b>Enunciado del caso</b><button class="btn case-copy" type="button" data-copy-case="1">Copiar</button></div>
        <div class="txt">${esc(c.contexto)}</div>${figuresHtml(c.key)}
      </div>`;
    }
    html += `<div class="case-progress">${rg
      ? 'Mostrando solo las preguntas respondidas en este intento.'
      : 'Responde a todas las preguntas del caso. Puedes confirmar cada respuesta por separado.'}</div>`;
    if (!qs.length) {
      html += '<div class="notes">No hay preguntas de este caso en este intento.</div>';
    } else {
      html += qs.map(q => `<section class="case-sub" data-uid="${q.uid}">${questionHtml(q, { caseView: true })}</section>`).join('');
    }
    html += navHtml();
    return html;
  }

  function renderCard(preserveScroll) {
    const y = preserveScroll ? window.scrollY : 0;
    const card = $('#card');
    if (state.view === 'case') {
      const c = cases[state.caseId];
      if (!c) { card.innerHTML = '<div class="empty">Caso clínico no encontrado.</div>'; return; }
      card.innerHTML = reviewBanner() + caseHtml(c);
    } else {
      const q = questions[state.uid];
      if (!q) {
        card.innerHTML = '<div class="empty">No hay preguntas con los filtros seleccionados.</div>';
        return;
      }
      card.innerHTML = reviewBanner() + questionHtml(q, { caseView: false }) + navHtml();
    }
    bindCard();
    if (preserveScroll) requestAnimationFrame(() => { try { window.scrollTo(0, y); } catch (e) { /* navegador sin scroll */ } });
  }

  function bindCard() {
    const card = $('#card');
    card.querySelectorAll('.opt').forEach(b => {
      b.onclick = () => answer(b.dataset.uid || state.uid, b.dataset.k);
    });
    card.querySelectorAll('[data-confirm]').forEach(b => { b.onclick = () => confirmAnswer(b.dataset.confirm); });
    card.querySelectorAll('[data-dispute]').forEach(b => { b.onclick = () => openDispute(b.dataset.dispute); });
    card.querySelectorAll('[data-unconfirm]').forEach(b => { b.onclick = () => withdrawConfirmation(b.dataset.unconfirm); });
    card.querySelectorAll('[data-auth-open]').forEach(b => { b.onclick = () => openAuth(); });
    card.querySelectorAll('[data-note-save]').forEach(b => { b.onclick = () => persistNote(b.dataset.noteSave); });
    card.querySelectorAll('[data-note-del]').forEach(b => {
      b.onclick = async () => {
        const uid = b.dataset.noteDel;
        try {
          await deleteNote(uid);
          const box = document.querySelector(`[data-note-box="${uid}"]`);
          if (box) {
            const input = box.querySelector('[data-note-input]');
            if (input) input.value = '';
            const state = box.querySelector('[data-note-state]');
            if (state) state.textContent = 'Sin anotaciones';
          }
          b.hidden = true;
        } catch (e) { toast('No se pudo borrar: ' + (e.message || e), 'err'); }
      };
    });
    card.querySelectorAll('[data-note-input]').forEach(t => {
      t.onblur = () => {
        const uid = t.dataset.noteInput;
        const current = (noteOf(uid) || {}).body || '';
        if (String(t.value).trim() !== String(current).trim()) persistNote(uid);
      };
    });
    card.querySelectorAll('[data-note-share]').forEach(c => {
      c.onchange = () => {
        if (!session) return;
        persistNote(c.dataset.noteShare);
      };
    });
    const exitBtn = $('#exitReviewBtn');
    if (exitBtn) exitBtn.onclick = () => exitReview();
    card.querySelectorAll('[data-copy-case]').forEach(b => {
      b.onclick = () => {
        const box = b.closest('.case');
        const txt = box ? box.querySelector('.txt') : null;
        copyText(txt ? (txt.innerText || txt.textContent || '') : '');
      };
    });
    card.querySelectorAll('[data-copy-question]').forEach(b => {
      b.onclick = () => {
        const q = questions[b.dataset.copyQuestion];
        if (q) copyText(questionCopyText(q));
      };
    });
    const prev = $('#prevBtn'), next = $('#nextBtn');
    if (prev) prev.onclick = () => jump(-1);
    if (next) next.onclick = () => jump(1);
  }

  function renderAll(preserveScroll) {
    renderCard(preserveScroll);
    renderList();
    updateStats();
    renderCrumbs();
  }

  // ============================================================
  //  Páginas, menú lateral y migas de pan
  // ============================================================
  const PAGES = ['inicio', 'preguntas', 'bibliografia', 'ranking', 'baremo', 'propuestas', 'admin'];

  function renderHome() {
    $('#homeBats').innerHTML = BAT_KEYS.map(k => {
      const n = (BATS[k].data.preguntas || []).length;
      return `<li><b>${esc(BATS[k].label)}</b><small>${n ? n + ' preguntas' : esc(BATS[k].sub)}</small></li>`;
    }).join('');
    renderGroupChip();
    renderHomeGroup();
  }

  function renderGroupChip() {
    const chip = $('#groupChip');
    if (!chip) return;
    const g = session ? currentStudyGroup() : null;
    if (!g) { chip.hidden = true; chip.textContent = ''; return; }
    chip.hidden = false;
    chip.innerHTML = '&#128101; ' + esc(g.name);
    chip.title = 'Grupo activo · código ' + g.code;
    chip.onclick = () => setPage('inicio', { push: true });
  }

  function renderHomeGroup() {
    const box = $('#homeGroupBody');
    if (!box) return;
    if (!HAS_CONFIG) {
      box.innerHTML = '<div class="notes">Los grupos de estudio necesitan Supabase. La web está en modo local, así que solo puedes estudiar de forma individual (con tus anotaciones guardadas en este navegador).</div>';
      return;
    }
    if (!session) {
      box.innerHTML = `<div class="notes">Inicia sesión para crear un grupo o unirte a uno con un código de invitación. En grupo, todos veis las confirmaciones y los comentarios que compartáis.</div>
        <button class="btn primary" id="groupLoginBtn" type="button">Iniciar sesión</button>`;
      const b = $('#groupLoginBtn');
      if (b) b.onclick = () => openAuth('login');
      return;
    }
    const active = currentStudyGroup();
    const list = myGroups.length
      ? myGroups.map(g => `<button class="gitem${active && active.id === g.id ? ' on' : ''}" type="button" data-group-active="${g.id}">
          <span class="gname">${esc(g.name)}${g.is_owner ? ' <span class="gowner">admin</span>' : ''}</span>
          <span class="gmeta">${g.members} miembro${g.members === 1 ? '' : 's'} · código <b>${esc(g.code)}</b></span>
        </button>`).join('')
      : '<div class="notes">Todavía no tienes grupos. Crea uno e invita a quien quieras con el código.</div>';
    box.innerHTML = `<div class="glist">${list}</div>
      <div class="gforms">
        <div class="gform">
          <label for="groupNewName">Crear un grupo</label>
          <div class="grow"><input id="groupNewName" maxlength="60" placeholder="Nombre del grupo"><button class="btn primary" id="groupCreateBtn" type="button">Crear grupo</button></div>
        </div>
        <div class="gform">
          <label for="groupJoinCode">Aceptar una invitación</label>
          <div class="grow"><input id="groupJoinCode" maxlength="12" placeholder="Código de invitación"><button class="btn" id="groupJoinBtn" type="button">Unirme</button></div>
        </div>
      </div>
      <div class="auth-msg" id="groupMsg"></div>
      <div class="group-actions">
        ${active ? `<button class="btn ghost" id="groupLeaveBtn" type="button">Salir de «${esc(active.name)}»</button>` : ''}
        <button class="btn" id="groupHomePractice" type="button">Empezar a practicar</button>
      </div>`;

    box.querySelectorAll('[data-group-active]').forEach(b => {
      b.onclick = () => setActiveStudyGroup(b.dataset.groupActive);
    });
    const msg = (text, cls) => { const n = $('#groupMsg'); if (n) { n.textContent = text; n.className = 'auth-msg' + (cls ? ' ' + cls : ''); } };
    const createBtn = $('#groupCreateBtn');
    if (createBtn) createBtn.onclick = async () => {
      const name = ($('#groupNewName').value || '').trim();
      if (name.length < 2) { msg('Escribe un nombre de al menos 2 caracteres.', 'err'); return; }
      createBtn.disabled = true;
      try {
        const g = await createStudyGroup(name);
        await Promise.all([loadConfirmationStats(), loadGroupNotes()]);
        renderGroupChip();
        renderHomeGroup();
        renderAll(true);
        msg('Grupo «' + g.name + '» creado. Código de invitación: ' + g.code + '. Compártelo con quien quieras.', 'ok');
        toast('Grupo creado · código ' + g.code, 'ok');
      } catch (e) {
        msg('No se pudo crear el grupo: ' + (e.message || e), 'err');
        createBtn.disabled = false;
      }
    };
    const joinBtn = $('#groupJoinBtn');
    if (joinBtn) joinBtn.onclick = async () => {
      const code = ($('#groupJoinCode').value || '').trim();
      if (!code) { msg('Escribe el código de invitación.', 'err'); return; }
      joinBtn.disabled = true;
      try {
        const g = await joinStudyGroup(code);
        await Promise.all([loadConfirmationStats(), loadGroupNotes()]);
        renderGroupChip();
        renderHomeGroup();
        renderAll(true);
        msg('Te has unido a «' + g.name + '».', 'ok');
      } catch (e) {
        msg('No se pudo unir: ' + (e.message || e), 'err');
        joinBtn.disabled = false;
      }
    };
    const leaveBtn = $('#groupLeaveBtn');
    if (leaveBtn) leaveBtn.onclick = async () => {
      const g = currentStudyGroup();
      if (!g) return;
      const ok = await openAsk({ title: 'Salir del grupo', text: '¿Salir de «' + g.name + '»? Dejarás de ver sus confirmaciones y comentarios.', okText: 'Salir', danger: true });
      if (!ok) return;
      try {
        await leaveStudyGroup(g.id);
        await loadConfirmationStats();
        renderGroupChip();
        renderHomeGroup();
        renderAll(true);
      } catch (e) { msg('No se pudo salir del grupo: ' + (e.message || e), 'err'); }
    };
    const practice = $('#groupHomePractice');
    if (practice) practice.onclick = () => setPage('preguntas', { push: true });
  }

  function renderCrumbs() {
    const box = $('#crumbs');
    if (!box) return;
    const sep = '<span class="sep">/</span>';
    const home = '<button type="button" data-page="inicio">Inicio</button>';
    let html = home;
    if (state.page === 'bibliografia') {
      html += sep + '<span aria-current="page">Bibliografía</span>';
    } else if (state.page === 'ranking') {
      html += sep + '<span aria-current="page">Fallos</span>';
    } else if (state.page === 'baremo') {
      html += sep + '<span aria-current="page">Baremo</span>';
    } else if (state.page === 'propuestas') {
      html += sep + '<span aria-current="page">Propuestas</span>';
    } else if (state.page === 'admin') {
      html += sep + '<span aria-current="page">Administración</span>';
    } else {
      let current = 'Preguntas';
      if (state.view === 'case') {
        const c = cases[state.caseId];
        current = 'Caso clínico ' + (c ? c.id : state.caseId);
      } else {
        const q = questions[state.uid];
        if (q) current = 'Pregunta ' + q.numero;
      }
      html += sep + '<button type="button" data-page="preguntas">Preguntas</button>' +
        sep + `<span aria-current="page">${esc(current)}</span>`;
    }
    box.innerHTML = html;
    box.querySelectorAll('[data-page]').forEach(b => {
      b.onclick = () => setPage(b.dataset.page);
    });
  }

  function setPage(page, opts) {
    opts = opts || {};
    if (!PAGES.includes(page)) page = 'preguntas';
    if (page === 'admin' && !canAdmin()) {
      page = 'preguntas';
      opts.skipHash = false;
      toast('El panel de administración solo está disponible para administradores.', 'err');
    }
    state.page = page;
    const onQuestions = page === 'preguntas';
    document.body.classList.toggle('page-preguntas', onQuestions);
    $('#pageHome').hidden = page !== 'inicio';
    $('#pageQuestions').hidden = !onQuestions;
    $('#pageBib').hidden = page !== 'bibliografia';
    $('#pageRanking').hidden = page !== 'ranking';
    $('#pageBaremo').hidden = page !== 'baremo';
    if (page === 'baremo') renderBaremo();
    $('#pageProposals').hidden = page !== 'propuestas';
    $('#pageAdmin').hidden = page !== 'admin';
    $('#asideQuestions').hidden = !onQuestions;
    document.querySelectorAll('.mm-item').forEach(b => {
      const on = b.dataset.page === page;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    renderCrumbs();
    closeSidebar();
    if (!opts.skipHash) {
      const hash = onQuestions ? (state.uid ? '#' + state.uid : '') : '#/' + page;
      try {
        if (opts.push) history.pushState(null, '', hash);
        else history.replaceState(null, '', hash);
      } catch (e) { /* file:// */ }
    }
    if (page === 'bibliografia') renderBib($('#bibSearch').value || '');
    else if (page === 'ranking') openStats();
    else if (page === 'propuestas') openProposals();
    else if (page === 'admin') openAdmin(opts.adminTab);
    else if (page === 'inicio') renderHome();
    else if (opts.render !== false) renderAll(false);
    trackPage(page);
  }

  // ============================================================
  //  Navegación / respuestas
  // ============================================================
  function answer(uid, letter) {
    const q = questions[uid];
    if (!q || !q.answer || state.reviewGroupId) return;
    const g = ensureActiveGroup(q.bat);
    if (g.answers[uid]) return;
    const ts = Date.now();
    const isCorrect = letter === q.answer;
    g.answers[uid] = { pick: letter, ok: isCorrect, ts };
    save();
    if (SB && session) {
      const row = {
        group_id: g.id,
        user_id: session.user.id,
        question_uid: uid,
        pick: letter,
        is_correct: isCorrect,
        answered_at: new Date(ts).toISOString()
      };
      (async () => {
        // Aseguramos el intento antes de insertar la respuesta (FK).
        const { error: e1 } = await SB.from('attempt_groups').upsert({
          id: g.id,
          user_id: session.user.id,
          battery: g.battery,
          name: g.name,
          shuffle: !!g.shuffle,
          created_at: g.created_at
        }, { onConflict: 'id' });
        if (e1) { console.warn('[intentos]', e1.message); return; }
        const { error: e2 } = await SB.from('attempts').upsert(row, { onConflict: 'group_id,question_uid' });
        if (e2) console.warn('[intentos]', e2.message);
      })();
    }
    renderAttemptSelect();
    renderAll(true);
  }

  function go(uid) {
    const q = questions[uid];
    if (!q) return;
    if (state.page !== 'preguntas') setPage('preguntas', { skipHash: true, render: false });
    state.uid = uid;
    if (q.caso != null) { state.view = 'case'; state.caseId = q.bat + ':' + q.caso; }
    else { state.view = 'q'; state.caseId = null; }
    try { history.replaceState(null, '', '#' + uid); } catch (e) { /* file:// */ }
    renderCard(false);
    renderList();
    renderCrumbs();
  }

  function goUnit(u) {
    if (!u) return;
    if (u.type === 'case') {
      const ans = viewAnswers();
      const pending = u.questions.find(q => !ans[q.uid]);
      go((pending || u.questions[0]).uid);
    } else {
      go(u.uid);
    }
  }

  function jump(d) {
    const arr = poolUnits();
    const idx = arr.findIndex(u => unitKey(u) === currentUnitKey());
    if (idx < 0) return;
    const n = arr[idx + d];
    if (n) goUnit(n);
  }

  let menuScrollY = 0;

  function openSidebar() {
    if (window.innerWidth > 900) return;
    menuScrollY = window.scrollY || document.documentElement.scrollTop || 0;
    document.body.style.top = '-' + menuScrollY + 'px';
    document.body.style.position = 'fixed';
    document.body.style.width = '100%';
    document.body.classList.add('menu-open');
    $('#sidebar').classList.add('open');
    const backdrop = $('#navBackdrop');
    if (backdrop) backdrop.hidden = false;
  }

  function closeSidebar(resetScroll) {
    const wasLocked = document.body.style.position === 'fixed';
    $('#sidebar').classList.remove('open');
    const backdrop = $('#navBackdrop');
    if (backdrop) backdrop.hidden = true;
    document.body.classList.remove('menu-open');
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.width = '';
    if (wasLocked) window.scrollTo(0, resetScroll ? 0 : menuScrollY);
  }

  // ============================================================
  //  Propuestas de mejora y avisos de fallos
  // ============================================================
  function proposalKindTag(kind) {
    return kind === 'fallo'
      ? '<span class="tag conf-bad">Fallo</span>'
      : '<span class="tag conf-me">Mejora</span>';
  }

  function proposalStatusTag(status) {
    return status === 'answered'
      ? '<span class="tag conf-ok">Respondida</span>'
      : '<span class="tag conf-mid">Pendiente</span>';
  }

  function openProposals() {
    const form = $('#proposalForm');
    const login = $('#proposalLogin');
    const list = $('#proposalsList');
    const listHead = $('#proposalListHead');
    const adminBtn = $('#proposalAdminBtn');
    if (!form || !list) return;
    if (!HAS_CONFIG) {
      form.hidden = true;
      login.hidden = true;
      listHead.hidden = true;
      adminBtn.hidden = true;
      list.innerHTML = '<div class="empty">Las propuestas necesitan Supabase configurado.</div>';
      return;
    }
    if (!session) {
      form.hidden = true;
      login.hidden = false;
      listHead.hidden = true;
      adminBtn.hidden = true;
      list.innerHTML = '';
      $('#proposalLoginBtn').onclick = () => openAuth('login');
      return;
    }
    form.hidden = false;
    login.hidden = true;
    listHead.hidden = false;
    adminBtn.hidden = !canAdmin();
    adminBtn.onclick = () => setPage('admin', { push: true, adminTab: 'proposals' });
    loadMyProposals();
  }

  async function loadMyProposals() {
    const list = $('#proposalsList');
    if (!list || !SB || !session) return;
    list.innerHTML = '<div class="empty">Cargando&hellip;</div>';
    const { data, error } = await SB.from('proposals')
      .select('id,kind,title,body,context,status,admin_reply,replied_at,created_at')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false });
    if (error) {
      list.innerHTML = `<div class="empty">Error: ${esc(error.message)}</div>`;
      return;
    }
    if (!data || !data.length) {
      list.innerHTML = '<div class="empty">Todavía no has enviado ninguna propuesta.</div>';
      return;
    }
    list.innerHTML = data.map(p => {
      const ctx = p.context ? ' · ' + esc(p.context) : '';
      const reply = p.admin_reply
        ? `<div class="proposal-reply">
             <b>Respuesta del administrador</b>
             <p>${esc(p.admin_reply)}</p>
             ${p.replied_at ? `<div class="proposal-meta">${fmtDate(p.replied_at)}</div>` : ''}
           </div>`
        : '';
      return `<article class="proposal-item">
        <div class="proposal-item-head">
          <div>${proposalKindTag(p.kind)} <b>${esc(p.title)}</b>
            <div class="proposal-meta">${fmtDate(p.created_at)}${ctx}</div>
          </div>
          ${proposalStatusTag(p.status)}
        </div>
        <p class="proposal-text">${esc(p.body)}</p>
        ${reply}
        <div class="proposal-item-foot">
          <button class="btn" type="button" data-del-proposal="${p.id}">Eliminar</button>
        </div>
      </article>`;
    }).join('');
    list.querySelectorAll('[data-del-proposal]').forEach(b => {
      b.onclick = async () => {
        const ok = await openAsk({ title: 'Eliminar propuesta', text: '¿Eliminar esta propuesta?', okText: 'Eliminar', danger: true });
        if (!ok) return;
        const { error: e } = await SB.from('proposals').delete().eq('id', b.dataset.delProposal);
        if (e) { toast('No se pudo eliminar: ' + e.message, 'err'); return; }
        toast('Propuesta eliminada', 'ok');
        loadMyProposals();
      };
    });
  }

  async function submitProposal(e) {
    if (e) e.preventDefault();
    if (!session) return openAuth('login');
    if (!SB) return toast('No se pudo enviar: Supabase no está disponible.', 'err');
    const kind = $('#proposalKind').value;
    const title = $('#proposalTitle').value.trim();
    const context = $('#proposalContext').value.trim();
    const body = $('#proposalBody').value.trim();
    if (!title || !body) return toast('Escribe un título y una descripción.', 'err');
    const btn = $('#proposalSubmit');
    const msg = $('#proposalMsg');
    btn.disabled = true;
    msg.textContent = 'Enviando…';
    const { error } = await SB.from('proposals').insert({
      user_id: session.user.id,
      kind,
      title,
      body,
      context: context || null
    });
    btn.disabled = false;
    if (error) {
      msg.textContent = '';
      toast('No se pudo enviar: ' + error.message, 'err');
      return;
    }
    $('#proposalTitle').value = '';
    $('#proposalContext').value = '';
    $('#proposalBody').value = '';
    msg.textContent = 'Propuesta enviada. El administrador podrá responderte aquí.';
    toast('Propuesta enviada', 'ok');
    await loadMyProposals();
  }

  async function renderAdminProposals(body) {
    if (!SB) return;
    const { data, error } = await SB.from('proposals')
      .select('id,user_id,kind,title,body,context,status,admin_reply,replied_by,replied_at,created_at')
      .order('created_at', { ascending: false })
      .limit(1000);
    if (error) {
      body.innerHTML = `<div class="empty">Error: ${esc(error.message)}</div>`;
      return;
    }
    const all = data || [];
    const users = {};
    const ids = [...new Set(all.map(p => p.user_id).concat(all.map(p => p.replied_by).filter(Boolean)))];
    if (ids.length) {
      const { data: profs } = await SB.from('profiles').select('id,email,display_name').in('id', ids);
      for (const p of profs || []) users[p.id] = p;
    }
    const pend = all.filter(p => p.status === 'pending').length;
    const ans = all.filter(p => p.status === 'answered').length;
    const filtered = adminProposalFilter === 'pending'
      ? all.filter(p => p.status === 'pending')
      : adminProposalFilter === 'answered'
        ? all.filter(p => p.status === 'answered')
        : all;
    filtered.sort((a, b) => {
      const pa = a.status === 'pending' ? 0 : 1;
      const pb = b.status === 'pending' ? 0 : 1;
      return pa - pb || String(b.created_at).localeCompare(String(a.created_at));
    });
    const rows = filtered.map(p => {
      const u = users[p.user_id] || {};
      const who = u.display_name || u.email || p.user_id;
      const replyEditor = `<div class="proposal-admin-reply">
        <textarea data-reply-text="${p.id}" rows="3" maxlength="2000" placeholder="Respuesta visible para el usuario…">${esc(p.admin_reply || '')}</textarea>
        <button class="btn primary" type="button" data-reply-proposal="${p.id}">${p.status === 'answered' ? 'Actualizar respuesta' : 'Responder'}</button>
        ${p.replied_at ? `<div class="admin-sub">${fmtDate(p.replied_at)}</div>` : ''}
      </div>`;
      return `<tr${p.status === 'pending' ? ' class="row-pending"' : ''}>
        <td><div class="admin-name">${esc(who)}</div><div class="admin-sub">${esc(u.email || '')}</div></td>
        <td>${proposalKindTag(p.kind)}</td>
        <td>
          <div class="admin-name">${esc(p.title)}</div>
          <div class="proposal-admin-text">${esc(p.body)}</div>
          ${p.context ? `<div class="admin-sub">${esc(p.context)}</div>` : ''}
        </td>
        <td>${proposalStatusTag(p.status)}</td>
        <td>${replyEditor}</td>
        <td>${fmtDate(p.created_at)}</td>
        <td><div class="admin-actions">
          ${p.status === 'answered' ? `<button class="btn" type="button" data-reopen-proposal="${p.id}">Marcar pendiente</button>` : ''}
          <button class="btn" type="button" data-del-proposal-admin="${p.id}">Eliminar</button>
        </div></td>
      </tr>`;
    }).join('');
    const emptyMsg = adminProposalFilter === 'pending'
      ? 'No hay propuestas pendientes'
      : adminProposalFilter === 'answered'
        ? 'No hay propuestas respondidas'
        : 'Todavía no hay propuestas';
    body.innerHTML = `<div class="stats-note">Los usuarios envían mejoras y avisos de fallos desde <b>Propuestas</b>. Al guardar una respuesta, el usuario la verá en su ficha y la propuesta quedará marcada como <b>respondida</b>.</div>
      <div class="admin-filter">
        <button class="tab${adminProposalFilter === 'pending' ? ' on' : ''}" type="button" data-proposal-filter="pending">Pendientes (${pend})</button>
        <button class="tab${adminProposalFilter === 'answered' ? ' on' : ''}" type="button" data-proposal-filter="answered">Respondidas (${ans})</button>
        <button class="tab${adminProposalFilter === 'all' ? ' on' : ''}" type="button" data-proposal-filter="all">Todas (${all.length})</button>
      </div>
      <div class="table-wrap"><table class="admin">
        <thead><tr><th>Usuario</th><th>Tipo</th><th>Propuesta</th><th>Estado</th><th>Respuesta</th><th>Fecha</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="7" class="empty-row">${emptyMsg}</td></tr>`}</tbody>
      </table></div>`;
    body.querySelectorAll('[data-proposal-filter]').forEach(b => {
      b.onclick = () => {
        adminProposalFilter = b.dataset.proposalFilter;
        renderAdminProposals(body);
      };
    });
    body.querySelectorAll('[data-reply-proposal]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.replyProposal;
        const ta = body.querySelector(`textarea[data-reply-text="${id}"]`);
        const text = ta ? ta.value.trim() : '';
        if (!text) return toast('Escribe una respuesta.', 'err');
        b.disabled = true;
        const { error: e } = await SB.from('proposals').update({
          admin_reply: text,
          status: 'answered',
          replied_by: session.user.id,
          replied_at: new Date().toISOString()
        }).eq('id', id);
        b.disabled = false;
        if (e) { toast('No se pudo responder: ' + e.message, 'err'); return; }
        toast('Respuesta guardada', 'ok');
        renderAdminProposals(body);
      };
    });
    body.querySelectorAll('[data-reopen-proposal]').forEach(b => {
      b.onclick = async () => {
        const ok = await openAsk({ title: 'Marcar como pendiente', text: 'Se borrará la respuesta actual y la propuesta volverá a la lista de pendientes. ¿Continuar?', okText: 'Marcar pendiente' });
        if (!ok) return;
        const { error: e } = await SB.from('proposals').update({
          admin_reply: null,
          status: 'pending',
          replied_by: null,
          replied_at: null
        }).eq('id', b.dataset.reopenProposal);
        if (e) { toast('No se pudo actualizar: ' + e.message, 'err'); return; }
        toast('Propuesta marcada como pendiente', 'ok');
        renderAdminProposals(body);
      };
    });
    body.querySelectorAll('[data-del-proposal-admin]').forEach(b => {
      b.onclick = async () => {
        const ok = await openAsk({ title: 'Eliminar propuesta', text: '¿Eliminar esta propuesta?', okText: 'Eliminar', danger: true });
        if (!ok) return;
        const { error: e } = await SB.from('proposals').delete().eq('id', b.dataset.delProposalAdmin);
        if (e) { toast('No se pudo eliminar: ' + e.message, 'err'); return; }
        toast('Propuesta eliminada', 'ok');
        renderAdminProposals(body);
      };
    });
  }

  // ============================================================
  //  Administración
  // ============================================================
  async function openAdmin(tab) {
    if (!canAdmin()) return;
    adminTab = tab || 'users';
    adminConfFilter = 'all';
    adminProposalFilter = 'pending';
    document.querySelectorAll('[data-admin]').forEach(t => t.classList.toggle('on', t.dataset.admin === adminTab));
    await renderAdmin();
  }

  async function renderAdmin() {
    const body = $('#adminBody');
    body.innerHTML = '<div class="empty">Cargando&hellip;</div>';
    if (!SB) return;
    if (adminTab === 'users') {
      const { data, error } = await SB.from('profiles')
        .select('id,email,display_name,role,created_at')
        .order('created_at', { ascending: true });
      if (error) { body.innerHTML = `<div class="empty">Error: ${esc(error.message)}</div>`; return; }
      const rows = (data || []).map(u => {
        const self = session && u.id === session.user.id;
        return `<tr>
          <td><div class="admin-name">${esc(u.display_name || '—')}</div><div class="admin-sub">${esc(u.email || '')}</div></td>
          <td>${fmtDate(u.created_at)}</td>
          <td>${self
            ? `<span class="pill">${esc(u.role)}</span>`
            : `<select data-role="${u.id}" data-old="${u.role}">
                 <option value="user" ${u.role === 'user' ? 'selected' : ''}>usuario</option>
                 <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
               </select>`}</td>
        </tr>`;
      }).join('');
      body.innerHTML = `<div class="table-wrap"><table class="admin">
        <thead><tr><th>Usuario</th><th>Alta</th><th>Rol</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="3" class="empty-row">Sin usuarios</td></tr>'}</tbody>
      </table></div>`;
      body.querySelectorAll('select[data-role]').forEach(sel => {
        sel.onchange = async () => {
          const id = sel.dataset.role;
          const role = sel.value;
          sel.disabled = true;
          const { error: e } = await SB.from('profiles').update({ role }).eq('id', id);
          sel.disabled = false;
          if (e) { sel.value = sel.dataset.old; toast('No se pudo cambiar el rol: ' + e.message, 'err'); return; }
          sel.dataset.old = role;
          toast('Rol actualizado', 'ok');
          if (session && id === session.user.id) { await loadProfile(); renderAuthUI(); }
        };
      });
    } else if (adminTab === 'stats') {
      const { data, error } = await SB.rpc('admin_analytics');
      if (error) { body.innerHTML = `<div class="empty">Error: ${esc(error.message)}</div>`; return; }
      if (!data) { body.innerHTML = '<div class="empty">No tienes permiso para ver la analítica.</div>'; return; }
      const a = data || {};
      const daily = Array.isArray(a.daily) ? a.daily : [];
      const top = Array.isArray(a.top) ? a.top : [];
      const max = Math.max(1, ...daily.map(d => Number(d.views) || 0));
      const cards = [
        ['Accesos totales', a.total],
        ['Hoy', a.views_today + ' accesos · ' + a.visitors_today + ' visitantes'],
        ['Últimos 7 días', a.views_7 + ' accesos · ' + a.visitors_7 + ' visitantes'],
        ['Últimos 30 días', a.views_30 + ' accesos · ' + a.visitors_30 + ' visitantes'],
        ['Usuarios registrados', a.users]
      ];
      body.innerHTML = `
        <div class="an-grid">${cards.map(([label, value]) =>
          `<div class="an-card"><span>${esc(label)}</span><b>${esc(String(value == null ? '—' : value))}</b></div>`
        ).join('')}</div>
        <h3 class="an-title">Últimos 14 días</h3>
        <div class="an-days">${daily.length ? daily.map(d => {
          const pct = Math.max(2, Math.round((Number(d.views) || 0) * 100 / max));
          const dt = new Date(d.day + 'T00:00:00');
          const label = dt.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
          return `<div class="an-day"><span class="an-date">${label}</span>
            <span class="an-bar"><i style="width:${pct}%"></i></span>
            <b>${Number(d.views) || 0}</b><small>${Number(d.visitors) || 0} visit.</small></div>`;
        }).join('') : '<div class="empty">Todavía no hay datos.</div>'}</div>
        <h3 class="an-title">Páginas más vistas (7 días)</h3>
        <div class="table-wrap"><table class="admin">
          <thead><tr><th>Página</th><th>Accesos</th></tr></thead>
          <tbody>${top.length ? top.map(t =>
            `<tr><td>${esc(t.path)}</td><td>${Number(t.views) || 0}</td></tr>`
          ).join('') : '<tr><td colspan="2" class="empty-row">Sin datos</td></tr>'}</tbody>
        </table></div>
        <p class="stats-note">Sin cookies ni terceros: solo se guarda la página, un identificador aleatorio del navegador y la fecha. No se guardan IP, user-agent ni referrer.</p>`;
    } else if (adminTab === 'proposals') {
      await renderAdminProposals(body);
    } else {
      const confRes = await SB.from('confirmations')
        .select('id,question_uid,is_correct,suggested_answer,comment,created_at')
        .order('created_at', { ascending: false })
        .limit(1000);
      if (confRes.error) { body.innerHTML = `<div class="empty">Error: ${esc(confRes.error.message)}</div>`; return; }
      const groups = new Map();
      for (const r of confRes.data || []) {
        const g = groups.get(r.question_uid) || { uid: r.question_uid, confirms: 0, disputes: 0, proposals: {}, comments: [], last: r.created_at };
        if (r.is_correct) {
          g.confirms += 1;
        } else {
          g.disputes += 1;
          if (r.suggested_answer) g.proposals[r.suggested_answer] = (g.proposals[r.suggested_answer] || 0) + 1;
          if (r.comment) g.comments.push({ id: r.id, text: r.comment });
        }
        groups.set(r.question_uid, g);
      }
      const all = [...groups.values()];
      const confs = all.filter(g => g.confirms > 0).length;
      const disc = all.filter(g => g.disputes > 0).length;
      const pend = all.filter(g => g.disputes > 0 && !overrides[g.uid]).length;
      const done = all.filter(g => g.disputes > 0 && overrides[g.uid]).length;
      const filtered = adminConfFilter === 'pending'
        ? all.filter(g => g.disputes > 0 && !overrides[g.uid])
        : adminConfFilter === 'done'
          ? all.filter(g => g.disputes > 0 && overrides[g.uid])
          : adminConfFilter === 'disputes'
            ? all.filter(g => g.disputes > 0)
            : adminConfFilter === 'confirms'
              ? all.filter(g => g.confirms > 0)
              : all;
      // Pendientes primero: así lo que falta por revisar queda arriba.
      filtered.sort((a, b) => {
        const pa = a.disputes > 0 && !overrides[a.uid] ? 0 : 1;
        const pb = b.disputes > 0 && !overrides[b.uid] ? 0 : 1;
        return pa - pb || String(b.last).localeCompare(String(a.last));
      });
      const rows = filtered.map(g => {
        const q = questions[g.uid];
        const actual = q ? q.answer : null;
        const actualText = q && q.opciones ? q.opciones[actual] : '';
        const ov = overrides[g.uid];
        const proposals = Object.entries(g.proposals).sort((a, b) => b[1] - a[1]);
        const newAns = proposals.length ? proposals[0][0] : (actual || 'a');
        const qText = q ? q.pregunta : g.uid;
        const editor = (g.disputes > 0 && q)
          ? `<div class="correct-editor">
               <select data-new-answer="${g.uid}" aria-label="Nueva respuesta correcta">
                 ${['a', 'b', 'c', 'd'].map(k => `<option value="${k}"${k === newAns ? ' selected' : ''}>${k}) ${esc(String(q.opciones[k] || '').slice(0, 55))}</option>`).join('')}
               </select>
               <button class="btn primary" type="button" data-apply-answer="${g.uid}">Aplicar</button>
             </div>`
          : '—';
        const state = g.disputes > 0
          ? (ov
            ? `<span class="tag conf-ok">Aplicada</span><div class="admin-sub">${esc(String(ov.previous_answer || '?').toLowerCase())}) &rarr; <b>${esc(String(ov.answer || '').toLowerCase())})</b> ${esc(String((q && q.opciones[ov.answer]) || '').slice(0, 45))}</div>`
            : '<span class="tag conf-bad">Pendiente</span>')
          : '—';
        const propHtml = proposals.length
          ? proposals.map(([k, n]) => `<div><b>${esc(k)})</b> ${n} persona${n === 1 ? '' : 's'}${ov && String(ov.answer).toLowerCase() === k ? ' <span class="pill">aplicada</span>' : ''}</div>`).join('')
          : '—';
        const comHtml = g.comments.length
          ? g.comments.map(c => `<div class="comment-item"><span><span class="tag conf-bad">No correcta</span> ${esc(c.text)}</span><button class="btn" type="button" data-delconf="${c.id}">Eliminar</button></div>`).join('')
          : '—';
        return `<tr${g.disputes > 0 && !ov ? ' class="row-pending"' : ''}>
          <td><div class="admin-name">${q ? 'Pregunta ' + q.numero : esc(g.uid)}</div><div class="admin-sub">${esc(qText.slice(0, 90))}${qText.length > 90 ? '…' : ''}</div></td>
          <td>${actual ? `<b>${esc(String(actual).toLowerCase())})</b> ${esc(actualText || '')}` : '—'}</td>
          <td>${state}</td>
          <td>${g.confirms ? `<span class="tag conf-ok">${g.confirms} persona${g.confirms === 1 ? '' : 's'}</span>` : '—'}</td>
          <td>${g.disputes ? `<span class="tag conf-bad">${g.disputes} persona${g.disputes === 1 ? '' : 's'}</span>` : '—'}</td>
          <td>${propHtml}</td>
          <td class="admin-comment">${comHtml}</td>
          <td>${fmtDate(g.last)}</td>
          <td>${editor}</td>
          <td><div class="admin-actions">
            <button class="btn" type="button" data-open-q="${g.uid}">Ver pregunta</button>
          </div></td>
        </tr>`;
      }).join('');
      const emptyMsg = adminConfFilter === 'pending'
        ? 'No hay correcciones pendientes'
        : adminConfFilter === 'done'
          ? 'No hay correcciones aplicadas'
          : adminConfFilter === 'disputes'
            ? 'No hay discrepancias'
            : adminConfFilter === 'confirms'
              ? 'No hay confirmaciones'
              : 'Sin confirmaciones todavía';
      body.innerHTML = `<div class="stats-note">Una fila por pregunta. <b>Confirmaciones</b> son los usuarios que dan por correcta la respuesta; <b>no correctas</b> los que marcan que no lo es e indican otra opción. El <b>estado</b> muestra si la corrección está <b>pendiente</b> o ya <b>aplicada</b> (con la respuesta anterior y la nueva). Las discrepancias no cambian la respuesta automáticamente: si procede, elige la respuesta en <b>Corregir</b> y pulsa <b>Aplicar</b>; el cambio se guarda para todos los usuarios.</div>
        <div class="admin-filter">
          <button class="tab${adminConfFilter === 'all' ? ' on' : ''}" type="button" data-conf-filter="all">Todas (${all.length})</button>
          <button class="tab${adminConfFilter === 'pending' ? ' on' : ''}" type="button" data-conf-filter="pending">Pendientes (${pend})</button>
          <button class="tab${adminConfFilter === 'done' ? ' on' : ''}" type="button" data-conf-filter="done">Aplicadas (${done})</button>
          <button class="tab${adminConfFilter === 'disputes' ? ' on' : ''}" type="button" data-conf-filter="disputes">No correctas (${disc})</button>
          <button class="tab${adminConfFilter === 'confirms' ? ' on' : ''}" type="button" data-conf-filter="confirms">Confirmaciones (${confs})</button>
        </div>
        <div class="table-wrap"><table class="admin">
        <thead><tr><th>Pregunta</th><th>Respuesta actual</th><th>Estado</th><th>Confirmaciones</th><th>No correctas</th><th>Opciones propuestas</th><th>Comentarios</th><th>Última</th><th>Corregir</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="10" class="empty-row">${emptyMsg}</td></tr>`}</tbody>
      </table></div>`;
      body.querySelectorAll('[data-conf-filter]').forEach(b => {
        b.onclick = () => {
          adminConfFilter = b.dataset.confFilter;
          renderAdmin();
        };
      });
      body.querySelectorAll('[data-open-q]').forEach(b => {
        b.onclick = () => {
          goToStatQuestion(b.dataset.openQ);
        };
      });
      body.querySelectorAll('[data-apply-answer]').forEach(b => {
        b.onclick = () => {
          const uid = b.dataset.applyAnswer;
          const sel = body.querySelector('select[data-new-answer="' + uid + '"]');
          applyAnswerCorrection(uid, sel ? sel.value : null);
        };
      });
      body.querySelectorAll('[data-delconf]').forEach(b => {
        b.onclick = async () => {
          const ok = await openAsk({ title: 'Eliminar confirmación', text: '¿Eliminar esta confirmación?', okText: 'Eliminar', danger: true });
          if (!ok) return;
          const { error: e } = await SB.from('confirmations').delete().eq('id', b.dataset.delconf);
          if (e) { toast('No se pudo eliminar: ' + e.message, 'err'); return; }
          toast('Confirmación eliminada', 'ok');
          await loadConfirmationStats();
          renderAll(true);
          renderAdmin();
        };
      });
    }
  }

  // ============================================================
  //  Ranking de preguntas más falladas
  // ============================================================
  function computeMyFailureStats() {
    const map = {};
    for (const g of store.groups) {
      for (const [uid, a] of Object.entries(g.answers || {})) {
        if (!questions[uid]) continue;
        const m = map[uid] || (map[uid] = { question_uid: uid, attempts: 0, failures: 0 });
        m.attempts += 1;
        if (!a.ok) m.failures += 1;
      }
    }
    return Object.values(map).map(m => Object.assign({}, m, {
      failure_rate: m.attempts ? Math.round(m.failures * 1000 / m.attempts) / 10 : 0
    }));
  }

  function renderFailureStats(rows, sourceLabel) {
    const body = $('#statsBody');
    if (!rows.length) {
      body.innerHTML = '<div class="empty">Todavía no hay preguntas falladas registradas.</div>';
      return;
    }
    const maxFail = Math.max.apply(null, rows.map(r => r.failures).concat([1]));
    let html = `<div class="stats-note">${esc(sourceLabel)} &middot; ordenado por número de fallos. Pulsa una pregunta para abrirla.</div><div class="fail-list">`;
    rows.forEach((r, i) => {
      const q = questions[r.question_uid];
      if (!q) return;
      const rate = Number(r.failure_rate) || 0;
      const batLabel = BAT_SHORT[q.bat] || q.bat;
      const caseLabel = q.caso != null ? ` &middot; Caso ${q.caso}` : '';
      const width = Math.max(4, Math.round(r.failures * 100 / maxFail));
      const text = q.pregunta.length > 160 ? q.pregunta.slice(0, 160) + '…' : q.pregunta;
      html += `<button class="fail-row" type="button" data-uid="${r.question_uid}">
        <span class="fail-rank">${i + 1}</span>
        <span class="fail-main">
          <span class="fail-q"><b>${q.numero}.</b> ${esc(text)}</span>
          <span class="fail-meta">${batLabel}${caseLabel} &middot; ${r.failures} fallo${r.failures === 1 ? '' : 's'} de ${r.attempts} intento${r.attempts === 1 ? '' : 's'}</span>
        </span>
        <span class="fail-rate"><b>${rate}%</b><span class="fail-bar"><i style="width:${width}%"></i></span></span>
      </button>`;
    });
    html += '</div>';
    body.innerHTML = html;
    body.querySelectorAll('.fail-row').forEach(btn => {
      btn.onclick = () => {
        goToStatQuestion(btn.dataset.uid);
      };
    });
  }

  async function loadFailureStats() {
    const body = $('#statsBody');
    if (!session) {
      body.innerHTML = '<div class="empty">Entra en tu cuenta para ver tus preguntas falladas.<br><button class="btn" id="statsLogin" type="button">Entrar</button></div>';
      const b = $('#statsLogin');
      if (b) b.onclick = () => openAuth('login');
      return;
    }
    body.innerHTML = '<div class="empty">Cargando&hellip;</div>';
    const source = 'Tus intentos';
    let rows = computeMyFailureStats();
    const allowed = allowedBats();
    rows = rows.filter(r => questions[r.question_uid] && allowed.includes(questions[r.question_uid].bat));
    if (statsBat !== 'all') {
      rows = rows.filter(r => questions[r.question_uid] && questions[r.question_uid].bat === statsBat);
    }
    rows = rows.filter(r => questions[r.question_uid] && Number(r.failures) > 0);
    rows.sort((a, b) => (b.failures - a.failures) || (b.failure_rate - a.failure_rate) || (b.attempts - a.attempts));
    renderFailureStats(rows.slice(0, 30), source);
  }

  function goToStatQuestion(uid) {
    const q = questions[uid];
    if (!q) return;
    state.reviewGroupId = null;
    setPage('preguntas', { skipHash: true, render: false });
    if (q.bat !== state.bat) {
      state.view = 'q';
      state.caseId = null;
      applyBatteryUI(q.bat);
    }
    go(uid);
  }

  function openStats() {
    statsBat = 'all';
    $('#statsBat').value = 'all';
    loadFailureStats();
  }

  // ============================================================
  //  Bibliografía
  // ============================================================
  function renderBib(text) {
    const t = norm(text || '');
    const arr = FUENTES.filter(f => !t || norm(f.titulo + ' ' + (f.ref || '')).includes(t));
    const groups = {
      comun: 'Temario común',
      fem: 'Temario específico (INF Enfermedades Infecciosas)',
      mi: 'Temario específico (Medicina Interna)',
      end: 'Temario específico (Endocrinología y Nutrición)',
      diet: 'Temario específico (Nutrición Humana y Dietética)'
    };
    let html = '';
    for (const g of BAT_KEYS) {
      const items = arr.filter(f => f.grupo === g);
      if (!items.length) continue;
      html += `<div class="bib-group">${groups[g]}</div>`;
      for (const f of items) {
        const ok = f.estado === 'descargado';
        html += `<div class="bib-item"><div class="bib-main">
          <div class="bib-title">${esc(f.titulo)}</div>
          <div class="bib-meta">${esc(f.ref || '')}${f.lineas ? ' &middot; ' + f.lineas + ' líneas' : ''}
            <span class="pill ${ok ? '' : 'no'}">${ok ? 'descargado' : 'no disponible en local'}</span></div>
          <div class="bib-links">
            ${f.visor ? `<a href="${esc(f.visor)}" target="_blank" rel="noopener">Abrir texto</a>` : ''}
            ${f.pdf ? `<a href="${esc(f.pdf)}" target="_blank" rel="noopener">PDF</a>` : ''}
            ${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${ok ? 'Web oficial' : 'Buscar referencia'}</a>` : ''}
          </div>
        </div></div>`;
      }
    }
    $('#bibBody').innerHTML = html || '<div class="empty">Sin resultados</div>';
  }

  // ============================================================
  //  Baremo de méritos (Anexo III, Resolución 1679/2026, médico/a familia-EAP)
  // ============================================================
  const BAREMO_STORE = 'epeosaki-baremo-v1';
  const brmVals = (() => { try { return JSON.parse(localStorage.getItem(BAREMO_STORE) || '{}') || {}; } catch (e) { return {}; } })();
  const brmLang = () => (document.documentElement.lang === 'es' ? 'es' : 'eu');

  function brmIdiomaOpts(es, eu) {
    return [
      { v: '0', es: '—', eu: '—', pts: 0 },
      { v: 'b1', es: es + ' B1', eu: eu + ' B1', pts: 0.5 },
      { v: 'b2', es: es + ' B2', eu: eu + ' B2', pts: 1 },
      { v: 'c1', es: es + ' C1/C2', eu: eu + ' C1/C2', pts: 1.5 }
    ];
  }
  const BAREMO_GROUPS = [
    { id: 1, es: 'Experiencia profesional', eu: 'Lan-esperientzia', max: 60 },
    { id: 2, es: 'Promoción interna (servicios previos, turno PI)', eu: 'Barne-promozioa (aurreko zerbitzuak, PI txanda)' },
    { id: 3, es: 'Formación especializada', eu: 'Espezializazio- formazioa' },
    { id: 4, es: 'Formación postgrado', eu: 'Graduondoko formazioa' },
    { id: 5, es: 'Expediente de pregrado', eu: 'Gradu aurreko espedientea' },
    { id: 6, es: 'Idiomas (inglés, francés, alemán · máx. 3)', eu: 'Hizkuntzak (ingelesa, frantsesa, alemana · gehienez 3)' },
    { id: 7, es: 'Informática (máx. 2)', eu: 'Informatika (gehienez 2)' },
    { id: 8, es: 'Formación continuada (últimos 10 años)', eu: 'Etengabeko formazioa (azken 10 urteak)' },
    { id: 9, es: 'Actividades docentes', eu: 'Irakaskuntza-jarduerak' },
    { id: 10, es: 'Actividades científicas', eu: 'Zientzia-jarduerak' },
    { id: 11, es: 'Euskera', eu: 'Euskara' }
  ];
  const BAREMO_FIELDS = [
    { k: 'exp1', g: 1, t: 'm', pts: 0.30, es: 'Meses en la misma categoría y puesto funcional', eu: 'Hilabeteak kategoria eta postu berean' },
    { k: 'exp2', g: 1, t: 'm', pts: 0.15, es: 'Meses en urgencias, UTE, HAD, medicina interna, pediatría AP o investigación', eu: 'Hilabeteak larrialdi, UTE, EDK, barne-medikuntza, AP pediatria edo ikerketan' },
    { k: 'exp3', g: 1, t: 'm', pts: 0.075, es: 'Meses en otras especialidades', eu: 'Hilabeteak bestelako espezialitatetan' },
    { k: 'piE', g: 2, t: 'm', pts: 0.03, es: 'Meses grupo E', eu: 'Hilabeteak E taldean' },
    { k: 'piD', g: 2, t: 'm', pts: 0.045, es: 'Meses grupo D', eu: 'Hilabeteak D taldean' },
    { k: 'piC', g: 2, t: 'm', pts: 0.06, es: 'Meses grupo C', eu: 'Hilabeteak C taldean' },
    { k: 'piB', g: 2, t: 'm', pts: 0.075, es: 'Meses grupo B', eu: 'Hilabeteak B taldean' },
    { k: 'piA', g: 2, t: 'm', pts: 0.15, es: 'Meses grupo A', eu: 'Hilabeteak A taldean' },
    { k: 'piP', g: 2, t: 'm', pts: 0.30, es: 'Meses en el mismo puesto al que se opta', eu: 'Hilabeteak esleitzen den postu berean' },
    { k: 'esp', g: 3, t: 's', opts: [
      { v: '0', es: 'Ninguna', eu: 'Bat ere ez', pts: 0 },
      { v: 'mir', es: 'MFyC vía MIR o extranjera convalidada', eu: 'MFyC MIR bidez edo baliogabetua', pts: 20 },
      { v: 'eoce', es: 'Perfeccionamiento / EOCE (MFyC)', eu: 'Perfekzionamendua / EOCE (MFyC)', pts: 3 }
    ] },
    { k: 'espMir', g: 3, t: 'n', pts: 0.50, es: 'Nº otros títulos de especialista (MIR)', eu: 'Bestelako espezialista-titulu kopurua (MIR)' },
    { k: 'espNoMir', g: 3, t: 'n', pts: 0.25, es: 'Nº otros títulos de especialista (no MIR)', eu: 'Bestelako espezialista-titulu kopurua (ez MIR)' },
    { k: 'doctor', g: 4, t: 's', opts: [
      { v: '0', es: 'Ninguno', eu: 'Bat ere ez', pts: 0 },
      { v: 'd', es: 'Doctor/a', eu: 'Doktorea', pts: 9 },
      { v: 'cl', es: 'Doctor/a cum laude', eu: 'Doktorea cum laude', pts: 10 }
    ] },
    { k: 'master', g: 4, t: 'n', pts: 6, es: 'Nº másteres de postgrado', eu: 'Graduondoko masterrak' },
    { k: 'experto', g: 4, t: 'n', pts: 5, es: 'Nº experto/a o esp. universitario/a', eu: 'Aditu edo unib. espezialistak' },
    { k: 'dea', g: 4, t: 'n', pts: 4, es: 'Nº suficiencia investigadora / DEA', eu: 'Ikerketa-gaitasuna / DEA' },
    { k: 'licmh', g: 4, t: 'n', pts: 3, es: 'Nº licenciaturas sobresaliente o M.H.', eu: 'Nabarmena edo O.M. lizentziak' },
    { k: 'doccur', g: 4, t: 'n', pts: 0.25, nmax: 10, es: 'Nº cursos de doctorado (máx. 10)', eu: 'Doktorego-ikastaroak (gehienez 10)' },
    { k: 'otratit', g: 4, t: 'n', pts: 2.5, es: 'Nº otras titulaciones relacionadas', eu: 'Bestelako titulu erlazionatuak' },
    { k: 'pregrado', g: 5, t: 'p', cap: 10, es: 'Puntos del expediente (tabla del BOPV)', eu: 'Espedientearen puntuak (BOPV taula)' },
    { k: 'idiEn', g: 6, t: 's', opts: brmIdiomaOpts('Inglés', 'Ingelesa') },
    { k: 'idiFr', g: 6, t: 's', opts: brmIdiomaOpts('Francés', 'Frantsesa') },
    { k: 'idiDe', g: 6, t: 's', opts: brmIdiomaOpts('Alemán', 'Alemana') },
    { k: 'info', g: 7, t: 'p', cap: 2, es: 'Puntos de informática', eu: 'Informatika puntuak' },
    { k: 'fc1', g: 8, t: 'n', pts: 0.25, es: 'Nº cursos de hasta 9 horas', eu: '9 ordu arteko ikastaroak' },
    { k: 'fc2', g: 8, t: 'n', pts: 0.75, es: 'Nº cursos de 10 a 19 horas', eu: '10-19 orduko ikastaroak' },
    { k: 'fc3', g: 8, t: 'n', pts: 1.25, es: 'Nº cursos de 20 a 29 horas', eu: '20-29 orduko ikastaroak' },
    { k: 'fc4', g: 8, t: 'n', pts: 2, es: 'Nº cursos de 30 a 49 horas', eu: '30-49 orduko ikastaroak' },
    { k: 'fc5', g: 8, t: 'n', pts: 3, es: 'Nº cursos de 50 a 99 horas', eu: '50-99 orduko ikastaroak' },
    { k: 'fc6', g: 8, t: 'n', pts: 4, es: 'Nº cursos de 100 a 249 horas', eu: '100-249 orduko ikastaroak' },
    { k: 'fc7', g: 8, t: 'n', pts: 5, es: 'Nº cursos de 250 a 599 horas', eu: '250-599 orduko ikastaroak' },
    { k: 'fc8', g: 8, t: 'n', pts: 6, es: 'Nº cursos de 600 o más horas', eu: '600 ordu edo gehiagoko ikastaroak' },
    { k: 'docCat', g: 9, t: 'n', pts: 1, es: 'Años como catedrático/a', eu: 'Katedradun urteak' },
    { k: 'docTit', g: 9, t: 'n', pts: 0.5, es: 'Años como titular o asociado/a', eu: 'Titular edo elkartu urteak' },
    { k: 'docTut', g: 9, t: 'n', pts: 0.75, es: 'Años como tutor/a de residentes', eu: 'Erresidentzien tutore urteak' },
    { k: 'docHor', g: 9, t: 'n', pts: 0.05, es: 'Horas de docencia en formación continuada', eu: 'Etengabeko formazioko irakasorduak' },
    { k: 'ponR', g: 10, t: 'n', pts: 0.5, es: 'Nº ponencias regionales', eu: 'Lurraldeko hitzaldiak' },
    { k: 'ponN', g: 10, t: 'n', pts: 2, es: 'Nº ponencias nacionales', eu: 'Estatu mailako hitzaldiak' },
    { k: 'ponI', g: 10, t: 'n', pts: 3, es: 'Nº ponencias internacionales', eu: 'Nazioarteko hitzaldiak' },
    { k: 'comR', g: 10, t: 'n', pts: 0.3, es: 'Nº comunicaciones o póster regionales', eu: 'Lurraldeko komunikazio edo poster-ak' },
    { k: 'comN', g: 10, t: 'n', pts: 1.2, es: 'Nº comunicaciones o póster nacionales', eu: 'Estatu mailakoak' },
    { k: 'comI', g: 10, t: 'n', pts: 2, es: 'Nº comunicaciones o póster internacionales', eu: 'Nazioartekoak' },
    { k: 'mesaR', g: 10, t: 'n', pts: 0.4, es: 'Nº mesas redondas regionales', eu: 'Lurraldeko mahi-inguruak' },
    { k: 'mesaN', g: 10, t: 'n', pts: 1.5, es: 'Nº mesas redondas nacionales', eu: 'Estatu mailakoak' },
    { k: 'mesaI', g: 10, t: 'n', pts: 2.5, es: 'Nº mesas redondas internacionales', eu: 'Nazioartekoak' },
    { k: 'pubP', g: 10, t: 'n', pts: 2, es: 'Nº publicaciones (primer/a autor/a)', eu: 'Argitalpenak (egile nagusia)' },
    { k: 'pubO', g: 10, t: 'n', pts: 1, es: 'Nº publicaciones (otros/as autores/as)', eu: 'Argitalpenak (beste egileak)' },
    { k: 'libP', g: 10, t: 'n', pts: 4, es: 'Nº libros (primer/a autor/a)', eu: 'Liburuak (egile nagusia)' },
    { k: 'libO', g: 10, t: 'n', pts: 2, es: 'Nº libros (otros/as autores/as)', eu: 'Liburuak (beste egileak)' },
    { k: 'capP', g: 10, t: 'n', pts: 2, es: 'Nº capítulos (primer/a autor/a)', eu: 'Kapituluak (egile nagusia)' },
    { k: 'capO', g: 10, t: 'n', pts: 1, es: 'Nº capítulos (otros/as autores/as)', eu: 'Kapituluak (beste egileak)' },
    { k: 'tesina', g: 10, t: 'n', pts: 3, es: 'Nº tesinas', eu: 'Tesinak' },
    { k: 'eusk', g: 11, t: 's', opts: [
      { v: '0', es: 'Ninguno', eu: 'Bat ere ez', pts: 0 },
      { v: 'pl1', es: 'PL1', eu: 'PL1', pts: 9 },
      { v: 'pl2', es: 'PL2', eu: 'PL2', pts: 18 }
    ] }
  ];

  function brmNum(v) { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) && n > 0 ? n : 0; }
  function brmFmt(n) { return (Math.round(n * 100) / 100).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }

  function brmPoints() {
    const out = { exp: 0, form: 0, eusk: 0, idi: 0, idiRaw: 0 };
    for (const f of BAREMO_FIELDS) {
      const v = brmVals[f.k];
      let p = 0;
      if (f.t === 'm') p = brmNum(v) * f.pts;
      else if (f.t === 'n') p = (f.nmax ? Math.min(brmNum(v), f.nmax) : brmNum(v)) * f.pts;
      else if (f.t === 'p') p = Math.min(brmNum(v), f.cap || Infinity);
      else if (f.t === 's') { const o = (f.opts || []).find(o => o.v === v); p = o ? o.pts : 0; }
      if (f.g <= 2) out.exp += p;
      else if (f.g === 11) out.eusk += p;
      else out.form += p;
      if (f.g === 6) out.idiRaw += p;
    }
    // Idiomas: máximo 3 en total (el exceso se descuenta de formación)
    out.idi = Math.min(out.idiRaw, 3);
    out.form = Math.max(0, out.form - (out.idiRaw - out.idi));
    // Topes de sección
    out.form = Math.min(out.form, 20);
    out.exp = Math.min(out.exp, 60);
    out.total = out.exp + out.form + out.eusk;
    return out;
  }

  function renderBaremo() {
    const box = $('#baremoBody');
    if (!box || $('#pageBaremo').hidden) return;
    const L = brmLang();
    const t = (o) => o[L] || o.es;
    let html = '';
    for (const g of BAREMO_GROUPS) {
      const fields = BAREMO_FIELDS.filter(f => f.g === g.id);
      if (!fields.length) continue;
      html += `<div class="brm-sec"><h3>${esc(t(g))}</h3>`;
      if (g.max) html += `<p class="brm-max">Máx. ${g.max} puntos / Gehienez ${g.max} puntu</p>`;
      for (const f of fields) {
        const val = brmVals[f.k] != null ? String(brmVals[f.k]).replace('.', ',') : '';
        const right = f.t === 's'
          ? `<select data-brm="${f.k}">${(f.opts || []).map(o => `<option value="${o.v}"${String(brmVals[f.k]) === o.v ? ' selected' : ''}>${esc(t(o))}</option>`).join('')}</select>`
          : `<input data-brm="${f.k}" type="number" min="0" step="${f.t === 'p' ? '0.01' : '1'}" inputmode="decimal" value="${val}">`;
        const tag = f.t === 'm' ? `<span class="brm-pts">${brmFmt(f.pts)}/mes</span>`
          : f.t === 'n' ? `<span class="brm-pts">${brmFmt(f.pts)}/ud.</span>`
          : f.t === 'p' ? `<span class="brm-pts">máx. ${brmFmt(f.cap)}</span>` : '';
        html += `<div class="brm-row"><label>${esc(t(f))} ${tag}</label>${right}</div>`;
      }
      html += '</div>';
    }
    html += `<div class="brm-total"><span data-brm-t="totalLbl"></span><b data-brm-t="total"></b></div>`;
    box.innerHTML = html;
    box.querySelectorAll('[data-brm]').forEach(el => {
      const save = () => {
        brmVals[el.dataset.brm] = el.value === '' ? null : el.value;
        try { localStorage.setItem(BAREMO_STORE, JSON.stringify(brmVals)); } catch (e) { /* sin cuota */ }
        brmPaintTotals();
      };
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', save);
    });
    brmPaintTotals();
  }

  function brmPaintTotals() {
    const box = $('#baremoBody');
    if (!box) return;
    const L = brmLang();
    const p = brmPoints();
    const lbl = L === 'eu'
      ? `Esperientzia ${brmFmt(p.exp)} · Formazioa ${brmFmt(p.form)} · Euskara ${brmFmt(p.eusk)} · Guztira:`
      : `Experiencia ${brmFmt(p.exp)} · Formación ${brmFmt(p.form)} · Euskera ${brmFmt(p.eusk)} · Total:`;
    const lblEl = box.querySelector('[data-brm-t="totalLbl"]');
    const totEl = box.querySelector('[data-brm-t="total"]');
    if (lblEl) lblEl.textContent = lbl;
    if (totEl) totEl.textContent = brmFmt(p.total);
  }

  // ============================================================
  //  Eventos
  // ============================================================
  document.querySelectorAll('.tab[data-bat]').forEach(t => {
    t.onclick = () => switchBattery(t.dataset.bat);
  });
  const batSel = $('#batSelect');
  if (batSel) {
    batSel.onchange = () => {
      if (batSel.value) switchBattery(batSel.value);
    };
  }

  $('#fAttempt').onchange = e => {
    const v = e.target.value;
    if (v.startsWith('g:')) enterReview(v.slice(2));
    else {
      state.reviewGroupId = null;
      renderAttemptSelect();
      renderAll(false);
    }
  };
  $('#newAttemptBtn').onclick = () => startNewAttempt();

  $('#search').oninput = e => { state.text = e.target.value; renderList(); };

  bind('#shuffleBtn', 'click', () => {
    const before = poolUnits();
    state.shuffle = before.map(unitKey).sort(() => Math.random() - 0.5);
    renderList();
    const arr = poolUnits();
    if (arr.length) goUnit(arr[0]);
  });
  bind('#wrongOnlyBtn', 'click', () => {
    if (state.status === 'wrong') { state.status = 'all'; renderList(); toast('Mostrando todas las preguntas', 'ok'); return; }
    state.status = 'wrong'; renderList();
    const arr = poolUnits();
    if (arr.length) { goUnit(arr[0]); closeSidebar(); }
    else openAsk({ title: 'Sin preguntas falladas', text: 'No hay preguntas falladas todavía.', okText: 'De acuerdo', info: true });
  });
  bind('#menuBtn', 'click', () => {
    const s = $('#sidebar');
    if (s && s.classList.contains('open')) closeSidebar();
    else openSidebar();
  });
  bind('#sidebarClose', 'click', () => closeSidebar());
  window.addEventListener('resize', () => {
    if (window.innerWidth > 900) closeSidebar();
  });
  let lastScrollY = 0;
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    document.documentElement.style.setProperty('--c', Math.min(1, Math.max(0, y / 60)).toFixed(3));
    const bar = document.querySelector('.tabbar');
    if (bar && window.innerWidth < 900) {
      const dy = y - lastScrollY;
      if (y < 40 || dy < -6) bar.classList.remove('tb-hidden');
      else if (dy > 6) bar.classList.add('tb-hidden');
    }
    lastScrollY = y;
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (window.innerWidth >= 900) { const bar = document.querySelector('.tabbar'); if (bar) bar.classList.remove('tb-hidden'); }
  });

  // Bibliografía (página normal dentro de la app, accesible desde el menú lateral)
  bind('#bibSearch', 'input', (e) => renderBib(e.target.value));

  // Menú lateral: navegación entre páginas
  document.querySelectorAll('.mm-item').forEach(b => {
    if (!b.dataset.page) return;
    b.onclick = () => setPage(b.dataset.page, { push: true });
  });
  bind('#navBackdrop', 'click', () => closeSidebar());

  // Mi cuenta (abajo en el menú): si hay sesión abre el menú de cuenta; si no, el acceso
  bind('#tbAccount', 'click', (e) => {
    e.stopPropagation();
    if (!session) { openAuth('login'); return; }
    const chip = $('#userChip');
    if (chip) { chip.click(); return; }
    openAuth('login');
  });

  // Autenticación
  document.querySelectorAll('[data-auth]').forEach(t => {
    t.onclick = () => setAuthMode(t.dataset.auth);
  });
  bind('#authForm', 'submit', onAuthSubmit);
  bind('#authClose', 'click', () => $('#authModal').classList.remove('open'));
  bind('#forgotBtn', 'click', () => setAuthMode('recover'));
  bind('#backLoginBtn', 'click', () => setAuthMode('login'));

  // Mis bloques
  bind('#blocksClose', 'click', () => $('#blocksModal').classList.remove('open'));
  bind('#blocksCancel', 'click', () => $('#blocksModal').classList.remove('open'));
  bind('#blocksSubmit', 'click', saveBlocks);
  bind('#blocksModal', 'click', (e) => { if (e.target.id === 'blocksModal') $('#blocksModal').classList.remove('open'); });

  // Eliminar cuenta
  bind('#deleteClose', 'click', () => $('#deleteModal').classList.remove('open'));
  bind('#deleteCancel', 'click', () => $('#deleteModal').classList.remove('open'));
  bind('#deleteSubmit', 'click', deleteAccount);
  bind('#deleteModal', 'click', (e) => { if (e.target.id === 'deleteModal') $('#deleteModal').classList.remove('open'); });

  // Página principal
  bind('#homeStart', 'click', () => setPage('preguntas', { push: true }));
  const groupStartBtn = $('#homeGroupStart');
  if (groupStartBtn) groupStartBtn.onclick = () => {
    const panel = $('#homeGroup');
    if (!panel) return;
    panel.hidden = !panel.hidden;
    if (!panel.hidden) {
      renderHomeGroup();
      try {
        const y = panel.getBoundingClientRect().top + (window.scrollY || 0) - 90;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      } catch (e) { /* sin scroll */ }
    }
  };
  bind('#authModal', 'click', (e) => { if (e.target.id === 'authModal') $('#authModal').classList.remove('open'); });

  // Modal genérico de confirmación/aviso
  bind('#askOk', 'click', () => closeAsk(true));
  bind('#askCancel', 'click', () => closeAsk(false));
  bind('#askModal', 'click', (e) => { if (e.target.id === 'askModal') closeAsk(false); });

  // Nuevo intento (mezclar respuestas)
  bind('#newAttemptOk', 'click', () => {
    const cb = $('#newAttemptShuffle');
    beginNewAttempt(!!(cb && cb.checked));
  });
  bind('#newAttemptCancel', 'click', closeNewAttemptModal);
  bind('#newAttemptModal', 'click', (e) => { if (e.target.id === 'newAttemptModal') closeNewAttemptModal(); });

  // Discrepancias
  bind('#disputeClose', 'click', () => $('#disputeModal').classList.remove('open'));
  bind('#disputeCancel', 'click', () => $('#disputeModal').classList.remove('open'));
  bind('#disputeSubmit', 'click', submitDispute);
  bind('#disputeModal', 'click', (e) => { if (e.target.id === 'disputeModal') $('#disputeModal').classList.remove('open'); });

  // Propuestas
  $('#proposalForm').onsubmit = submitProposal;
  $('#proposalRefresh').onclick = () => loadMyProposals();

  // Administración (página normal dentro de la app)
  document.querySelectorAll('[data-admin]').forEach(t => {
    t.onclick = () => {
      adminTab = t.dataset.admin;
      document.querySelectorAll('[data-admin]').forEach(x => x.classList.toggle('on', x === t));
      renderAdmin();
    };
  });

  // Ranking de fallos (página normal dentro de la app, accesible desde el menú lateral)
  bind('#statsBat', 'change', (e) => { statsBat = e.target.value; loadFailureStats(); });

  // Baremo de méritos
  bind('#baremoReset', 'click', () => {
    for (const k of Object.keys(brmVals)) delete brmVals[k];
    try { localStorage.removeItem(BAREMO_STORE); } catch (e) { /* sin cuota */ }
    renderBaremo();
  });
  bind('#langBtn', 'click', () => setTimeout(renderBaremo, 0));

  // Banner de configuración
  const bannerClose = $('#bannerClose');
  if (bannerClose) bannerClose.onclick = () => { const b = $('#setupBanner'); if (b) b.hidden = true; };

  // Cerrar menú de usuario al hacer clic fuera
  document.addEventListener('click', e => {
    const m = $('#userMenu');
    if (m && !m.hidden && !e.target.closest('#userChip') && !e.target.closest('#userMenu')) m.hidden = true;
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const ask = $('#askModal');
      if (ask && ask.classList.contains('open')) { closeAsk(false); return; }
      const nam = $('#newAttemptModal');
      if (nam && nam.classList.contains('open')) { closeNewAttemptModal(); return; }
      ['#authModal', '#disputeModal', '#blocksModal', '#deleteModal'].forEach(s => {
        const n = $(s); if (n) n.classList.remove('open');
      });
      closeSidebar();
      return;
    }
    if (e.target.matches('input,select,textarea')) return;
    if ($('.modal.open')) return;
    if (state.page !== 'preguntas') return;
    const q = questions[state.uid]; if (!q) return;
    const a = viewAnswers()[q.uid];
    const k = e.key.toLowerCase();
    const map = { '1': 'a', '2': 'b', '3': 'c', '4': 'd', a: 'a', b: 'b', c: 'c', d: 'd' };
    if (!a && !state.reviewGroupId && map[k] && state.view === 'q') {
      e.preventDefault();
      const order = optionOrder(q);
      const idx = 'abcd'.indexOf(map[k]);
      const origKey = idx >= 0 && order[idx] ? order[idx] : map[k];
      answer(q.uid, origKey);
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); jump(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); jump(-1); }
  });

  // ============================================================
  //  Arranque
  // ============================================================
  function routeFromHash() {
    const h = (() => { try { return decodeURIComponent(location.hash.replace('#', '')); } catch (e) { return ''; } })();
    const page = h.startsWith('/') ? h.slice(1) : '';
    if (!page || page === 'inicio') {
      if (state.page !== 'inicio') setPage('inicio', { skipHash: true, render: true });
      return;
    }
    if (PAGES.includes(page) && page !== 'preguntas') {
      setPage(page, { skipHash: true, render: true });
      return;
    }
    if (questions[h]) {
      const q = questions[h];
      state.reviewGroupId = null;
      if (q.bat !== state.bat) applyBatteryUI(q.bat);
      go(h);
      return;
    }
    if (state.page !== 'preguntas') setPage('preguntas', { skipHash: true, render: true });
  }
  window.addEventListener('hashchange', routeFromHash);

  const hash = (() => { try { return decodeURIComponent(location.hash.replace('#', '')); } catch (e) { return ''; } })();
  const hashPage = hash.startsWith('/') ? hash.slice(1) : '';
  let startPage = 'preguntas';
  if (PAGES.includes(hashPage) && hashPage !== 'preguntas') {
    startPage = hashPage;
  } else if (!hash) {
    startPage = 'inicio';
    autoHome = true;
  } else if (questions[hash]) {
    state.uid = hash;
    state.bat = questions[hash].bat;
    if (questions[hash].caso != null) { state.view = 'case'; state.caseId = questions[hash].bat + ':' + questions[hash].caso; }
  }
  document.body.classList.toggle('page-preguntas', startPage === 'preguntas');
  try {
    document.querySelectorAll('.tab[data-bat]').forEach(x => x.classList.toggle('on', x.dataset.bat === state.bat));
    syncBatterySelector(allowedBats());
    const sub = $('#subtitle');
    if (sub) sub.textContent = BATS[state.bat].sub;
    renderAttemptSelect();
    renderAll(false);
    if (startPage !== 'preguntas' && startPage !== 'admin') setPage(startPage, { skipHash: true, render: true });
    renderAuthUI();
    if (window.innerWidth >= 900) { const pk = $('#asideQuestions'); if (pk) pk.open = true; }
  } catch (e) {
    console.error('[arranque]', e);
  }
  initSupabase();
})();
