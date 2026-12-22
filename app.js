// Bar Rocco: cassa, magazzino e report. I calcoli che contano (prezzi, scorte, incassi) li fa il database.
const DOMINIO = '@barrocco.local';
const db = supabase.createClient(CONFIG.url, CONFIG.chiave, {
  global: { fetch: (u, o = {}) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 12000); return fetch(u, { ...o, signal: c.signal }).finally(() => clearTimeout(t)); } }
});
const SENZA_RETE = 'Internet non risponde. Riprova tra poco.';

class Errore extends Error { constructor(t, rete) { super(t); this.rete = rete; } }
async function chiedi(richiesta) {
  const { data, error } = await richiesta;
  if (!error) return data;
  if (error.code === 'P0001') throw new Errore(error.message, false);                    // frase scritta da noi nel database
  if (/^[0-9A-Z]{5}$/.test(error.code || '') && !/^(08|53|57|40)/.test(error.code)) throw new Errore('Dati non validi. Controlla e riprova.', false);
  throw new Errore(SENZA_RETE, true);
}
const rpc = (nome, dati) => chiedi(db.rpc(nome, dati));
async function accessi(dati) {
  const { data, error } = await db.functions.invoke('accessi', { body: dati });
  if (error || !data) throw new Errore(SENZA_RETE, true);
  if (data.errore) throw new Errore(data.errore, false);
  return data;
}
const attesa = (ms) => new Promise((ok) => setTimeout(ok, ms));
const id = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16)));

class App {
  constructor() {
    this.state = {
      view: 'avvio', sheet: null, me: null, toast: '', busy: false, products: [], cart: {}, cat: 'Tutti', given: '', done: {}, attesaT: '',
      uName: '', uPass: '', mostra: false, loginErr: '', period: 0, person: null, rep: null, mf: 'all', carico: {}, item: null, mode: 'r', reason: 'Rotto', sq: 1, hi: '', lo: '',
      sale: null, form: this.blank(), fErr: '', typed: '', staff: [], nName: '', nPass: '', ruolo: 'dipendente', pwId: null, pw: '', aperta: null, chiusure: [], fondo: '', cont: '', showD: '', showT: ''
    };
  }
  setState(o) { if (o.sheet) o = { toast: '', ...o }; Object.assign(this.state, o); if (!this.inCoda) { this.inCoda = true; queueMicrotask(() => { this.inCoda = false; this.disegna(); }); } }
  disegna() { Motore(document.getElementById('app'), document.getElementById('schermate'), this.renderVals()); }

  edit(p) { return { id: p.id, ic: p.ic === (this.guess(p.name) || 'stella') ? '' : p.ic, name: p.name, price: p.price.toFixed(2).replace('.', ','), cat: p.cat, kind: p.parts ? 'combo' : p.qty === null ? 'inf' : 'fin', qty: p.qty === null ? '' : String(p.qty), qty0: p.qty === null ? '' : String(p.qty), hi: String(p.hi), lo: String(p.lo), parts: p.parts || [], hidden: p.hidden }; }
  blank() { return { id: null, ic: '', name: '', price: '', cat: 'Bibite', kind: 'fin', qty: '', hi: '20', lo: '10', parts: [], hidden: false }; }
  eur(n) { const [a, b] = Math.abs(n).toFixed(2).split('.'); return (n < -0.004 ? '−' : '') + a.replace(/\B(?=(\d{3})+$)/g, '.') + ',' + b + ' €'; }
  num(t) { t = String(t); if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); const n = parseFloat(t); return isNaN(n) || n < 0 ? 0 : Math.round(n * 100) / 100; }
  int(t) { return String(t).replace(/\D/g, '').slice(0, 4); }
  money(t) { return String(t).replace(/[^\d.,]/g, '').slice(0, 8); }
  slug(t) { return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ''); }
  ora(t) { return new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); }
  giorno(t) { const g = new Date(t).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }); return g[0].toUpperCase() + g.slice(1); }
  say(t) { clearTimeout(this.tm); this.setState({ toast: t }); this.tm = setTimeout(() => this.setState({ toast: '' }), 3200); }
  col(p) {
    if (p.qty > p.hi) return { bg: '#35c46a', fg: '#04240f', word: 'Scorta buona' };
    if (p.qty > p.lo) return { bg: '#ffc400', fg: '#241a00', word: 'Sta finendo' };
    return { bg: '#e0272f', fg: '#ffffff', word: p.qty ? 'Da ricomprare subito' : 'Finito' };
  }
  use(cart, products) { const u = {}; Object.keys(cart).forEach((id) => { const p = products.find((x) => x.id === id); (p && p.parts ? p.parts : [id]).forEach((k) => { u[k] = (u[k] || 0) + cart[id]; }); }); return u; }
  room(p, cart, products) {
    const u = this.use(cart, products);
    return Math.min(...(p.parts || [p.id]).map((k) => { const x = products.find((y) => y.id === k); return !x || x.qty === null ? Infinity : x.qty - (u[k] || 0); }));
  }

  // --- avvio e accesso ---
  async avvia() {
    this.setState({ view: 'avvio', loginErr: '' });
    try {
      const { data } = await db.auth.getSession();
      if (data.session) return await this.entra(data.session.user.id);
      this.setState({ view: (await rpc('serve_primo_accesso')) ? 'primo' : 'login' });
    } catch (e) { this.setState({ view: 'offline' }); }
  }
  async login() {
    const s = this.state, utente = this.slug(s.uName);
    if (!utente || !s.uPass) return this.setState({ loginErr: 'Scrivi nome utente e password.' });
    await this.fai(async () => {
      const { data, error } = await db.auth.signInWithPassword({ email: utente + DOMINIO, password: s.uPass });
      if (error) throw new Errore(error.code === 'invalid_credentials' ? 'Nome utente o password sbagliati.' : error.status === 429 ? 'Troppi tentativi. Aspetta un minuto.' : SENZA_RETE);
      await this.entra(data.user.id);
    }, (t) => this.setState({ loginErr: t }));
  }
  async primo() {
    const s = this.state;
    if (!this.slug(s.uName)) return this.setState({ loginErr: 'Scrivi il nome.' });
    const ok = await this.fai(() => accessi({ azione: 'primo', nome: s.uName, password: s.uPass }).then(() => true), (t) => this.setState({ loginErr: t }));
    if (ok) await this.login();
  }
  async entra(uid) {
    const me = await chiedi(db.from('profili').select('*').eq('id', uid).maybeSingle());
    if (!me || !me.attivo) { await db.auth.signOut({ scope: 'local' }); this.setState({ view: 'login', me: null, sheet: null, uPass: '', loginErr: 'Accesso spento. Chiedi a Rocco.' }); return; }
    this.setState({ me, uPass: '', loginErr: '', mostra: false, cart: {}, cat: 'Tutti', sheet: null, period: 0, rep: null });
    await this.carica();
    this.setState({ view: 'cassa' });
    if (this.sospesa()) this.invia();
  }
  async esci() { await db.auth.signOut({ scope: 'local' }); this.setState({ view: 'login', me: null, sheet: null, cart: {}, uName: '', uPass: '', products: [], rep: null, staff: [], aperta: null, chiusure: [], carico: {}, fondo: '', cont: '' }); }

  // --- dati ---
  async carica() {
    const righe = await chiedi(db.from('prodotti').select('*').is('eliminato_il', null).order('ordine'));
    const products = righe.map((p) => ({ id: p.id, name: p.nome, price: Number(p.prezzo), cat: p.categoria, ic: p.emoji, qty: p.quantita, parts: p.parti, hi: p.verde, lo: p.rosso, hidden: p.nascosto }));
    const cart = {};
    Object.entries(this.state.cart).forEach(([k, q]) => { if (products.some((p) => p.id === k && !p.hidden)) cart[k] = q; });
    this.setState({ products, cart });
    if (Object.keys(cart).length < Object.keys(this.state.cart).length) this.say('Un prodotto è stato tolto dalla cassa');
  }
  periodo(k = this.state.period) {
    const oggi = new Date(Date.now() - 5 * 3600e3); oggi.setHours(5, 0, 0, 0); // la giornata va dalle 5 alle 5
    const più = (g) => { const d = new Date(oggi); d.setDate(d.getDate() + g); return d.toISOString(); };
    return k === 7 ? [più(-6), più(1)] : [più(-k), più(1 - k)];
  }
  async caricaReport() { const k = this.state.period, [p_da, p_a] = this.periodo(k), rep = await rpc('report', { p_da, p_a }); if (k === this.state.period) this.setState({ rep }); }
  async caricaStaff() { this.setState({ staff: await chiedi(db.from('profili').select('*').order('creato_il')) }); }
  async caricaCassa() {
    const [aperta, chiusure] = await Promise.all([rpc('cassa_aperta'), chiedi(db.from('chiusure').select('*').order('id', { ascending: false }).limit(10))]);
    if (!this.state.aperta && this.state.fondo === '' && aperta.fondo !== null) this.setState({ fondo: Number(aperta.fondo).toFixed(2).replace('.', ',') });
    this.setState({ aperta, chiusure });
  }
  async caricaVista() {
    const v = this.state.view;
    if (v === 'report' || v === 'persona') await this.caricaReport();
    if (v === 'dipendenti') await this.caricaStaff();
    if (v === 'chiusura') await this.caricaCassa();
  }
  vai(view) { this.setState({ view, sheet: null }); if (['report', 'dipendenti', 'chiusura'].includes(view)) this.caricaVista().catch((e) => this.say(e.message)); }
  // ogni pochi secondi: scorte aggiornate dalle vendite degli altri telefoni, e uscita se l'accesso è stato spento
  async giro() {
    if (!this.state.me || document.hidden || this.state.busy || this.girando) return;
    this.girando = true;
    try {
      const me = await chiedi(db.from('profili').select('*').eq('id', this.state.me.id).maybeSingle());
      if (this.state.busy || !this.state.me) return;
      if (!me || !me.attivo) { await this.esci(); return this.setState({ loginErr: 'Accesso spento. Chiedi a Rocco.' }); }
      await this.carica(); await this.caricaVista();
    } catch (e) { /* si riprova al prossimo giro */ } finally { this.girando = false; }
  }
  // un'operazione alla volta: i doppi tocchi non contano
  async fai(lavoro, errore = (t) => this.say(t)) {
    if (this.state.busy) return;
    this.setState({ busy: true });
    try { return await lavoro(); } catch (e) { if (!(e instanceof Errore)) console.error(e); errore(e instanceof Errore ? e.message : SENZA_RETE); } finally { this.setState({ busy: false }); }
  }
  // cambia qualcosa nel database e ricarica
  async cambia(nome, dati, poi) {
    return this.fai(async () => {
      try { await rpc(nome, dati); } catch (e) { await this.carica().catch(() => {}); throw e.rete ? new Errore('Internet non risponde. Controlla se la modifica c\'è già, prima di rifarla.', true) : e; }
      poi();
      await this.carica().catch(() => {}); await this.caricaVista().catch(() => {});
    });
  }

  // --- vendita ---
  // La vendita resta sul telefono finché il database non conferma. Ha un numero unico: rimandarla non la conta due volte.
  chiave() { return 'barrocco-vendita-' + this.state.me.id; }
  sospesa() { try { return JSON.parse(localStorage.getItem(this.chiave())); } catch (e) { return null; } }
  pay(how) {
    const s = this.state, righe = Object.keys(s.cart).map((k) => ({ id: k, q: s.cart[k] }));
    if (!righe.length || s.busy) return;
    const tot = Math.round(righe.reduce((a, l) => a + l.q * s.products.find((p) => p.id === l.id).price, 0) * 100) / 100;
    const back = how === 'contanti' && s.given ? this.num(s.given) - tot : 0;
    localStorage.setItem(this.chiave(), JSON.stringify({ id: id(), righe, how, tot, back }));
    this.invia();
  }
  invia() {
    const v = this.sospesa(); if (!v) return;
    clearTimeout(this.ritenta);
    return this.fai(async () => {
      for (let n = 0; ; n++) {
        try { await rpc('registra_vendita', { p_id: v.id, p_righe: v.righe, p_pagamento: v.how, p_totale: v.tot }); break; } catch (e) {
          if (!e.rete) { localStorage.removeItem(this.chiave()); this.setState({ sheet: null }); await this.carica().catch(() => {}); throw e; }
          if (n === 1) { this.setState({ sheet: 'attesa', attesaT: this.eur(v.tot) }); this.ritenta = setTimeout(() => this.state.me && this.invia(), 6000); return; }
          await attesa(1200);
        }
      }
      localStorage.removeItem(this.chiave());
      this.setState({ cart: {}, given: '', sheet: 'fatto', done: { tot: this.eur(v.tot), how: (v.how === 'POS' ? 'Con il POS' : 'In contanti') + ', venduto da ' + this.state.me.nome, resto: v.back > 0.004 ? this.eur(v.back) : '' } });
      this.carica().catch(() => {});
    });
  }
  indietro() {
    const s = this.state, su = PADRE[s.view];
    if (s.sheet === 'attesa' || s.busy) return true;
    if (s.sheet) { this.setState({ sheet: null }); return true; }
    if (s.me && s.view !== 'cassa') { this.vai(su || 'cassa'); return true; }
    return false;
  }

  icons() { // disegni a 4 strati: tracciato e colore
    const i = (d0, f0, d1, f1, d2, f2, d3, f3) => ({ d0, f0, d1, f1, d2, f2, d3, f3 });
    const can = (c, b) => i('M15 8h18l2 4v26l-2 4H15l-2-4V12z', c, 'M13 20h22v10H13z', b, 'M15 6h18l2 6H13z', '#d5d9e6', 'M16 14h3v23h-3z', 'rgba(255,255,255,.45)');
    return {
      cola: can('#d9202b', '#ffffff'), arancia: can('#ff8a1f', '#fff1c9'),
      acqua: i('M20 13h8c0 5 5 5 5 11v16a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3V24c0-6 5-6 5-11z', '#9fdcff', 'M15 26h18v9H15z', '#2b6fe0', 'M19 5h10v7H19z', '#ffffff', 'M18 24h2v16h-2z', 'rgba(255,255,255,.6)'),
      frizzante: i('M20 13h8c0 5 5 5 5 11v16a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3V24c0-6 5-6 5-11z', '#b9f0e2', 'M15 26h18v9H15z', '#14915f', 'M19 5h10v7H19z', '#35c46a', 'M20 20a2 2 0 1 1 0 .1zM25 23a1.600 1.600 0 1 1 0 .1zM19 39a1.800 1.800 0 1 1 0 .1zM26 38a2 2 0 1 1 0 .1z', '#ffffff'),
      zero: can('#23232b', '#d9202b'),
      birra: i('M30 18h5a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5h-5v-4h4.500a1.500 1.500 0 0 0 1.500-1.500v-7a1.500 1.500 0 0 0-1.500-1.500H30z', '#e8ecf7', 'M11 13h20v27a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3z', '#ffb21a', 'M10 18a6 6 0 0 1 3-10 8 8 0 0 1 14-1 6 6 0 0 1 5 11z', '#ffffff', 'M15 22h3v16h-3zM22 22h3v16h-3z', '#ffd873'),
      succo: i('M26 14l3-11h6v3h-4l-2 8z', '#ffffff', 'M14 12h20v31H14z', '#38b26a', 'M14 12h20v6H14z', '#e8fbe9', 'M24 23a7 7 0 1 1 0 14 7 7 0 0 1 0-14z', '#ffb21a'),
      patatine: i('M12 6h24l-1 5 1 27-1 5H13l-1-5 1-27z', '#ffcf24', 'M12 6h24l-1 5H13zM12.500 38h23l-.5 5H13z', '#e08f00', 'M24 16a9 9 0 1 1 0 18 9 9 0 0 1 0-18z', '#d9202b', 'M19 27c2-6 7-7 10-4-2 5-6 7-10 4z', '#ffe9a3'),
      panino: i('M8 30h32v4a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z', '#d98d3e', 'M6 26c3-4 6 1 9-2s6 3 9 0 6 3 9 0 6 0 9 2v5H6z', '#5cc25a', 'M8 27h32v4H8z', '#e5484d', 'M7 23c0-9 8-14 17-14s17 5 17 14z', '#efaa58'),
      popcorn: i('M10 21a6 6 0 0 1 3-10 7 7 0 0 1 11-5 7 7 0 0 1 11 5 6 6 0 0 1 3 10z', '#fff3c4', 'M11 20h26l-4 24H15z', '#d9202b', 'M17 20h5l.7 24h-3.400zM27 20h5l-3.300 24h-3.400z', '#ffffff', 'M17 12a3 3 0 1 1 0 .1zM27 10a3 3 0 1 1 0 .1z', '#ffd873'),
      zucchero: i('M22.500 28h3v18h-3z', '#ffffff', 'M11 25a9 9 0 0 1 2-14 11 11 0 0 1 22 0 9 9 0 0 1 2 14c-3 6-8 7-13 7s-10-1-13-7z', '#ff86c3', 'M12 21c7 5 17 5 24 0-2 6-7 8-12 8s-10-2-12-8z', '#ec5aa5', 'M17 12c4-6 11-5 14 0-4-3-10-3-14 0z', '#ffc3e2'),
      caffe: i('M13 14h22l-3 30H16z', '#ffffff', 'M14 22h20l-1.300 13H15.300z', '#8a4a22', 'M11 8h26v6H11z', '#5b2f14', 'M24 24.500a4 4 0 1 1 0 8 4 4 0 0 1 0-8z', '#f1d3b0'),
      stella: i('M24 4l6 13 14 2-10 9 3 14-13-7-13 7 3-14L4 19l14-2z', '#ffd31a', 'M24 4l6 13 14 2-20 7z', '#fff0a0', 'M24 26l10 2 3 14-13-7z', '#e09f00', '', 'none')
    };
  }
  guess(name) {
    const w = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
    const ha = (k) => w.some((x) => x.startsWith(k));
    if (ha('zero') && (ha('coca') || ha('cola') || ha('pepsi'))) return 'zero';
    if ((ha('acqu') || w.length === 1) && (ha('frizz') || ha('gas'))) return 'frizzante';
    const list = [['succ', 'succo'], ['popcorn', 'popcorn'], ['pop=', 'popcorn'], ['zucchero', 'zucchero'], ['gelat', '🍦'], ['ghiacciol', '🍧'], ['granit', '🍧'], ['hot=', '🌭'], ['hotdog', '🌭'], ['wurstel', '🌭'], ['salsicc', '🌭'], ['pizz', '🍕'], ['focacc', '🫓'], ['piadin', '🫓'], ['toast', '🥪'], ['tramezzin', '🥪'], ['sandwich', '🥪'], ['hamburger', '🍔'], ['panin', 'panino'], ['patatin', 'patatine'], ['fritt', '🍟'], ['crep', '🥞'], ['pancake', '🥞'], ['waffle', '🧇'], ['donut', '🍩'], ['ciambell', '🍩'], ['cornett', '🥐'], ['brioch', '🥐'], ['cioccolat', '🍫'], ['caramell', '🍬'], ['lecca', '🍭'], ['biscott', '🍪'], ['tort', '🍰'], ['muffin', '🧁'], ['arachid', '🥜'], ['noccio', '🥜'], ['pretzel', '🥨'], ['fragol', '🍓'], ['mel=', '🍎'], ['mela', '🍎'], ['banan', '🍌'], ['frutt=', '🍎'], ['anguri', '🍉'], ['te=', '🧋'], ['the=', '🧋'], ['tisan', '🍵'], ['camomill', '🍵'], ['caff', 'caffe'], ['espresso', 'caffe'], ['cappuccin', 'caffe'], ['ginseng', 'caffe'], ['orzo', 'caffe'], ['latte', '🥛'], ['birr', 'birra'], ['vino', '🍷'], ['prosecc', '🥂'], ['spumant', '🥂'], ['spritz', '🍹'], ['cocktail', '🍹'], ['amaro', '🥃'], ['cola', 'cola'], ['coca', 'cola'], ['pepsi', 'cola'], ['chinott', 'cola'], ['aranciat', 'arancia'], ['fanta', 'arancia'], ['limon', '🍋'], ['acqu', 'acqua'], ['energ', '⚡'], ['pallonc', '🎈'], ['naso=', '🤡'], ['nasi=', '🤡'], ['cappell', '🎩'], ['bacchett', '🪄'], ['peluche', '🧸']];
    for (const [k, v] of list) if (w.some((x) => (k.endsWith('=') ? x === k.slice(0, -1) : x.startsWith(k)))) return v;
    return '';
  }
  emoji(t) {
    const g = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter('it', { granularity: 'grapheme' }).segment(t)].map((x) => x.segment) : Array.from(t);
    return g.filter((x) => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(x)).pop() || '';
  }
  renderVals() {
    const s = this.state, set = (o) => this.setState(o), I = this.icons(), eur = (n) => this.eur(n), mgr = !!s.me && s.me.ruolo === 'gestore', user = s.me ? s.me.nome : '';
    const go = (view) => () => this.vai(view);
    const chip = (t, on, f) => ({ t, on, go: f, bg: on ? '#ffd31a' : '#2b2478', fg: on ? '#1a1200' : '#ffffff' });
    const G = (k) => (I[k] ? { ...I[k], e: '' } : { d0: '', f0: 'none', d1: '', f1: 'none', d2: '', f2: 'none', d3: '', f3: 'none', e: k || '⭐' });
    const flags = (cur, all) => all.reduce((o, k) => { o[k] = cur === k; return o; }, {});
    const vis = s.products.filter((p) => !p.hidden);
    const cats = ['Tutti', ...['Bibite', 'Snack', 'Caffè', 'Combo'].filter((c) => vis.some((p) => p.cat === c))];
    const bump = (id, d) => () => { const c = { ...this.state.cart }; c[id] = (c[id] || 0) + d; if (c[id] < 1) delete c[id]; set({ cart: c }); };
    const tiles = vis.filter((p) => s.cat === 'Tutti' || p.cat === s.cat).map((p) => {
      const q = s.cart[p.id] || 0, room = this.room(p, s.cart, s.products), fin = p.qty !== null;
      return { name: p.name, price: eur(p.price), ic: G(p.ic), q, zero: !q, some: q > 0, can: room > 0, stop: room <= 0, stopT: q ? 'Finiti' : 'Esaurito', ring: q ? '#ffd31a' : 'transparent', inc: bump(p.id, 1), dec: bump(p.id, -1), left: fin && p.qty > 0 && p.qty <= p.hi ? (p.qty === 1 ? 'Ne resta 1' : 'Ne restano ' + p.qty) : '', leftC: p.qty <= p.lo ? '#ffb3ad' : '#ffe04a' };
    });
    const lines = Object.keys(s.cart).map((id) => { const p = s.products.find((x) => x.id === id); return { q: s.cart[id], name: p.name, n: s.cart[id] * p.price, tot: eur(s.cart[id] * p.price) }; });
    const total = lines.reduce((a, l) => a + l.n, 0), pieces = lines.reduce((a, l) => a + l.q, 0);
    const given = this.num(s.given), back = given - total, short = s.given !== '' && back < -0.004;
    const bill = (t, v) => { const on = s.given !== '' && Math.abs(given - this.num(v)) < 0.004; return { t, on, go: () => set({ given: v }), bg: on ? '#ffd31a' : '#2b2478', fg: on ? '#1a1200' : '#ffffff' }; };
    const R = s.rep || { persone: [], prodotti: [], giorni: [], spettacoli: [], ultime: [] };
    const somma = (a, k) => a.reduce((t, x) => t + Number(x[k]), 0), rc = somma(R.persone, 'contanti'), rp = somma(R.persone, 'pos');
    const byItem = (a) => { const m = {}; a.forEach((x) => { const o = (m[x.prodotto] = m[x.prodotto] || { name: x.nome, n: 0, v: 0, ic: G(x.emoji) }); o.n += x.pezzi; o.v += Number(x.totale); }); return Object.values(m).sort((x, y) => y.n - x.n).map((x) => ({ ...x, tot: eur(x.v) })); };
    const ppl = R.persone.map((p) => ({ id: p.id, name: p.nome, n: p.n, v: Number(p.contanti) + Number(p.pos) })).sort((a, b) => b.v - a.v), mx = Math.max(1, ...ppl.map((p) => p.v));
    const mine = R.persone.find((p) => p.id === s.person) || { nome: '', contanti: 0, pos: 0 }, an = R.ultime.find((x) => x.id === s.sale);
    const fin = s.products.filter((p) => p.qty !== null), low = fin.filter((p) => p.qty <= p.hi);
    const it = s.products.find((p) => p.id === s.item) || { id: '', name: '', qty: 0, hi: 20, lo: 10 }, f = s.form, sf = (o) => set({ form: { ...this.state.form, ...o }, fErr: '' });
    const C = s.aperta || { contanti: 0, pos: 0, n: 0, dal: null }, exp = this.num(s.fondo) + Number(C.contanti), diff = this.num(s.cont) - exp, okD = Math.abs(diff) < 0.005;
    const scarto = (d) => (Math.abs(d) < 0.005 ? { d: 'Conti giusti', c: '#7be3a0' } : { d: (d < 0 ? 'Mancano ' : 'In più ') + eur(Math.abs(d)), c: '#ffe04a' });
    const nC = Object.values(s.carico).reduce((a, v) => a + (parseInt(v, 10) || 0), 0);
    const titles = { cassa: 'Cassa', report: 'Report', persona: mine.nome, magazzino: 'Magazzino', carico: 'Ricarica', prodotti: 'Prodotti', nuovo: f.id ? 'Modifica' : 'Nuovo prodotto', altro: 'Altro', dipendenti: 'Dipendenti', chiusura: 'Chiusura cassa', guida: 'Guida' };
    const tabs = {}; ['cassa', 'report', 'magazzino', 'prodotti', 'altro'].forEach((k) => { const on = (PADRE[s.view] || s.view) === k; tabs[k] = { go: go(k), cur: on ? 'page' : 'false', bar: on ? '#ffd31a' : 'transparent', c: on ? '#ffe04a' : '#d6d2f5' }; });
    const kind = (k, t, d) => ({ t, d, on: f.kind === k, go: () => sf({ kind: k, ...(k === 'combo' ? { cat: 'Combo' } : f.cat === 'Combo' ? { cat: 'Bibite' } : {}) }), ring: f.kind === k ? '#ffd31a' : 'transparent', dot: f.kind === k ? '7px solid #ffd31a' : '2px solid #c3bdf0' });
    const auto = this.guess(f.name), cur = f.ic || auto || 'stella', inCombo = s.products.filter((p) => p.parts && p.parts.includes(f.id)).map((p) => p.name);
    const pick = (k) => ({ ic: G(k), on: cur === k, ring: cur === k ? '#ffd31a' : 'transparent', go: () => { sf({ ic: k }); set({ sheet: null, typed: '' }); } });
    const ev = (fn) => (e) => fn(e.target.value);
    const dentro = !['avvio', 'offline', 'primo', 'login'].includes(s.view);
    return {
      v: flags(s.view, ['avvio', 'offline', 'primo', 'login', 'cassa', 'report', 'persona', 'magazzino', 'carico', 'prodotti', 'nuovo', 'altro', 'dipendenti', 'chiusura', 'guida']),
      sh: flags(s.sheet, ['totale', 'resto', 'fatto', 'annulla', 'scheda', 'icona', 'elimina', 'password', 'spettacolo', 'attesa']), fuori: !dentro, hasHead: dentro, isEmp: dentro && !mgr, isMgr: dentro && mgr, busy: s.busy, piede: mgr ? '14px' : 'calc(14px + env(safe-area-inset-bottom))', title: titles[s.view] || '', user, toast: s.toast,
      canBack: !!PADRE[s.view], back: go(PADRE[s.view] || 'cassa'), closeSheet: () => set({ sheet: null }), logout: () => this.esci(), riavvia: () => this.avvia(), riprova: () => this.invia(), attesaT: s.attesaT,
      modulo: s.view === 'login' || s.view === 'primo', uName: s.uName, setUName: ev((v) => set({ uName: v, loginErr: '' })), uPass: s.uPass, setUPass: ev((v) => set({ uPass: v, loginErr: '' })), passT: s.mostra ? 'text' : 'password', passA: s.view === 'primo' ? 'new-password' : 'current-password', mostra: () => set({ mostra: !s.mostra }), mostraT: s.mostra ? 'Nascondi password' : 'Mostra password',
      invio: (e) => { if (e.key === 'Enter') { e.target.blur(); if (s.view === 'primo') this.primo(); else this.login(); } }, loginErr: s.loginErr, login: () => this.login(), primo: () => this.primo(),
      cats: cats.map((c) => chip(c, s.cat === c, () => set({ cat: c }))), tiles, empty: !pieces, barOp: pieces ? 1 : 0.45, count: pieces === 1 ? '1 prodotto' : pieces + ' prodotti', clear: () => set({ cart: {} }), openTot: () => set({ sheet: 'totale', given: '' }),
      lines, total: eur(total), payCash: () => set({ sheet: 'resto', given: '' }), payPos: () => this.pay('POS'), paidCash: () => this.pay('contanti'),
      bills: [bill('Giusti', total.toFixed(2).replace('.', ',')), ...['5', '10', '20', '50', '100'].map((b) => bill(b + ' €', b))], given: s.given, setGiven: ev((v) => set({ given: this.money(v) })), short, paidOp: short ? 0.45 : 1, restoL: short ? 'Mancano' : 'Resto', resto: s.given === '' ? '0,00 €' : eur(Math.abs(back)), restoC: short ? '#ffb3ad' : '#ffe04a', done: s.done,
      periods: [[0, 'Oggi'], [1, 'Ieri'], [7, '7 giorni']].map(([k, t]) => chip(t, s.period === k, () => { set({ period: k, rep: null }); this.caricaReport().catch((e) => this.say(e.message)); })), periodT: { 0: 'oggi', 1: 'ieri', 7: 'ultimi 7 giorni' }[s.period], week: s.period === 7,
      rTot: eur(rc + rp), rCash: eur(rc), rPos: eur(rp), cashW: (rc + rp ? (rc / (rc + rp)) * 100 : 50).toFixed(1) + '%',
      people: ppl.map((p) => ({ name: p.name, n: p.n, tot: eur(p.v), w: (p.v ? Math.max(2, (p.v / mx) * 100) : 0).toFixed(1) + '%', go: () => set({ person: p.id, view: 'persona' }) })),
      days: R.giorni.map((g) => ({ t: this.giorno(g.giorno + 'T12:00'), tot: eur(Number(g.totale)) })), noShows: !R.spettacoli.length,
      shows: R.spettacoli.map((x) => ({ t: this.giorno(x.inizio).split(' ').slice(0, 2).join(' ') + ', ore ' + this.ora(x.inizio), tot: eur(Number(x.totale)), del: () => this.cambia('togli_spettacolo', { p_id: x.id }, () => this.say('Spettacolo tolto. Le vendite restano.')) })),
      goShow: () => { const d = new Date(this.periodo(s.period === 7 ? 0 : s.period)[0]); set({ sheet: 'spettacolo', showT: '', showD: new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }); }, showD: s.showD, showT: s.showT, setShowD: ev((v) => set({ showD: v })), setShowT: ev((v) => set({ showT: v })),
      saveShow: () => { if (!s.showD || !s.showT) return this.say('Servono giorno e ora'); this.cambia('aggiungi_spettacolo', { p_inizio: new Date(s.showD + 'T' + s.showT).toISOString() }, () => { set({ sheet: null }); this.say('Spettacolo aggiunto'); }); },
      top: byItem(R.prodotti).slice(0, 5), last: R.ultime.map((x) => ({ time: (s.period === 7 ? new Date(x.creata_il).toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' }) + ' ' : '') + this.ora(x.creata_il), who: x.chi, pay: x.pagamento, items: x.cosa, tot: eur(Number(x.totale)), live: !x.annullata, void: x.annullata, op: x.annullata ? 0.6 : 1, deco: x.annullata ? 'line-through' : 'none', ask: () => set({ sale: x.id, sheet: 'annulla' }) })),
      an: { t: an ? an.cosa + '. ' + eur(Number(an.totale)) + ' in ' + an.pagamento + ', venduto da ' + an.chi + ' alle ' + this.ora(an.creata_il) + '.' : '', yes: () => this.cambia('annulla_vendita', { p_id: an.id }, () => { set({ sheet: null }); this.say('Vendita annullata'); }) },
      pp: { tot: eur(Number(mine.contanti) + Number(mine.pos)), cash: eur(Number(mine.contanti)), pos: eur(Number(mine.pos)), items: byItem(R.prodotti.filter((x) => x.venditore === s.person)) },
      goCarico: go('carico'), mFilt: [chip('Tutti', s.mf === 'all', () => set({ mf: 'all' })), chip('Da ricomprare: ' + low.length, s.mf === 'low', () => set({ mf: 'low' }))],
      stock: (s.mf === 'low' ? low : fin).slice().sort((a, b) => a.qty - b.qty).map((p) => ({ name: p.name, ic: G(p.ic), q: p.qty, ...this.col(p), open: () => set({ item: p.id, sheet: 'scheda', mode: 'r', sq: 1, hi: String(p.hi), lo: String(p.lo) }) })), showInf: s.mf === 'all', inf: s.products.filter((p) => p.qty === null && !p.parts).map((p) => ({ name: p.name, ic: G(p.ic) })),
      carico: fin.slice().sort((a, b) => a.qty - b.qty).map((p) => ({ name: p.name, ic: G(p.ic), now: 'Ora ' + p.qty, v: s.carico[p.id] || '', set: ev((v) => set({ carico: { ...this.state.carico, [p.id]: this.int(v) } })), add6: () => set({ carico: { ...this.state.carico, [p.id]: String((parseInt(this.state.carico[p.id], 10) || 0) + 6) } }) })),
      caricoT: nC ? 'Aggiungi ' + nC + ' pezzi' : 'Aggiungi al magazzino', saveCarico: () => {
        if (!nC) return this.say('Scrivi almeno una quantità');
        const p_righe = Object.entries(s.carico).map(([k, q]) => ({ id: k, q: parseInt(q, 10) || 0 })).filter((x) => x.q > 0);
        this.cambia('muovi_magazzino', { p_righe, p_motivo: 'Ricarica' }, () => { set({ carico: {}, view: 'magazzino' }); this.say(nC + ' pezzi aggiunti'); });
      },
      it: { name: it.name, q: it.qty, ...this.col(it), isR: s.mode === 'r', isS: s.mode === 's', isT: s.mode === 't', step: s.mode !== 't', hi: s.hi, lo: s.lo, setHi: ev((v) => set({ hi: this.int(v) })), setLo: ev((v) => set({ lo: this.int(v) })), saveT: { r: 'Ricarica', s: 'Togli dal magazzino', t: 'Salva' }[s.mode],
        save: () => {
          if (s.mode === 't') return this.cambia('salva_soglie', { p_id: it.id, p_verde: +s.hi, p_rosso: +s.lo }, () => { set({ sheet: null }); this.say('Colori aggiornati per ' + it.name); });
          const n = s.mode === 'r' ? s.sq : -s.sq, motivo = s.mode === 'r' ? 'Ricarica' : s.reason;
          this.cambia('muovi_magazzino', { p_righe: [{ id: it.id, q: n }], p_motivo: motivo }, () => { set({ sheet: null }); this.say(it.name + ': ' + (n > 0 ? '+' + n : '−' + -n + ', ' + motivo.toLowerCase())); });
        } },
      modes: [['r', 'Ricarica'], ['s', 'Scarico'], ['t', 'Soglie']].map(([k, t]) => chip(t, s.mode === k, () => set({ mode: k, sq: 1 }))), reasons: ['Rotto', 'Scaduto', 'Omaggio', 'Artisti'].map((t) => chip(t, s.reason === t, () => set({ reason: t }))),
      sq: { q: s.sq, inc: () => set({ sq: s.mode === 's' ? Math.min(Math.max(1, it.qty), s.sq + 1) : s.sq + 1 }), dec: () => set({ sq: Math.max(1, s.sq - 1) }) },
      goNuovo: () => set({ view: 'nuovo', form: this.blank(), fErr: '' }), prods: s.products.map((p) => ({ name: p.name, ic: G(p.ic), price: eur(p.price), op: p.hidden ? 0.5 : 1, kind: p.hidden ? 'Nascosto dalla cassa' : p.parts ? 'Combo' : p.qty === null ? 'Non numerabile' : 'A numero chiuso', edit: () => set({ view: 'nuovo', fErr: '', form: this.edit(p) }) })),
      pr: { ic: G(cur), t: f.ic ? 'Scelta da te' : auto ? 'Messa in automatico dal nome' : f.name.trim() ? 'Generica: il nome non dice cosa mettere' : 'Appare da sola quando scrivi il nome' }, openIc: () => set({ sheet: 'icona', typed: '' }),
      icons: ['cola', 'arancia', 'acqua', 'birra', 'succo', 'caffe', '🧋', '🍵', '🥛', '🍷', '🥂', '🍹', 'panino', '🌭', '🍕', '🥪', '🍟', '🥨', 'popcorn', 'zucchero', 'patatine', '🍦', '🍧', '🍩', '🥐', '🥞', '🧇', '🍫', '🍬', '🍭', '🍪', '🍰', '🍓', '🍎', '🎈', 'stella'].map(pick),
      typed: s.typed, setTyped: ev((v) => { const e = this.emoji(v); if (e) { sf({ ic: e }); set({ sheet: null, typed: '' }); } else set({ typed: v.slice(0, 12) }); }), typedErr: !!s.typed, isMan: !!f.ic, autoIc: () => { sf({ ic: '' }); set({ sheet: null }); },
      askDel: () => set({ sheet: 'elimina' }), del: { t: 'Eliminare ' + f.name + '?', ok: !inCombo.length, no: inCombo.length > 0, noT: f.name + ' fa parte di: ' + inCombo.join(', ') + '. Prima elimina la combo, oppure togli il prodotto dalla combo.', yes: () => this.cambia('elimina_prodotto', { p_id: f.id }, () => {
        const carico = { ...s.carico }; delete carico[f.id]; set({ carico, sheet: null, view: 'prodotti' }); this.say('Eliminato: ' + f.name);
      }) },
      f: { name: f.name, price: f.price, qty: f.qty, hi: f.hi, lo: f.lo, fin: f.kind === 'fin', combo: f.kind === 'combo', editing: !!f.id, hideT: f.hidden ? 'Rimetti in cassa' : 'Nascondi dalla cassa', hide: () => sf({ hidden: !f.hidden }), setName: ev((v) => sf({ name: v.slice(0, 24) })), setPrice: ev((v) => sf({ price: this.money(v) })), setQty: ev((v) => sf({ qty: this.int(v) })), setHi: ev((v) => sf({ hi: this.int(v) })), setLo: ev((v) => sf({ lo: this.int(v) })) },
      fCats: ['Bibite', 'Snack', 'Caffè', 'Combo'].map((c) => chip(c, f.cat === c, () => sf({ cat: c }))), kinds: [kind('fin', 'A numero chiuso', 'Es. 12 lattine: ogni vendita le scala'), kind('inf', 'Non numerabile', 'Es. popcorn: nessuna quantità'), kind('combo', 'Combo', 'Più prodotti insieme a un solo prezzo')],
      parts: s.products.filter((p) => !p.parts && p.id !== f.id).map((p) => chip(p.name, f.parts.includes(p.id), () => sf({ parts: f.parts.includes(p.id) ? f.parts.filter((x) => x !== p.id) : f.parts.concat(p.id) }))), fErr: s.fErr, saveT: f.id ? 'Salva le modifiche' : 'Aggiungi alla cassa',
      saveProd: () => {
        const err = !f.name.trim() ? 'Scrivi il nome del prodotto.' : !this.num(f.price) ? 'Scrivi il prezzo.' : f.kind === 'fin' && f.qty === '' ? 'Scrivi quanti pezzi ci sono.' : f.kind === 'fin' && +f.hi <= +f.lo ? 'Il numero del verde deve essere più alto di quello del rosso.' : f.kind === 'combo' && f.parts.length < 2 ? 'Scegli almeno due prodotti.' : '';
        if (err) return set({ fErr: err });
        const p = { id: f.id, nome: f.name.trim(), prezzo: this.num(f.price), categoria: f.cat, emoji: cur, tipo: f.kind, parti: f.kind === 'combo' ? f.parts : null, verde: f.hi === '' ? 20 : +f.hi, rosso: f.lo === '' ? 10 : +f.lo, nascosto: f.hidden };
        if (f.kind === 'fin' && (!f.id || f.qty !== f.qty0)) p.quantita = +f.qty; // se non l'hai toccata, valgono le vendite fatte intanto
        this.cambia('salva_prodotto', { p }, () => { set({ view: 'prodotti' }); this.say(f.id ? 'Modifiche salvate' : p.nome + ' ora è in cassa'); });
      },
      t: tabs, menu: [['dipendenti', 'Dipendenti', 'Crea o spegni gli accessi'], ['chiusura', 'Chiusura cassa', 'Controlla i contanti a fine giornata'], ['guida', 'Guida', 'Colori e pagine spiegati']].map(([k, t, d]) => ({ t, d, go: go(k) })),
      staff: s.staff.map((p) => ({ name: p.nome, d: !p.attivo ? 'Accesso spento' : p.ruolo === 'gestore' ? 'Gestore: vede tutto' : 'Può usare la cassa', on: p.attivo, vis: p.id === s.me.id ? 'hidden' : 'visible', pad: p.attivo ? '28px' : '4px', bg: p.attivo ? '#2c9f58' : '#6b6590',
        pw: () => set({ sheet: 'password', pwId: p.id, pw: '' }), tog: () => this.cambia('accendi_accesso', { p_id: p.id, p_attivo: !p.attivo }, () => this.say(p.nome + (p.attivo ? ': accesso spento' : ': accesso acceso'))) })),
      pwName: (s.staff.find((p) => p.id === s.pwId) || {}).nome || '', pw: s.pw, setPw: ev((v) => set({ pw: v })), savePw: () => this.fai(async () => { await accessi({ azione: 'password', id: s.pwId, password: s.pw }); set({ sheet: null, pw: '' }); this.say('Password cambiata'); }),
      ruoli: [['dipendente', 'Dipendente'], ['gestore', 'Gestore']].map(([k, t]) => chip(t, s.ruolo === k, () => set({ ruolo: k }))), ruoloT: s.ruolo === 'gestore' ? 'Vede tutto come Rocco: report, magazzino, prodotti e accessi.' : 'Vede solo la cassa.',
      nName: s.nName, nPass: s.nPass, setNName: ev((v) => set({ nName: v.slice(0, 16) })), setNPass: ev((v) => set({ nPass: v })),
      addStaff: () => { const n = s.nName.trim(); if (!n || !s.nPass) return this.say('Servono nome e password'); this.fai(async () => { const r = await accessi({ azione: 'crea', nome: n, password: s.nPass, ruolo: s.ruolo }); set({ nName: '', nPass: '', ruolo: 'dipendente' }); this.say('Creato. Nome utente: ' + r.utente); await this.caricaStaff(); }); },
      fondo: s.fondo, setFondo: ev((v) => set({ fondo: this.money(v) })), cont: s.cont, setCont: ev((v) => set({ cont: this.money(v) })), cCash: eur(Number(C.contanti)), cPos: eur(Number(C.pos)), cDal: !s.aperta ? '' : C.n === 0 ? 'Nessuna vendita dall\'ultima chiusura.' : C.fondo === null ? 'Conta tutte le vendite fatte finora.' : 'Conta le vendite dopo l\'ultima chiusura: ' + this.giorno(C.dal).toLowerCase() + ', ' + this.ora(C.dal) + '.', cExp: eur(exp),
      diff: s.cont === '' ? '0,00 €' : eur(diff), dT: s.cont === '' ? 'Scrivi quanti contanti hai contato' : okD ? 'I conti tornano' : diff < 0 ? 'Mancano in cassa' : 'Ci sono in più', dBg: s.cont === '' ? '#211b63' : okD ? '#35c46a' : '#ffc400', dFg: s.cont === '' ? '#ffffff' : '#151000', hasChi: s.chiusure.length > 0,
      chiusure: s.chiusure.map((c) => ({ t: this.giorno(c.creata_il).split(' ').slice(0, 2).join(' ') + ', ' + this.ora(c.creata_il), cash: eur(Number(c.contanti)), pos: eur(Number(c.pos)), ...scarto(c.contati - c.fondo - c.contanti) })),
      closeDay: () => { if (s.cont === '' || s.fondo === '') return this.say('Scrivi il fondo cassa e i contanti contati'); this.cambia('chiudi_cassa', { p_fondo: this.num(s.fondo), p_contati: this.num(s.cont) }, () => { set({ cont: '' }); this.say('Cassa chiusa e salvata'); }); },
      gCol: [{ n: 'Più di 20', t: 'Verde.', d: 'Scorta buona.', bg: '#35c46a', fg: '#04240f' }, { n: 'Da 11 a 20', t: 'Giallo.', d: 'Sta finendo.', bg: '#ffc400', fg: '#241a00' }, { n: '10 o meno', t: 'Rosso.', d: 'Da ricomprare subito.', bg: '#e0272f', fg: '#ffffff' }],
      gPag: [['Cassa', 'Tocca + sui prodotti, poi Totale, poi Contanti o POS.'], ['Report', 'Quanto ha venduto ognuno, per giorno e spettacolo. La giornata finisce alle 5 del mattino. Da qui annulli una vendita sbagliata.'], ['Magazzino', 'Quanti pezzi restano. Si aggiorna da solo a ogni vendita.'], ['Ricarica', 'Dentro Magazzino: aggiungi la merce comprata.'], ['Scarico', 'Tocca un prodotto per togliere pezzi rotti, scaduti, omaggi o presi dagli artisti.'], ['Prodotti', 'Aggiungi un prodotto, cambia prezzo o emoji, nascondilo o eliminalo.'], ['Dipendenti', 'In Altro: crea o spegni gli accessi, cambia una password.'], ['Chiusura cassa', 'In Altro: confronta i contanti veri con quelli attesi.']].map(([t, d]) => ({ t, d }))
    };
  }
}

const PADRE = { persona: 'report', carico: 'magazzino', nuovo: 'prodotti', dipendenti: 'altro', chiusura: 'altro', guida: 'altro' };

const app = new App();
app.disegna();
app.avvia();
setInterval(() => app.giro(), 8000);
document.addEventListener('visibilitychange', () => app.giro());
// tasto indietro di Android: torna alla schermata prima invece di chiudere l'app
history.pushState(1, '');
addEventListener('popstate', () => { if (app.indietro()) history.pushState(1, ''); else history.back(); });
