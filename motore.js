// Mostra le schermate scritte in <template>: {{valore}}, <sc-if>, <sc-for>. Aggiorna solo quello che cambia.
const Motore = (() => {
  const leggi = (via, dati) => via.split('.').reduce((o, k) => (o == null ? o : o[k]), dati);
  const testo = (t, dati) => t.replace(/\{\{([\w.$]+)\}\}/g, (_, v) => leggi(v, dati) ?? '');
  const valore = (t, dati) => { const m = /^\{\{([\w.$]+)\}\}$/.exec(t); return m ? leggi(m[1], dati) : testo(t, dati); };

  function crea(nodi, dati, out = []) {
    for (const n of nodi) {
      if (n.nodeType === 3) { if (n.data.trim()) out.push({ t: testo(n.data, dati) }); continue; }
      if (n.nodeType !== 1) continue;
      if (n.localName === 'sc-if') {
        // segnaposto: le schermate vicine non si scambiano i campi
        if (valore(n.getAttribute('value'), dati)) out.push({ tag: 'sc-if', figli: crea(n.childNodes, dati) }); else out.push({ vuoto: true });
        continue;
      }
      if (n.localName === 'sc-for') {
        const lista = valore(n.getAttribute('list'), dati) || [], nome = n.getAttribute('as');
        out.push({ tag: 'sc-for', figli: lista.flatMap((x, i) => crea(n.childNodes, Object.assign(Object.create(dati), { [nome]: x, $index: i }))) });
        continue;
      }
      const v = { tag: n.localName, ns: n.namespaceURI, attr: {}, su: {}, figli: crea(n.childNodes, dati) };
      for (const a of n.attributes) {
        if (a.name.startsWith('on')) v.su[a.name === 'onchange' ? 'input' : a.name.slice(2)] = valore(a.value, dati);
        else v.attr[a.name] = valore(a.value, dati);
      }
      out.push(v);
    }
    return out;
  }

  function nuovo(v) {
    if (v.vuoto) return document.createComment('');
    if (v.t !== undefined) return document.createTextNode(v.t);
    const e = v.ns ? document.createElementNS(v.ns, v.tag) : document.createElement(v.tag);
    if (v.tag.startsWith('sc-')) e.style.display = 'contents';
    e._su = {};
    aggiorna(e, v);
    return e;
  }

  function aggiorna(e, v) {
    if (v.vuoto) return;
    if (v.t !== undefined) { if (e.data !== v.t) e.data = v.t; return; }
    for (const [k, x] of Object.entries(v.attr || {})) {
      if (k === 'value' && v.tag === 'input') continue;
      if (k === 'disabled') { e.disabled = !!x; continue; }
      if (e.getAttribute(k) !== String(x)) e.setAttribute(k, x);
    }
    for (const [k, f] of Object.entries(v.su || {})) {
      if (!(k in e._su)) e.addEventListener(k, (ev) => e._su[k] && e._su[k](ev));
      e._su[k] = f;
    }
    figli(e, v.figli);
    if (v.tag === 'input' && e.value !== String(v.attr.value ?? '')) e.value = v.attr.value ?? '';
  }

  const uguale = (e, v) => (v.vuoto ? e.nodeType === 8 : v.t !== undefined ? e.nodeType === 3 : e.nodeType === 1 && e.localName === v.tag);
  function figli(e, nuovi) {
    nuovi.forEach((v, i) => {
      const ora = e.childNodes[i];
      if (!ora) e.appendChild(nuovo(v));
      else if (uguale(ora, v)) aggiorna(ora, v);
      else e.replaceChild(nuovo(v), ora);
    });
    while (e.childNodes.length > nuovi.length) e.lastChild.remove();
  }

  return (radice, template, dati) => figli(radice, crea(template.content.childNodes, dati));
})();
