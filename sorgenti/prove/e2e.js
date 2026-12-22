const {chromium}=require(require('child_process').execSync('npm root -g').toString().trim()+'/playwright');
const {execSync}=require('child_process');
const sql=q=>execSync(`psql -h 127.0.0.1 -p 5599 -U postgres -d bar -Atc "${q}"`).toString().trim();
let bad=0;const ok=(n,c,x='')=>{console.log((c?'PASS ':'FAIL ')+n,c?'':x);if(!c)bad++};
(async()=>{const b=await chromium.launch({channel:'chrome'}).catch(()=>chromium.launch());
const mk=async()=>{const c=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:1.5,locale:'it-IT',timezoneId:'Europe/Rome',hasTouch:true,isMobile:true});const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>ok('nessun errore pagina',false,e.stack));p.on('console',m=>m.type()=='error'&&!/ERR_|status of/.test(m.text())&&console.log('console',m.text()));return p};
const B=(p,n,x=true)=>p.getByRole('button',{name:n,exact:x});let shots=0;const shot=(p,n)=>p.screenshot({path:`/tmp/t/${n}.png`});
const p=await mk();await p.goto('http://localhost:8080/');
try{
await B(p,'Crea ed entra').waitFor();await shot(p,'01primo');
await p.getByLabel('Nome utente').fill('Rocco');await p.getByLabel('Password',{exact:true}).fill('prova1');await B(p,'Crea ed entra').click();
await p.getByRole('heading',{name:'Cassa'}).waitFor();ok('primo accesso',true);await shot(p,'02cassa');
ok('7 prodotti',await p.getByRole('button',{name:/^Aggiungi /}).count()==7);
// dipendente
await B(p,'Altro').click();await p.getByRole('button',{name:/^Dipendenti/}).click();
await p.getByLabel('Nome',{exact:true}).fill('Nicolò B');await p.getByLabel('Password, almeno').fill('marco1');await B(p,'Crea accesso').click();
await p.getByText('Nome utente: nicolob').waitFor();ok('accesso creato',true);await shot(p,'03dip');
const q=await mk();await q.goto('http://localhost:8080/');await q.getByLabel('Nome utente').fill('Nicolò B');await q.getByLabel('Password',{exact:true}).fill('sbagliata');await B(q,'Entra').click();await q.getByText('sbagliati').waitFor();ok('password errata rifiutata',true);await shot(q,'04login');
await q.getByLabel('Password',{exact:true}).fill('marco1');await q.keyboard.press('Enter');await q.getByRole('heading',{name:'Cassa'}).waitFor();
ok('dipendente senza menu',await q.locator('nav').count()==0);
const priv=await q.evaluate(async()=>{const o={};for(const t of ['vendite','movimenti','chiusure','spettacoli','righe'])o[t]=(await db.from(t).select('*')).data?.length;o.prof=(await db.from('profili').select('*')).data.length;o.rep=(await db.rpc('report',{p_da:'2026-01-01',p_a:'2027-01-01'})).error?.message;o.upd=(await db.from('prodotti').update({prezzo:0.01}).neq('nome','')).error?.code;o.ins=(await db.from('profili').update({ruolo:'gestore'}).neq('nome','')).error?.code;o.fn=(await db.functions.invoke('accessi',{body:{azione:'crea',nome:'X',password:'xxxxxx',ruolo:'gestore'}})).data;o.cons=(await db.rpc('salva_prodotto',{p:{tipo:'inf'}})).error?.message;return o});
ok('dipendente bloccato',priv.vendite===0&&priv.prof===1&&/gestore/.test(priv.rep)&&priv.upd=='42501'&&priv.ins=='42501'&&/gestore/.test(priv.fn.errore)&&/gestore/.test(priv.cons),JSON.stringify(priv));
// vendita contanti
await B(q,'Aggiungi Coca').click();await B(q,'Aggiungi Coca').click();await B(q,'Aggiungi Popcorn').click();await shot(q,'05ordine');
await q.getByRole('button',{name:/^Totale/}).click();await shot(q,'06totale');await B(q,'Contanti').click();await B(q,'10 €').click();await shot(q,'07resto');
ok('resto 3',await q.getByText('3,00 €',{exact:true}).count()>0);await B(q,'Pagato in contanti').click();await q.getByText('Pagato 7,00 €').waitFor();await q.waitForTimeout(400);await shot(q,'08pagato');
ok('coca 22',sql("select quantita from prodotti where nome='Coca'")=='22');
await q.locator('section button').last().click();
// rete assente poi torna, con risposta persa
let mode='drop';await q.route('**/rpc/registra_vendita',async r=>{if(mode=='drop'){await r.fetch();return r.abort()}return r.continue()});
await B(q,'Aggiungi Fanta').click();await q.getByRole('button',{name:/^Totale/}).click();await B(q,'POS').click();await q.getByText('Internet non risponde').waitFor();await q.waitForTimeout(300);await shot(q,'09attesa');
await q.reload();await q.waitForTimeout(500);mode='ok';await q.getByText('Pagato 2,00 €').waitFor({timeout:15000});
ok('vendita non doppia',sql("select count(*)||' '||(select quantita from prodotti where nome='Fanta') from vendite")=='2 23',sql("select count(*) from vendite"));
await q.locator('section button').last().click();
// report
await B(p,'Report').click();await p.getByText('9,00 €').first().waitFor();
await B(p,'Aggiungi uno spettacolo').click();await p.getByLabel('Ora di inizio').fill('17:00');await shot(p,'10show');await B(p,'Aggiungi').click();await p.getByText('Spettacolo aggiunto').waitFor();await p.waitForTimeout(400);await shot(p,'11report');
ok('spettacolo totale',await p.getByText(/ore 17:00/).locator('..').innerText().then(t=>t.includes('9,00')));
await p.getByRole('button',{name:/^Nicolò B/}).click();await shot(p,'12persona');await B(p,'Indietro').click();
await p.locator('button',{hasText:/^Annulla$/}).last().click();await B(p,'Annulla la vendita').click();await p.getByText('Vendita annullata').waitFor();
ok('annullo rimette coca 24',sql("select quantita from prodotti where nome='Coca'")=='24');
await B(p,'7 giorni').click();await p.getByText('Per giorno').waitFor();await p.waitForTimeout(400);await shot(p,'13sette');
// magazzino
await B(p,'Magazzino').click();await shot(p,'14mag');await p.getByRole('button',{name:/^Coca Sco/}).click();await B(p,'Scarico').click();await B(p,'Aggiungi pezzi').click();await B(p,'Omaggio').click();await shot(p,'15scarico');await B(p,'Togli dal magazzino').click();await p.getByText('−2, omaggio').waitFor();
await B(p,'Ricarica il magazzino').click();await p.getByLabel('Pezzi di Fanta').fill('10');await B(p,'Aggiungi 6 Coca').click();await shot(p,'16carico');await B(p,'Aggiungi 16 pezzi').click();await p.getByText('16 pezzi aggiunti').waitFor();
ok('scorte 28/33',sql("select string_agg(quantita::text,' ' order by nome) from prodotti where nome in ('Coca','Fanta')")=='28 33');
await p.getByRole('button',{name:/^Fanta/}).click();await B(p,'Soglie').click();await p.getByLabel('Verde sopra').fill('40');await B(p,'Salva').click();await p.getByText('Colori aggiornati').waitFor();ok('soglia',sql("select verde from prodotti where nome='Fanta'")=='40');
// prodotti
await B(p,'Prodotti').click();await shot(p,'17prod');await B(p,'Aggiungi un prodotto').click();await p.getByLabel('Nome, come').fill('Patatine');await p.getByLabel('Prezzo').fill('1,50');await p.getByLabel('Quantità').fill('3');await shot(p,'18nuovo');await B(p,'Aggiungi alla cassa').click();await p.getByText('Patatine ora è in cassa').waitFor();
await B(p,'Aggiungi un prodotto').click();await p.getByLabel('Nome, come').fill('Menu film');await p.getByLabel('Prezzo').fill('4');await p.getByRole('button',{name:/^Combo/}).last().click();await B(p,'Popcorn').click();await B(p,'Patatine').click();await B(p,'Aggiungi alla cassa').click();await p.getByText('Menu film ora').waitFor();
await B(q,'Aggiungi Menu film').waitFor({timeout:12000});ok('appare sull altro telefono',true);
await B(q,'Aggiungi Menu film').click();await B(q,'Aggiungi Menu film').click();await B(q,'Aggiungi Patatine').click();ok('combo e singolo condividono scorta',await B(q,'Aggiungi Patatine').count()==0&&await B(q,'Aggiungi Menu film').count()==0);
// Rocco modifica prezzo mentre q ha il carrello aperto
await B(p,'Modifica Patatine').click();await p.getByLabel('Prezzo').fill('2');await B(p,'Cambia emoji').click();await shot(p,'19emoji');await B(p,'Emoji 2').click();await B(p,'Salva le modifiche').click();await p.getByText('Modifiche salvate').waitFor();
await q.getByRole('button',{name:/^Totale/}).click();await B(q,'POS').click();await q.waitForTimeout(1500);
const tx=await q.locator('#app').innerText();console.log('prezzo cambiato ->',/prezzo è cambiato/.test(tx)?'avviso':'totale aggiornato');if(!/Pagato 10,00/.test(tx)){await q.getByRole('button',{name:/^Totale/}).click();await B(q,'POS').click();await q.getByText('Pagato 10,00').waitFor()}
ok('patatine 0',sql("select quantita from prodotti where nome='Patatine'")=='0');await q.locator('section button').last().click();await shot(q,'20esaurito');
await B(p,'Modifica Patatine').click();await B(p,'Elimina prodotto').click();await p.getByText('fa parte di: Menu film').waitFor();await shot(p,'21nodel');await B(p,'Lascia il prodotto').click();await B(p,'Indietro').click();
await B(p,'Modifica Menu film').click();await B(p,'Elimina prodotto').click();await B(p,'Sì, elimina').click();await p.getByText('Eliminato: Menu film').waitFor();
await q.getByText('Menu film').waitFor({state:'detached',timeout:12000}).catch(()=>{});ok('sparito dalla cassa',!(await q.locator('#app').innerText()).includes('Menu film'));
await B(p,'Report').click();await p.waitForTimeout(500);ok('storico resta',(await p.locator('#app').innerText()).includes('Menu film'));
// chiusura
await B(p,'Altro').click();await p.getByRole('button',{name:/^Chiusura/}).click();await p.waitForTimeout(500);await p.getByLabel('Fondo cassa').fill('1.050,00');await p.getByLabel('Contanti contati').fill('1040');await shot(p,'22chius');await B(p,'Chiudi la cassa').click();await p.getByText('Mancano 10,00 €').waitFor();await shot(p,'23chiusa');ok('chiusura',sql("select fondo||' '||contanti||' '||pos||' '||contati from chiusure")=='1050.00 0.00 12.00 1040.00',sql('select * from chiusure'));
await p.goBack();await p.getByRole('heading',{name:'Altro'}).waitFor();ok('tasto indietro',true);
await p.getByRole('button',{name:/^Guida/}).click();await shot(p,'24guida');await B(p,'Indietro').click();
// password e spegnimento
await p.getByRole('button',{name:/^Dipendenti/}).click();await B(p,'Cambia la password di Nicolò B').click();await p.getByLabel('Nuova password').fill('nuova99');await shot(p,'25pw');await B(p,'Salva la password').click();await p.getByText('Password cambiata').waitFor();
await p.getByRole('switch',{name:'Accesso di Nicolò B'}).click();await p.getByText('B: accesso spento').waitFor();await q.getByText('Accesso spento. Chiedi').waitFor({timeout:12000});ok('dipendente cacciato',true);
await q.getByLabel('Nome utente').fill('nicolob');await q.getByLabel('Password',{exact:true}).fill('nuova99');await B(q,'Entra').click();await q.getByText('Accesso spento. Chiedi').waitFor();ok('spento non rientra (password nuova valida)',true);
await B(p,'Altro').click();await B(p,'Esci').click();await B(p,'Entra').waitFor();ok('logout',true);
}catch(e){bad++;console.log('STOP',e.message.slice(0,500));await shot(p,'errP')}
console.log('falliti',bad);await b.close()})();
