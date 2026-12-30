import * as store from './store.js';
import { calcola, commissioneDi, creaPdf, creaExcel, creaCsv, CAT_COMMISSIONI } from './report.js';
import { avviaAggiornamenti, ricaricaSeVecchia } from './aggiorna.js';
import * as turni from './turni.js';
import * as man from './manutenzione.js';
import { parseImporto, parseQuantita } from './importi.js';

/* ---------- Costanti ---------- */
const CAT_INCASSI = [
  'Corse (strada / posteggio)', 'Radiotaxi', 'App (FreeNow, Uber, itTaxi…)',
  'Convenzioni / aziende', 'Transfer / lunga percorrenza', 'Mance', 'Altro',
];
const CAT_SPESE = [
  'Carburante / ricarica', 'Manutenzione e tagliandi', 'Pneumatici', 'Assicurazione', 'Bollo',
  'Lavaggio', 'Pedaggi e parcheggi', 'Radiotaxi / cooperativa', 'Commissioni app e POS',
  'Rata / leasing auto', 'Contributi INPS', 'Tasse e imposte', 'Commercialista',
  'Telefono e internet', 'Multe', 'Altro',
];
// Tipi di pagamento: le spese usano solo quelli di base. Quelli degli incassi sono i predefiniti:
// ogni account può cambiarli in Altro > Tipi di pagamento (vedi metodiIncasso).
const METODI_SPESE = ['Contanti', 'POS / carta', 'Bonifico'];
const METODI_INCASSI = ['Contanti', 'POS / carta', 'itTaxi', 'Voucher', 'Uber', 'Freenow', 'Bolt', 'Bonifico'];

// Account di sviluppo: vedono i comandi per caricare e cancellare dati finti.
// Devono comparire anche nella lista di firestore.rules.
const UID_SVILUPPO = ['kUV38OAl97fKsX176zpc78RkFI93'];
// Account che gestisce gli utenti autorizzati: lo stesso di proprietario() in firestore.rules.
const UID_PROPRIETARIO = 'pO1lxTf0hIgxfIJGfZEPRisbcJk1';
const TIPI_SCADENZA = [
  'Assicurazione RC', 'Bollo auto', 'Revisione', 'Verifica tassametro', 'Tagliando',
  'Rinnovo patente / KB', 'Rata auto', 'Contributi INPS', 'F24 / tasse', 'Quota radiotaxi',
];
// Veicolo: spese che riguardano l'auto, e quelle in cui ha senso annotare i km del contachilometri.
const CAT_CARBURANTE = 'Carburante / ricarica';
const CAT_VEICOLO = [CAT_CARBURANTE, 'Manutenzione e tagliandi', 'Pneumatici', 'Assicurazione', 'Bollo', 'Lavaggio', 'Rata / leasing auto'];
const CAT_INTERVENTI = ['Manutenzione e tagliandi', 'Pneumatici'];
const ALIMENTAZIONI = ['Benzina', 'Diesel', 'GPL', 'Metano', 'Ibrida', 'Elettrica'];
const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const PASSO_MESI = { mensile: 1, trimestrale: 3, semestrale: 6, annuale: 12 };

/* ---------- Utilità ---------- */
const $ = (s, r = document) => r.querySelector(s);
const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const fmt = (n) => eur.format(n || 0);
const num = (n, dec = 0) => (n || 0).toLocaleString('it-IT', { maximumFractionDigits: dec, useGrouping: 'always' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const oggi = () => ymd(new Date());
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const giornoLungo = (s) => parseYmd(s).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const dataBreve = (s) => parseYmd(s).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
const somma = (l) => l.reduce((t, m) => t + (m.importo || 0), 0);
const opzioni = (l, sel) => l.map((v) => `<option${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');

function aggiungiMesi(s, n) {
  const d = parseYmd(s);
  const primo = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const ultimo = new Date(primo.getFullYear(), primo.getMonth() + 1, 0).getDate();
  primo.setDate(Math.min(d.getDate(), ultimo));
  return ymd(primo);
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('visibile');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('visibile'), 2600);
}
let uscita = false; // uscita dall'account già in corso: ogni ascolto rifiutato chiama errore()
const errore = (e) => {
  console.error(e);
  if (e?.code === 'permission-denied' && !state.user?.local) {
    // Le regole di Firestore ammettono solo gli account autorizzati.
    state.msgLogin = `L'account ${state.user?.email || ''} non è autorizzato a usare l'app. UID: ${state.user?.uid}`;
    // Chi entra con email e password deve confermare l'indirizzo prima che l'autorizzazione valga.
    const { user } = state;
    if (user && !user.verificata && !uscita) {
      uscita = true;
      store.inviaVerifica()
        .then(() => { state.msgLogin = `Ti abbiamo inviato una email a ${user.email}: apri il link per confermare l'indirizzo e poi accedi di nuovo. Se non basta, l'account non è ancora autorizzato (UID: ${user.uid}).`; })
        .catch(console.error)
        .finally(() => store.signOut().finally(() => { uscita = false; }));
    } else if (!uscita) store.signOut();
    return;
  }
  toast('Errore: ' + (e?.message || e));
};

// Errori sull'elenco degli utenti autorizzati: di solito mancano le regole aggiornate.
const erroreUtenti = (e) => {
  console.error(e);
  if (e?.code === 'permission-denied') { state.utentiErr = true; render(); } else toast('Errore: ' + (e?.message || e));
};
// Errori sulle proposte di cambio turno: non fanno uscire dall'account (può essere una proposta già presa da un altro).
const erroreCambi = (e) => {
  console.error(e);
  toast(e?.code === 'permission-denied' ? 'Operazione non riuscita: la proposta non è più disponibile' : 'Errore: ' + (e?.message || e));
};

function scarica(nome, contenuto, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenuto], { type: tipo }));
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const ICONE = {
  riepilogo: 'M4 20V10M10 20V4M16 20v-7M2 20h20',
  movimenti: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  scadenze: 'M7 3v4M17 3v4M3 10h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  report: 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h6M9 17h6',
  altro: 'M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M14 4v4M6 10v4M16 16v4',
  turni: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  veicolo: 'M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11M3 17v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4M3 17h18M6 17v2M18 17v2M7 14h.01M17 14h.01',
};
const icona = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONE[n]}"/></svg>`;

/* ---------- Stato ---------- */
const adesso = new Date();
const state = {
  pronto: false, user: null, tab: 'riepilogo',
  anno: adesso.getFullYear(), mese: adesso.getMonth(),
  // Riepilogo: periodo mostrato (giorno, mese, trimestre, anno) e giorno scelto.
  vista: 'giorno', giorno: oggi(),
  // Report: periodo mostrato ed esportato.
  vistaReport: 'anno',
  // Movimenti: sezione aperta (elenco o report).
  sezMov: 'elenco',
  // Veicolo: modulo dei dati aperto.
  veicoloAperto: false,
  // Report: tipo di pagamento di cui è aperto il dettaglio delle commissioni.
  dettaglioComm: '',
  // Altro: tipo di pagamento aperto in modifica, con i valori non ancora salvati.
  bozzaMetodo: null,
  // Turni: giorno scelto nel calendario (vuoto = oggi) e regola aperta.
  giornoTurni: '', regolaAperta: -1, condividi: '',
  // Turni: modulo aperto ('cambio' = proposta ai colleghi, 'scambio' = scambio già concordato, '' = nessuno).
  moduloTurni: '',
  // Registro di manutenzione: tutti gli anni; filtro per lavoro ed elenco completo o solo gli ultimi.
  interventi: [], filtroLavoro: '', registroTutto: false,
  // Email autorizzate (solo per il proprietario); utentiErr: le regole di Firestore non le prevedono ancora.
  utenti: [], utentiErr: false,
  mov: [], scad: [], imp: {}, cambi: [], cambiErr: false, filtro: 'tutti', filtroMetodo: '', msgLogin: '',
};
let unsubMov = null;
let unsubAltri = [];

function ascoltaMov() {
  unsubMov?.();
  unsubMov = store.subscribe('movimenti', { from: `${state.anno}-01-01`, to: `${state.anno}-12-31` },
    (l) => { state.mov = l; render(); }, errore);
}

function ascoltaTutto() {
  ascoltaMov();
  unsubAltri = [
    store.subscribe('scadenze', null, (l) => { state.scad = l; render(); }, errore),
    store.subscribe('interventi', null, (l) => { state.interventi = l; render(); }, errore),
    store.subscribe('impostazioni', null, (l) => { state.imp = l.find((x) => x.id === 'main') || {}; render(); }, errore),
    // Proposte di cambio turno in comune tra gli account, dalla settimana scorsa in poi (serve per il T5 dopo la notte).
    // Se le regole di Firestore non le prevedono ancora, il resto dell'app continua a funzionare.
    store.comune.subscribe('cambi', { campo: 'sabato', valore: turni.piuGiorni(turni.sabatoDi(oggi()), -7) },
      (l) => { state.cambi = l; state.cambiErr = false; render(); },
      (e) => { console.error(e); state.cambi = []; state.cambiErr = true; render(); }),
  ];
  if (proprietario()) unsubAltri.push(store.comune.subscribe('autorizzati', null, (l) => { state.utenti = l; state.utentiErr = false; render(); }, erroreUtenti));
}

function smettiDiAscoltare() {
  unsubMov?.(); unsubMov = null;
  unsubAltri.forEach((u) => u());
  unsubAltri = [];
  state.utenti = []; state.utentiErr = false;
  state.mov = []; state.scad = []; state.interventi = []; state.filtroLavoro = ''; state.registroTutto = false; state.imp = {}; state.cambi = []; state.cambiErr = false;
}

/* ---------- Calcoli ---------- */
const prefMese = () => `${state.anno}-${pad(state.mese + 1)}`;
// Costi fissi dei tipi di pagamento: a corsa (si sommano alla commissione) oppure periodici.
const OGNI = { corsa: 'a corsa', mese: 'al mese', trimestre: 'al trimestre', anno: "all'anno" };
const PASSO_FISSO = { mese: 1, trimestre: 3, anno: 12 };
// Costi fissi di un tipo di pagamento: sempre un elenco (le prime versioni ne salvavano uno solo).
function fissiDi(nome) {
  const f = state.imp.fissi?.[nome];
  return (Array.isArray(f) ? f : f ? [f] : []).filter((c) => c?.importo > 0 && OGNI[c.ogni]);
}
// Totale dei fissi a corsa per tipo di pagamento, nella forma usata dai calcoli del report.
function fissiPerCorsa() {
  const out = {};
  Object.keys(state.imp.fissi || {}).forEach((nome) => {
    const importo = fissiDi(nome).filter((c) => c.ogni === 'corsa').reduce((t, c) => t + c.importo, 0);
    if (importo) out[nome] = { importo, ogni: 'corsa' };
  });
  return out;
}
// Costi periodici (al mese, al trimestre, all'anno): una spesa calcolata alla data di inizio e poi a ogni
// ricorrenza, nello stesso giorno del mese. Mai nel futuro.
function fissiPeriodici(anno) {
  const out = [];
  Object.keys(state.imp.fissi || {}).forEach((nome) => fissiDi(nome).forEach((c) => {
    const passo = PASSO_FISSO[c.ogni];
    if (!passo) return;
    const [a0, m0, g0] = (c.dal || `${anno}-01-01`).split('-').map(Number);
    for (let k = Math.max(0, Math.ceil(((anno - a0) * 12 - (m0 - 1)) / passo)); ; k++) {
      const mesi = m0 - 1 + k * passo, a = a0 + Math.floor(mesi / 12), m = mesi % 12;
      if (a !== anno) break;
      // Il 31 nei mesi più corti diventa l'ultimo giorno del mese.
      const data = `${a}-${pad(m + 1)}-${pad(Math.min(g0, new Date(a, m + 1, 0).getDate()))}`;
      if (data > oggi()) break;
      out.push({ calcolata: true, tipo: 'spesa', data, importo: c.importo, categoria: CAT_COMMISSIONI, metodo: nome, note: `${c.nome ? c.nome + ', ' : ''}costo fisso ${OGNI[c.ogni]}`, creato: -2 });
    }
  }));
  return out;
}
// Tutti i movimenti dell'anno caricato: quelli registrati più i costi fissi periodici.
const movimenti = () => [...state.mov, ...fissiPeriodici(state.anno)];
const movMese = () => movimenti().filter((m) => m.data.startsWith(prefMese()));
const trimestre = () => Math.floor(state.mese / 3);
// Tipi di pagamento degli incassi: quelli scelti dall'account, altrimenti i predefiniti.
const metodiIncasso = () => (state.imp.metodi?.length ? state.imp.metodi : METODI_INCASSI);
const meseDi = (m) => Number(m.data.slice(5, 7)) - 1;

// Movimenti del periodo scelto nel riepilogo.
function movPeriodo(vista = state.vista) {
  if (vista === 'giorno') return movimenti().filter((m) => m.data === state.giorno);
  if (vista === 'trimestre') return movimenti().filter((m) => Math.floor(meseDi(m) / 3) === trimestre());
  if (vista === 'anno') return movimenti();
  return movMese();
}

// Periodo usato dalla scheda aperta: quello scelto nel riepilogo o nel report, il mese altrove.
// Il report sta dentro la scheda Movimenti, accanto all'elenco.
const inReport = () => state.tab === 'movimenti' && state.sezMov === 'report';
const vistaCorrente = () => (state.tab === 'veicolo' ? 'anno' : inReport() ? state.vistaReport : state.tab === 'riepilogo' ? state.vista : 'mese');

// Tiene il giorno scelto dentro il mese mostrato: oggi se possibile, altrimenti il primo del mese.
function allineaGiorno() {
  if (state.giorno.startsWith(prefMese())) return;
  state.giorno = oggi().startsWith(prefMese()) ? oggi() : `${prefMese()}-01`;
}

// Sposta la vista su un anno e un mese, ricaricando i movimenti se cambia l'anno.
function vaiA(anno, mese) {
  const d = new Date(anno, mese, 1);
  state.mese = d.getMonth();
  if (d.getFullYear() !== state.anno) { state.anno = d.getFullYear(); ascoltaMov(); }
}

/* ---------- Turni ---------- */
// Il profilo dei turni con gli scambi settimanali (salvati a parte, in impostazioni.scambi).
// Quelli concordati nell'app con un collega (proposte accettate) vengono prima di quelli segnati a mano.
const scambiMiei = () => (Array.isArray(state.imp.scambi) ? state.imp.scambi : []);
const scambi = () => [...turni.scambiDaCambi(state.cambi, state.user?.uid), ...scambiMiei()];
const nomeMio = () => (state.imp.nome || state.user?.name || '').trim();
const chi = (nome, licenza, mu) => `${nome ? esc(nome) : 'Collega'}${licenza ? ` (licenza ${mu ? 'MU ' : ''}${licenza})` : ''}`;
const profiloTurno = () => (state.imp.turno ? { ...state.imp.turno, scambi: scambi() } : null);
const etichettaSett = (sab) => `${giornoBreve(sab)} – ${giornoBreve(turni.piuGiorni(sab, 6))}`;
const giornoBreve = (s) => parseYmd(s).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
// Giorno scelto nel calendario della scheda Turni, sempre dentro il periodo del prospetto.
function giornoTurni() {
  const g = state.giornoTurni || oggi();
  return g < turni.INIZIO ? turni.INIZIO : g > turni.FINE ? turni.FINE : g;
}
// La sua settimana (sabato-venerdì): è quella a cui si riferiscono cambi e scambi di turno.
const settimanaTurni = () => turni.sabatoDi(giornoTurni());
// Testi di un evento dei turni (riposo, cambio turno, inizio della turnazione).
function testoEvento(e) {
  if (e.tipo === 'riposo') return {
    quando: e.dal, titolo: 'Riposo: licenza non in servizio',
    info: e.dal === e.al ? giornoBreve(e.dal) : `da ${giornoBreve(e.dal)} a ${giornoBreve(e.al)}`,
  };
  return {
    quando: e.data, titolo: `${e.tipo === 'inizio' ? 'Nuova turnazione' : e.turno.scambio ? 'Scambio di turno' : 'Cambio turno'}: ${e.turno.nome} (T${e.turno.turno})`,
    info: `${giornoBreve(e.data)} · ${e.turno.orario}`,
  };
}
function rigaEvento(e) {
  const t = testoEvento(e), g = giorniA(t.quando);
  return `<li class="scad">
    <button class="scad-corpo" data-a="tab" data-t="turni" data-g="${t.quando}">
      <span class="scad-titolo">${t.titolo}</span>
      <span class="scad-info">${t.info}</span>
    </button>
    <span class="badge${g <= 7 ? ' ambra' : ''}">${g < 0 ? 'In corso' : g === 0 ? 'Oggi' : `Tra ${g} g`}</span>
  </li>`;
}
// Promemoria dai turni per le scadenze: riposi e cambi turno che iniziano entro 7 giorni (o già in corso).
const promemoriaTurni = () => turni.eventi(profiloTurno(), oggi(), 8).filter((e) => giorniA(e.dal || e.data) <= 7);

// Scadenza del proprio turno (esenzione, turno fisso…): ultimo giorno in cui vale, facoltativa ('' = nessuna).
const scadeTurno = () => (state.imp.turno?.tipo && state.imp.turno.scade) || '';
function rigaScadTurno() {
  const data = scadeTurno();
  return `<li class="scad">
    <button class="scad-corpo" data-a="tab" data-t="altro">
      <span class="scad-titolo">Scadenza del mio turno</span>
      <span class="scad-info">${dataBreve(data)} · ${esc(turni.TIPI.find(([id]) => id === state.imp.turno.tipo)?.[1] || '')}${turni.tornaAlGruppo(state.imp.turno) ? ` · poi turni del gruppo ${pad(state.imp.turno.gruppo)}` : ''}</span>
    </button>
    ${badgeScadenza({ data })}
  </li>`;
}
// Avviso per i giorni dopo la scadenza: si torna ai turni del gruppo; se il gruppo manca il turno resta quello impostato.
const notaScadTurno = (data) => (!scadeTurno() || data <= scadeTurno() ? ''
  : turni.tornaAlGruppo(state.imp.turno)
    ? `<p class="nota"><b>Dal ${dataBreve(turni.piuGiorni(scadeTurno(), 1))} torni ai turni del gruppo ${pad(state.imp.turno.gruppo)}.</b> Se hai rinnovato, aggiorna la data in <b>Altro → Il mio turno</b>.</p>`
    : `<p class="nota"><b>Turno valido fino al ${dataBreve(scadeTurno())}:</b> quello mostrato potrebbe non valere più. Aggiornalo in <b>Altro → Il mio turno</b>${state.imp.turno.tipo === 'ordinario' ? '' : ' indicando il gruppo a cui torni'}.</p>`);

// Riquadro del turno di un giorno, per la schermata principale.
function cardTurno(data) {
  const p = profiloTurno();
  if (!turni.profiloCompleto(p)) return '';
  const t = turni.turnoDel(data, p);
  const testa = `<h2><span>${data === oggi() ? 'Turno di oggi' : `Turno di ${giornoBreve(data)}`}</span><button class="btn mini" data-a="tab" data-t="turni" data-g="${data}">Calendario</button></h2>`;
  if (!t) return `<section class="card">${testa}<p class="nota">Il prospetto dei turni va dal ${dataBreve(turni.INIZIO)} al ${dataBreve(turni.FINE)}.</p></section>`;
  return `<section class="card">${testa}
      <p class="turno-grande${t.riposo ? ' rosso' : ''}">${t.riposo ? 'Riposo' : t.orario}</p>
      <p class="nota">${t.riposo ? `Licenza non in servizio (riduzione organico). Il tuo turno sarebbe T${t.turno} ${t.nome}, ${t.orario}.`
        : `Turno ${t.turno} · ${t.nome} · più 1 ora di flessibilità prima e dopo`}</p>
      ${notaScadTurno(data)}
      ${t.scambio ? `<p class="nota">Scambio di turno${t.scambio.licenza ? ` con la licenza ${t.scambio.licenza}` : ''}: in tabella avresti T${t.tabella} ${turni.NOME_TURNO[t.tabella]}.</p>` : ''}
      ${t.dopoNotte ? `<p class="nota">T5 perché la settimana scorsa hai fatto notte o seminotte in sostituzione (in tabella avresti T${t.tabella}).</p>` : ''}
      ${t.riduzione ? '<p class="nota">In questo giorno c\'è una riduzione organico: inserisci il numero di licenza in <b>Altro → Il mio turno</b> per sapere se riposi.</p>' : ''}
      ${t.nota ? `<p class="nota">${esc(t.nota)}</p>` : ''}
    </section>`;
}

// Scambi di turno settimanali con un collega: elenco di quelli in corso o futuri e modulo per aggiungerne.
function cardScambi(p, sabMostrato) {
  const questo = turni.sabatoDi(oggi());
  const lista = scambiMiei().filter((x) => x.sabato >= questo).sort((a, b) => a.sabato.localeCompare(b.sabato));
  const passati = scambiMiei().length - lista.length;
  // Settimane tra cui scegliere: da quella in corso alla fine del prospetto.
  const settimane = [];
  for (let s = questo < turni.INIZIO ? turni.INIZIO : questo; s <= turni.FINE; s = turni.piuGiorni(s, 7)) settimane.push(s);
  const scelta = settimane.includes(sabMostrato) ? sabMostrato : settimane[0];
  const senza = { ...p, scambi: [] };
  return `<section class="card">
      <h2>Scambi già concordati</h2>
      <p class="nota">Per uno scambio deciso a voce, con un collega che non usa l'app.</p>
      ${lista.length ? `<ul class="lista-scad">${lista.map((x) => {
        const mio = turni.turnoDel(x.sabato, senza);
        return `<li class="scad">
          <button class="scad-corpo" data-a="settimanaVai" data-s="${x.sabato}">
            <span class="scad-titolo">T${x.turno} ${turni.NOME_TURNO[x.turno]} invece di T${mio.tabella} ${turni.NOME_TURNO[mio.tabella]}</span>
            <span class="scad-info">${etichettaSett(x.sabato)}${x.licenza ? ` · con la licenza ${x.licenza}` : ''}${x.nota ? ` · ${esc(x.nota)}` : ''}</span>
          </button>
          <button class="btn mini pericolo" data-a="scambioTogli" data-s="${x.sabato}" aria-label="Elimina lo scambio del ${giornoBreve(x.sabato)}">✕</button>
        </li>`;
      }).join('')}</ul>` : '<p class="vuoto">Nessuno scambio in programma.</p>'}
      ${passati ? `<p class="nota">${passati} ${passati === 1 ? 'scambio passato' : 'scambi passati'} non ${passati === 1 ? 'mostrato' : 'mostrati'}.</p>` : ''}
      ${!settimane.length ? '' : state.moduloTurni !== 'scambio' ? '<button class="btn sopra" data-a="moduloTurni" data-m="scambio">Segna uno scambio</button>' : `<form id="formScambio" class="sotto">
        <div class="griglia-turno">
          <label class="campo largo">Settimana (da sabato a venerdì)
            <select name="sabato">${settimane.map((s) => `<option value="${s}"${s === scelta ? ' selected' : ''}>${etichettaSett(s)}</option>`).join('')}</select></label>
          <label class="campo">Gruppo del collega
            <select name="gruppo"><option value="">Non lo so</option>${Array.from({ length: 20 }, (_, i) => `<option value="${i + 1}">${pad(i + 1)}</option>`).join('')}</select></label>
          <label class="campo">Turno che farò
            <select name="turno"><option value="">Scegli</option>${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}">T${n} ${turni.NOME_TURNO[n]}</option>`).join('')}</select></label>
          <label class="campo">Licenza del collega <small>(facoltativa)</small>
            <input name="licenza" type="text" inputmode="numeric" placeholder="es. 3456"></label>
          <label class="campo">Note <small>(facoltative)</small>
            <input name="nota" type="text" maxlength="40" placeholder="es. Mario"></label>
        </div>
        <p class="nota" id="infoScambio">${infoScambio(p, scelta)}</p>
        <div class="bottoni">
          <button class="btn primario" type="submit">Aggiungi scambio</button>
          <button class="btn" type="button" data-a="moduloTurni" data-m="scambio">Annulla</button>
        </div>
      </form>
      <p class="nota sopra">Lo scambio dura 7 giorni, dal sabato al venerdì. Per i riposi vale sempre la tua licenza. Ricorda la fustella del turno che fai e di comunicare il cambio ad ADR.</p>`}
    </section>`;
}
// Cambi turno tra gli utenti dell'app: chi vuole propone la settimana che cede, un collega la accetta
// e lo scambio compare nel calendario di tutti e due.
function cardCambi(p, sabMostrato) {
  if (state.cambiErr) return `<section class="card"><h2>Cambi con i colleghi</h2>
    <p class="nota">Non disponibili su questo account: vanno pubblicate le regole di Firestore aggiornate.</p></section>`;
  const io = state.user?.uid, questo = turni.sabatoDi(oggi());
  const attuali = state.cambi.filter((c) => c.sabato >= questo).sort((a, b) => a.sabato.localeCompare(b.sabato));
  const miei = attuali.filter((c) => c.da === io || c.con === io);
  const fatti = miei.filter((c) => c.stato === 'accettata'), annullati = miei.filter((c) => c.stato === 'annullata');
  const mie = miei.filter((c) => c.stato === 'aperta');
  const altrui = attuali.filter((c) => c.stato === 'aperta' && c.da !== io);
  const tn = (n) => `T${n} ${turni.NOME_TURNO[n]}`;
  const riga = (titolo, info, tasto = '') => `<li class="scad"><span class="scad-corpo"><span class="scad-titolo">${titolo}</span><span class="scad-info">${info}</span></span>${tasto}</li>`;
  const settimane = [];
  for (let s = questo < turni.INIZIO ? turni.INIZIO : questo; s <= turni.FINE; s = turni.piuGiorni(s, 7)) settimane.push(s);
  const scelta = settimane.includes(sabMostrato) ? sabMostrato : settimane[0];
  const pronto = !!p.licenza;
  return `<section class="card">
      <h2>Cambi con i colleghi</h2>
      <p class="nota">Proponi una settimana a chi usa l'app: se un collega accetta, il cambio compare nel calendario di tutti e due.</p>
      ${fatti.length ? `<h3>Concordati</h3><ul class="lista-scad">${fatti.map((c) => {
        const mioDa = c.da === io;
        return riga(`Fai ${tn(mioDa ? c.conTurno : c.daTurno)}, cedi ${tn(mioDa ? c.daTurno : c.conTurno)}`,
          `${etichettaSett(c.sabato)} · con ${mioDa ? chi(c.conNome, c.conLicenza, c.conMu) : chi(c.daNome, c.daLicenza, c.daMu)}`,
          `<button class="btn mini pericolo" data-a="cambioAnnulla" data-id="${c.id}">Annulla</button>`);
      }).join('')}</ul>` : ''}
      ${annullati.length ? `<h3>Annullati</h3><ul class="lista-scad">${annullati.map((c) => riga(`Cambio annullato${c.annullataDa === io ? ' da te' : ' dal collega'}`,
          `${etichettaSett(c.sabato)} · con ${c.da === io ? chi(c.conNome, c.conLicenza, c.conMu) : chi(c.daNome, c.daLicenza, c.daMu)}`,
          c.da === io ? `<button class="btn mini pericolo" data-a="cambioTogli" data-id="${c.id}" aria-label="Rimuovi">✕</button>` : '')).join('')}</ul>` : ''}
      <h3>Proposte dei colleghi</h3>
      ${altrui.length ? `<ul class="lista-scad">${altrui.map((c) => {
        const no = turni.motivoNoCambio(c, p, io);
        return riga(`${chi(c.daNome, c.daLicenza, c.daMu)} cede ${tn(c.daTurno)}`,
          `${etichettaSett(c.sabato)} · cerca ${c.cerca ? tn(c.cerca) : 'un turno qualsiasi'}${c.nota ? ` · ${esc(c.nota)}` : ''}${no ? `<br>${esc(no)}` : ''}`,
          no ? '' : `<button class="btn mini primario" data-a="cambioAccetta" data-id="${c.id}">Accetta</button>`);
      }).join('')}</ul>` : '<p class="vuoto">Nessuna proposta dai colleghi.</p>'}
      ${mie.length ? `<h3>Le mie proposte in attesa</h3><ul class="lista-scad">${mie.map((c) => riga(`Cedo ${tn(c.daTurno)}`,
          `${etichettaSett(c.sabato)} · cerco ${c.cerca ? tn(c.cerca) : 'un turno qualsiasi'}${c.nota ? ` · ${esc(c.nota)}` : ''}`,
          `<button class="btn mini" data-a="cambioCondividi" data-id="${c.id}" aria-expanded="${state.condividi === c.id}">Condividi</button>
          <button class="btn mini pericolo" data-a="cambioTogli" data-id="${c.id}" aria-label="Ritira la proposta">✕</button>`)
          + (state.condividi === c.id ? `<li class="condividi">
            <a class="btn mini" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(testoCambio(c) + '\n' + indirizzoApp())}">WhatsApp</a>
            <a class="btn mini" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(indirizzoApp())}&text=${encodeURIComponent(testoCambio(c))}">Telegram</a>
            <button class="btn mini" data-a="cambioCopia" data-id="${c.id}">Copia testo</button>
            ${navigator.share ? `<button class="btn mini" data-a="cambioAltro" data-id="${c.id}">Altro…</button>` : ''}
          </li>` : '')).join('')}</ul>` : ''}
      ${!pronto ? '<p class="nota sopra">Per proporre o accettare un cambio inserisci il numero di licenza in <b>Altro → Il mio turno</b>.</p>'
        : !settimane.length ? '' : state.moduloTurni !== 'cambio' ? '<button class="btn sopra" data-a="moduloTurni" data-m="cambio">Proponi un cambio</button>' : `<form id="formCambio" class="sotto">
        <div class="griglia-turno">
          <label class="campo largo">Settimana che cedo (da sabato a venerdì)
            <select name="sabato">${settimane.map((s) => `<option value="${s}"${s === scelta ? ' selected' : ''}>${etichettaSett(s)}</option>`).join('')}</select></label>
          <label class="campo">Turno che cerco
            <select name="cerca"><option value="0">Qualsiasi</option>${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}">${tn(n)}</option>`).join('')}</select></label>
          <label class="campo">Il tuo nome
            <input name="nome" type="text" maxlength="30" required value="${esc(nomeMio())}" placeholder="lo vedono i colleghi"></label>
          <label class="campo largo">Note <small>(facoltative)</small>
            <input name="nota" type="text" maxlength="60" placeholder="es. mi serve la mattina libera"></label>
        </div>
        <p class="nota" id="infoCambio">${infoScambio(p, scelta)}</p>
        <div class="bottoni">
          <button class="btn primario" type="submit">Proponi il cambio</button>
          <button class="btn" type="button" data-a="moduloTurni" data-m="cambio">Annulla</button>
        </div>
      </form>
      <p class="nota sopra">I colleghi vedono la proposta con il tuo nome e il numero di licenza. Fustelle e comunicazione ad ADR restano a carico vostro.</p>`}
    </section>`;
}
// Calendario dei turni, un mese alla volta come nel Calendario dell'iPhone: il numero del giorno nel suo
// cerchio (pieno per oggi e per il giorno scelto) e sotto il turno. Un tocco su un giorno ne mostra il turno
// sotto la griglia. I mesi si cambiano con le frecce in alto o trascinando la griglia col dito: per questo
// accanto al mese mostrato ci sono già, fuori vista, quello prima e quello dopo (vedi scorriMese).
function grigliaMese(pref, p, sel) {
  if (!pref) return '<div class="cal-pagina"></div>';
  const [anno, mese] = pref.split('-').map(Number), giorni = new Date(anno, mese, 0).getDate(), adesso = oggi();
  const vuote = (new Date(anno, mese - 1, 1).getDay() + 6) % 7; // la settimana parte dal lunedì
  let celle = '<i></i>'.repeat(vuote);
  for (let n = 1; n <= giorni; n++) {
    const g = `${pref}-${pad(n)}`, t = turni.turnoDel(g, p);
    const festa = [0, 6].includes(parseYmd(g).getDay()) ? ' festa' : '';
    if (!t) { celle += `<span class="cal-g fuori"><b>${n}</b></span>`; continue; }
    const classi = ['cal-g', `t${t.turno}`, g === adesso ? 'oggi' : '', g === sel ? 'scelto' : '', t.riposo ? 'riposo' : '', t.scambio || t.dopoNotte ? 'scambio' : ''].filter(Boolean).join(' ');
    celle += `<button class="${classi}${festa}" data-a="calGiorno" data-g="${g}" aria-pressed="${g === sel}" aria-label="${giornoBreve(g)}: ${t.riposo ? 'riposo' : `T${t.turno} ${t.nome}`}"><b>${n}</b><small>${t.riposo ? 'R' : `T${t.turno}`}</small></button>`;
  }
  celle += '<i></i>'.repeat((7 - (vuote + giorni) % 7) % 7); // completa l'ultima riga
  return `<div class="cal-pagina"${pref === sel.slice(0, 7) ? '' : ' aria-hidden="true" inert'}><div class="cal-griglia">${celle}</div></div>`;
}
function calendarioTurni() {
  const p = profiloTurno(), sel = giornoTurni();
  return `<div class="cal-griglia cal-nomi">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="cal-mese"><div class="cal-pista">${[-1, 0, 1].map((d) => grigliaMese(meseVicino(d), p, sel)).join('')}</div></div>
    <p class="cal-legenda">${[['t1', 'Mattina'], ['t3', 'Intermedio'], ['t4', 'Pomeriggio'], ['t6', 'Seminotte'], ['t7', 'Notte'], ['riposo', 'Riposo']]
      .map(([classe, nome]) => `<span class="cal-voce"><span class="cal-p ${classe}"></span>${nome}</span>`).join(' ')} · il puntino segna uno scambio</p>`;
}
// Il turno del giorno scelto nel calendario, sotto la griglia.
function giornoScelto(p) {
  const t = turni.turnoDel(giornoTurni(), p), vale = turni.profiloDel(giornoTurni(), p).tipo;
  const tipo = turni.TIPI.find(([id]) => id === vale)?.[1] || '';
  return `<div class="cal-scelto">
      <p class="cal-data">${t.data === oggi() ? 'Oggi · ' : ''}${giornoLungo(t.data)}</p>
      <p class="turno-grande${t.riposo ? ' rosso' : ''}">${t.riposo ? 'Riposo' : t.orario}</p>
      <p class="nota">${t.riposo ? `Licenza non in servizio (riduzione organico). Il tuo turno sarebbe T${t.turno} ${t.nome}, ${t.orario}.` : `Turno ${t.turno} · ${t.nome}`}</p>
      ${notaScadTurno(t.data)}
      ${t.scambio ? `<p class="nota"><b>Scambio di turno</b>${t.scambio.licenza ? ` con la licenza ${t.scambio.licenza}` : ''} per tutta la settimana ${etichettaSett(settimanaTurni())}: in tabella avresti T${t.tabella} ${turni.NOME_TURNO[t.tabella]}. Esponi la fustella T${t.turno} e comunica il cambio ad ADR.</p>` : ''}
      ${t.dopoNotte ? '<p class="nota"><b>T5 dopo la sostituzione:</b> la settimana scorsa hai fatto notte o seminotte al posto di un collega, quindi questa settimana fai il pomeriggio T5. Serve la fustella T5.</p>' : ''}
      ${t.nota ? `<p class="nota">${esc(t.nota)}</p>` : ''}
      ${t.riduzione ? '<p class="nota">In questo giorno c\'è una riduzione organico e riposa una parte delle licenze: inserisci il numero di licenza in <b>Altro → Il mio turno</b> per sapere se tocca a te.</p>' : ''}
      <p class="nota">${esc(tipo)}${vale === 'ordinario' ? `, gruppo ${pad(p.gruppo)}` : ''}${p.licenza ? `, licenza ${p.mu ? 'MU ' : ''}${p.licenza}` : ''}. Orari senza la flessibilità (1 ora prima e 1 ora dopo).</p>
    </div>`;
}

// Messaggio da mandare ai colleghi (WhatsApp, Telegram…) per far conoscere una propria proposta.
const indirizzoApp = () => location.origin + location.pathname.replace(/[^/]*$/, '');
function testoCambio(c) {
  const al = parseYmd(turni.piuGiorni(c.sabato, 6)).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return [
    `🚕 Cambio turno: cedo il T${c.daTurno} ${turni.NOME_TURNO[c.daTurno]} nella settimana da ${giornoBreve(c.sabato)} a ${al}.`,
    c.cerca ? `Cerco il T${c.cerca} ${turni.NOME_TURNO[c.cerca]}.` : 'In cambio va bene qualsiasi turno.',
    c.nota || '',
    `${c.daNome || ''}${c.daLicenza ? `, licenza ${c.daMu ? 'MU ' : ''}${c.daLicenza}` : ''}`,
    'Se usi TaxiConto puoi accettare dalla scheda Turni:',
  ].filter(Boolean).join('\n');
}
// Avviso nella schermata principale: proposte dei colleghi che potresti accettare.
function avvisoCambi() {
  const p = profiloTurno(), io = state.user?.uid;
  if (!turni.profiloCompleto(p)) return '';
  const n = state.cambi.filter((c) => c.sabato >= turni.sabatoDi(oggi()) && !turni.motivoNoCambio(c, p, io)).length;
  return n ? `<section class="card"><h2><span>${n === 1 ? 'Una proposta' : `${n} proposte`} di cambio turno</span><button class="btn mini" data-a="tab" data-t="turni">Vedi</button></h2>
    <p class="nota">${n === 1 ? 'Un collega propone' : 'Dei colleghi propongono'} un cambio turno che potresti accettare.</p></section>` : '';
}
// Riga sotto il modulo: il turno che avresti in tabella nella settimana scelta.
function infoScambio(p, sabato) {
  const mio = turni.turnoDel(sabato, { ...p, scambi: [] });
  return mio ? `In tabella quella settimana hai T${mio.tabella} ${turni.NOME_TURNO[mio.tabella]}.` : '';
}

function vistaTurni() {
  const p = profiloTurno(), completo = turni.profiloCompleto(p);
  const sab = settimanaTurni();
  const prossimi = completo ? turni.eventi(p, oggi(), 6) : [];
  const fuoriOggi = giornoTurni() === oggi() || oggi() < turni.INIZIO || oggi() > turni.FINE;
  return `
    ${completo ? `<section class="card cal">
      <h2><span>${etichettaMeseTurni()}</span>${fuoriOggi ? '' : '<button class="btn mini" data-a="calOggi">Oggi</button>'}</h2>
      ${calendarioTurni()}
      ${giornoScelto(p)}
    </section>
    <section class="card">
      <h2>Prossimi riposi e cambi turno</h2>
      ${prossimi.length ? `<ul class="lista-scad">${prossimi.map(rigaEvento).join('')}</ul>` : '<p class="vuoto">Niente in programma nel periodo del prospetto.</p>'}
    </section>
    ${cardCambi(p, sab)}
    ${cardScambi(p, sab)}` : `<section class="card">
      <h2>Il mio turno</h2>
      <p class="nota">Indica il tuo tipo di turno, il gruppo e il numero di licenza: vedrai il turno di ogni giorno, i riposi e i cambi turno del prospetto ${dataBreve(turni.INIZIO)} – ${dataBreve(turni.FINE)}.</p>
      <button class="btn primario" data-a="tab" data-t="altro">Imposta in Altro</button>
    </section>`}
    <section class="card">
      <h2>Regole dei turni</h2>
      <ul class="movimenti">${turni.REGOLE.map(([titolo, punti], i) => `<li>
        <button data-a="regola" data-i="${i}" aria-expanded="${state.regolaAperta === i}">
          <span class="mov-testo"><b>${esc(titolo)}</b></span><span class="freccia">${state.regolaAperta === i ? '▾' : '▸'}</span>
        </button>
        ${state.regolaAperta === i ? `<ul class="regole">${punti.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      </li>`).join('')}</ul>
      <p class="nota">${esc(turni.FONTE)}</p>
    </section>`;
}

const etichettaMeseTurni = () => { const [a, m] = giornoTurni().split('-').map(Number); return `${MESI[m - 1]} ${a}`; };

function etichettaPeriodo() {
  if (state.tab === 'turni') return etichettaMeseTurni();
  const v = vistaCorrente();
  if (v === 'giorno') return state.giorno === oggi() ? 'Oggi' : parseYmd(state.giorno).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
  if (v === 'trimestre') return `${trimestre() + 1}° trim. ${state.anno}`;
  if (v === 'anno') return state.anno;
  return `${MESI[state.mese]} ${state.anno}`;
}

// Nomi del periodo del report: per i titoli, per il riquadro principale e per il nome dei file.
function periodoReport() {
  const v = state.vistaReport, t = trimestre() + 1;
  if (v === 'giorno') return {
    nome: parseYmd(state.giorno).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }),
    kpi: state.giorno === oggi() ? 'Saldo di oggi' : `Saldo di ${giornoLungo(state.giorno)}`, file: state.giorno,
  };
  if (v === 'mese') return { nome: `${MESI[state.mese]} ${state.anno}`, kpi: `Utile di ${MESI[state.mese].toLowerCase()}`, file: prefMese() };
  if (v === 'trimestre') return { nome: `${t}° trimestre ${state.anno}`, kpi: `Utile ${t}° trimestre ${state.anno}`, file: `${state.anno}-T${t}` };
  return { nome: String(state.anno), kpi: `Utile ${state.anno}`, file: String(state.anno) };
}

// Commissione di un incasso: percentuale ed eventuale fisso a corsa del suo tipo di pagamento (0 se non ci sono).
const commissione = (m) => commissioneDi(m, state.imp.commissioni || {}, fissiPerCorsa());
const arrot = (n) => Math.round(n * 100) / 100;
// Commissioni sugli incassi di una lista di movimenti.
const commIncassi = (lista) => arrot(lista.reduce((t, m) => t + commissione(m), 0));
// Commissioni e costi fissi periodici insieme (i costi fissi sono le spese "calcolate").
const totComm = (lista) => arrot(commIncassi(lista) + somma(lista.filter((m) => m.calcolata)));
// Le commissioni contano come spesa: totale delle spese di una lista di movimenti, commissioni comprese.
const totSpese = (lista) => somma(lista.filter((m) => m.tipo === 'spesa')) + commIncassi(lista);
// Spese per categoria, con le commissioni nella loro categoria.
function spesePerCategoria(lista) {
  const voci = lista.filter((m) => m.tipo === 'spesa');
  const comm = commIncassi(lista);
  return perChiave(comm ? [...voci, { categoria: CAT_COMMISSIONI, importo: comm }] : voci, 'categoria');
}

function perChiave(lista, chiave) {
  const tot = {};
  lista.forEach((m) => { const k = m[chiave] || 'Altro'; tot[k] = (tot[k] || 0) + m.importo; });
  return Object.entries(tot).sort((a, b) => b[1] - a[1]);
}

function scadenzeAperte() {
  return state.scad.filter((s) => !s.fatta).sort((a, b) => a.data.localeCompare(b.data));
}
function giorniA(s) {
  return Math.round((parseYmd(s) - parseYmd(oggi())) / 86400000);
}

/* ---------- Viste ---------- */
function barre(voci, classe) {
  if (!voci.length) return '<p class="vuoto">Nessun dato nel periodo.</p>';
  const max = voci[0][1];
  const tot = voci.reduce((t, v) => t + v[1], 0);
  return `<ul class="barre">${voci.map(([k, v]) => `
    <li>
      <div class="barre-testa"><span>${esc(k)}</span><span><b>${fmt(v)}</b> <small>${num((v / tot) * 100)}%</small></span></div>
      <div class="barra"><i class="${classe}" style="width:${Math.max(2, (v / max) * 100)}%"></i></div>
    </li>`).join('')}</ul>`;
}

function badgeScadenza(s) {
  const g = giorniA(s.data);
  if (g < 0) return `<span class="badge rosso">Scaduta da ${-g} g</span>`;
  if (g === 0) return '<span class="badge rosso">Oggi</span>';
  if (g <= 30) return `<span class="badge ambra">Tra ${g} g</span>`;
  return `<span class="badge">Tra ${g} g</span>`;
}

function rigaScadenza(s) {
  return `<li class="scad${s.fatta ? ' fatta' : ''}">
    <button class="scad-corpo" data-a="modScad" data-id="${s.id}">
      <span class="scad-titolo">${esc(s.titolo)}</span>
      <span class="scad-info">${dataBreve(s.data)}${s.importo ? ' · ' + fmt(s.importo) : ''}${s.ripeti && s.ripeti !== 'mai' ? ' · ' + s.ripeti : ''}</span>
    </button>
    ${s.fatta ? '<span class="badge">Fatta</span>' : `${badgeScadenza(s)}<button class="btn mini" data-a="fattaScad" data-id="${s.id}">Fatto</button>`}
  </li>`;
}

function vistaRiepilogo() {
  const v = state.vista;
  const mov = movPeriodo();
  const inc = mov.filter((m) => m.tipo === 'incasso');
  const sp = mov.filter((m) => m.tipo === 'spesa');
  // Le spese comprendono le commissioni calcolate sugli incassi.
  const tInc = somma(inc), tComm = totComm(mov), tSp = totSpese(mov), utile = tInc - tSp;
  const giorni = new Set(inc.map((m) => m.data)).size;
  const corse = inc.reduce((t, m) => t + (m.corse || 0), 0);
  const km = inc.reduce((t, m) => t + (m.km || 0), 0);
  // Nel grafico: l'incasso tra gli incassi, la sua commissione e le spese tra le spese.
  const inColonna = (c, m) => { if (m.tipo === 'incasso') { c.i += m.importo; c.s += commissione(m); } else c.s += m.importo; };

  const chip = (id, nome) => `<button class="chip${v === id ? ' attivo' : ''}" data-a="vista" data-v="${id}">${nome}</button>`;
  const scelta = `<div class="chips segmenti">${chip('giorno', 'Giorno')}${chip('mese', 'Mese')}${chip('trimestre', 'Trimestre')}${chip('anno', 'Anno')}</div>`;

  // Testi che dipendono dal periodo
  const eOggi = state.giorno === oggi();
  const nomeMese = MESI[state.mese].toLowerCase();
  const titolo = {
    giorno: eOggi ? 'Saldo di oggi' : `Saldo di ${giornoLungo(state.giorno)}`,
    mese: `Utile di ${nomeMese}`,
    trimestre: `Utile ${trimestre() + 1}° trimestre ${state.anno}`,
    anno: `Utile ${state.anno}`,
  }[v];
  const delPeriodo = { giorno: 'del giorno', mese: 'del mese', trimestre: 'del trimestre', anno: "dell'anno" }[v];
  const vuoto = {
    giorno: eOggi ? 'oggi' : `${giornoLungo(state.giorno)}`,
    mese: `a ${nomeMese} ${state.anno}`,
    trimestre: `nel ${trimestre() + 1}° trimestre ${state.anno}`,
    anno: `nel ${state.anno}`,
  }[v];

  // Andamento: giorno per giorno nel mese, mese per mese nel trimestre e nell'anno.
  let colonne = [];
  if (v === 'mese') {
    const nGiorni = new Date(state.anno, state.mese + 1, 0).getDate();
    colonne = Array.from({ length: nGiorni }, (_, g) => ({ nome: `${g + 1} ${MESI[state.mese]}`, sigla: (g + 1) % 5 === 0 || g === 0 ? g + 1 : '', i: 0, s: 0 }));
    mov.forEach((m) => inColonna(colonne[Number(m.data.slice(8)) - 1], m));
  } else if (v !== 'giorno') {
    const primo = v === 'trimestre' ? trimestre() * 3 : 0;
    colonne = Array.from({ length: v === 'trimestre' ? 3 : 12 }, (_, n) => ({ nome: MESI[primo + n], sigla: MESI[primo + n].slice(0, 3), i: 0, s: 0 }));
    mov.forEach((m) => inColonna(colonne[meseDi(m) - primo], m));
  }
  const max = Math.max(1, ...colonne.flatMap((c) => [c.i, c.s]));
  const grafico = colonne.map((c) => `
    <div class="col" title="${c.nome}: incassi ${fmt(c.i)}, spese ${fmt(c.s)}">
      <div class="col-barre"><i class="inc" style="height:${(c.i / max) * 100}%"></i><i class="sp" style="height:${(c.s / max) * 100}%"></i></div>
      <span>${c.sigla}</span>
    </div>`).join('');

  // L'obiettivo è mensile: si mostra nelle viste giorno e mese, sugli incassi del mese.
  const ob = state.imp.obiettivo || 0;
  const incMese = somma(movMese().filter((m) => m.tipo === 'incasso'));
  const obiettivo = ob && (v === 'giorno' || v === 'mese') ? `
    <section class="card">
      <div class="barre-testa"><span>Obiettivo incassi di ${nomeMese}</span><span><b>${fmt(incMese)}</b> <small>su ${fmt(ob)}</small></span></div>
      <div class="barra alta"><i class="giallo" style="width:${Math.min(100, (incMese / ob) * 100)}%"></i></div>
      <p class="nota">${incMese >= ob ? 'Obiettivo raggiunto 🎉' : `Mancano ${fmt(ob - incMese)} (${num((incMese / ob) * 100)}% raggiunto)`}</p>
    </section>` : '';

  const prossime = scadenzeAperte().filter((s) => giorniA(s.data) <= 30).slice(0, 4);
  const daiTurni = promemoriaTurni().map(rigaEvento);
  if (scadeTurno() && giorniA(scadeTurno()) <= 30) daiTurni.unshift(rigaScadTurno());

  return `
    ${scelta}
    <section class="kpi">
      <div class="kpi-principale ${utile >= 0 ? 'pos' : 'neg'}">
        <span>${titolo}</span>
        <strong>${fmt(utile)}</strong>
        <small>${tInc ? `Margine ${num((utile / tInc) * 100)}% sugli incassi` : 'Nessun incasso registrato'}</small>
      </div>
      <div class="kpi-box"><span>Incassi</span><strong class="verde">${fmt(tInc)}</strong></div>
      <div class="kpi-box"><span>Spese</span><strong class="rosso">${fmt(tSp)}</strong>${tComm ? `<small>di cui commissioni e fissi ${fmt(tComm)}</small>` : ''}</div>
    </section>
    ${v === 'giorno' ? cardTurno(state.giorno) + avvisoCambi() : ''}
    ${prossime.length || daiTurni.length || promemoriaKmVicini().length ? `<section class="card"><h2>Scadenze in arrivo</h2><ul class="lista-scad">${daiTurni.join('')}${promemoriaKmVicini().map((p) => rigaPromemoriaKm(p)).join('')}${prossime.map(rigaScadenza).join('')}</ul></section>` : ''}
    ${obiettivo}
    ${mov.length ? `
    ${v === 'giorno' ? `<section class="card giorno">
      <h2><span>Movimenti del giorno</span><span>${mov.length}</span></h2>
      <ul class="movimenti">${[...mov].sort(ordineMov).map(rigaMov).join('')}</ul>
    </section>` : `<section class="card">
      <h2>Andamento ${v === 'mese' ? 'giornaliero' : 'mensile'}</h2>
      <div class="grafico">${grafico}</div>
      <p class="legenda"><i class="inc"></i> Incassi <i class="sp"></i> Spese</p>
    </section>`}
    <section class="card">
      <h2>Numeri ${delPeriodo}</h2>
      <dl class="numeri">
        ${v === 'giorno' ? '' : `<div><dt>Giorni lavorati</dt><dd>${giorni}</dd></div>
        <div><dt>Incasso medio / giorno</dt><dd>${giorni ? fmt(tInc / giorni) : '–'}</dd></div>`}
        <div><dt>Corse</dt><dd>${corse ? num(corse) : '–'}</dd></div>
        <div><dt>Incasso medio / corsa</dt><dd>${corse ? fmt(tInc / corse) : '–'}</dd></div>
        <div><dt>Km percorsi</dt><dd>${km ? num(km, 1) : '–'}</dd></div>
        <div><dt>Incasso / km</dt><dd>${km ? fmt(tInc / km) : '–'}</dd></div>
      </dl>
    </section>
    <section class="card"><h2>Spese per categoria</h2>${barre(spesePerCategoria(mov), 'sp')}</section>
    <section class="card"><h2>Incassi per tipo di pagamento</h2>${barre(perChiave(inc, 'metodo'), 'inc')}</section>
    <section class="card"><h2>Incassi per provenienza</h2>${barre(perChiave(inc, 'categoria'), 'inc')}</section>`
    : `<section class="card vuoto-grande"><p>Nessun movimento ${vuoto}.</p><p>Tocca <b>+</b> per registrare un incasso o una spesa.</p></section>`}`;
}

const ordineMov = (a, b) => b.data.localeCompare(a.data) || (b.creato?.seconds ?? b.creato ?? 0) - (a.creato?.seconds ?? a.creato ?? 0);
const rigaMov = (m) => `
          <li>${m.calcolata ? '<div class="mov-riga">' : `<button data-a="modMov" data-id="${m.id}">`}
            <span class="pallino ${m.tipo}"></span>
            <span class="mov-testo"><b>${esc(m.categoria)}</b><small>${esc(m.metodo || '')}${m.corse ? ` · ${m.corse} corse` : ''}${m.km ? ` · ${num(m.km, 1)} km` : ''}${m.litri ? ` · ${num(m.litri, 2)} ${unitaCarburante()}` : ''}${m.kmVeicolo ? ` · a ${num(m.kmVeicolo)} km` : ''}${m.note ? ' · ' + esc(m.note) : ''}</small></span>
            <span class="mov-importo ${m.tipo === 'incasso' ? 'verde' : 'rosso'}">${m.tipo === 'incasso' ? '+' : '−'}${fmt(m.importo)}${commissione(m) ? `<small>comm. −${fmt(commissione(m))}</small>` : ''}</span>
          ${m.calcolata ? '</div>' : '</button>'}</li>`;

function vistaMovimenti() {
  const tutti = movMese();
  // Il filtro per tipo di pagamento vale solo per gli incassi.
  const perMetodo = state.filtro === 'incasso' ? state.filtroMetodo : '';
  const mov = tutti.filter((m) => state.filtro === 'tutti' || m.tipo === state.filtro)
    .filter((m) => !perMetodo || m.metodo === perMetodo);
  // Nella lista delle spese compaiono anche le commissioni, una riga al giorno calcolata sugli incassi.
  if (state.filtro === 'spesa') {
    [...new Set(tutti.map((m) => m.data))].forEach((data) => {
      const importo = commIncassi(tutti.filter((m) => m.data === data));
      if (importo) mov.push({ calcolata: true, tipo: 'spesa', data, importo, categoria: CAT_COMMISSIONI, metodo: 'Calcolate sugli incassi del giorno', creato: -1 });
    });
  }
  mov.sort(ordineMov);
  const chip = (v, t) => `<button class="chip${state.filtro === v ? ' attivo' : ''}" data-a="filtro" data-v="${v}">${t}</button>`;
  const chipMetodo = (v, t) => `<button class="chip${perMetodo === v ? ' attivo' : ''}" data-a="filtroMetodo" data-v="${esc(v)}">${esc(t)}</button>`;
  // Oltre ai tipi previsti, mostra quelli usati in passato e ancora presenti nel mese (es. "App").
  const metodi = [...new Set([...metodiIncasso(), ...tutti.filter((m) => m.tipo === 'incasso' && m.metodo).map((m) => m.metodo)])];
  const giorni = [];
  mov.forEach((m) => {
    const ultimo = giorni[giorni.length - 1];
    if (ultimo && ultimo.data === m.data) ultimo.voci.push(m); else giorni.push({ data: m.data, voci: [m] });
  });
  return `
    <div class="chips">${chip('tutti', 'Tutti')}${chip('incasso', 'Incassi')}${chip('spesa', 'Spese')}</div>
    ${state.filtro === 'incasso' ? `<div class="chips scorri">${chipMetodo('', 'Tutti i pagamenti')}${metodi.map((v) => chipMetodo(v, v)).join('')}</div>
    <p class="totale-filtro"><span>${perMetodo ? `Incassi ${esc(perMetodo)}` : 'Totale incassi'} · ${mov.length} ${mov.length === 1 ? 'voce' : 'voci'}</span><b class="verde">${fmt(somma(mov))}</b></p>` : ''}
    ${giorni.length ? giorni.map((g) => {
      // Con tutti i movimenti in vista il saldo del giorno tiene conto anche delle commissioni.
      const saldo = somma(g.voci.filter((m) => m.tipo === 'incasso')) - somma(g.voci.filter((m) => m.tipo === 'spesa')) - (state.filtro === 'tutti' ? commIncassi(g.voci) : 0);
      return `<section class="card giorno">
        <h2><span>${giornoLungo(g.data)}</span><span class="${saldo >= 0 ? 'verde' : 'rosso'}">${fmt(saldo)}</span></h2>
        <ul class="movimenti">${g.voci.map(rigaMov).join('')}</ul>
      </section>`;
    }).join('') : `<section class="card vuoto-grande"><p>Nessun movimento${state.filtro !== 'tutti' ? ' di questo tipo' : ''}${perMetodo ? ` (${esc(perMetodo)})` : ''} a ${MESI[state.mese].toLowerCase()} ${state.anno}.</p></section>`}`;
}

/* ---------- Veicolo ---------- */
const veicolo = () => state.imp.veicolo || {};
// Si scrive sempre il veicolo intero: in modalità demo le impostazioni non vengono fuse in profondità.
const salvaVeicolo = (dati) => store.set('impostazioni', 'main', { veicolo: { ...veicolo(), ...dati } }).catch(errore);
const unitaCarburante = () => ({ Elettrica: 'kWh', Metano: 'kg' }[veicolo().alimentazione] || 'L');
const kmAttuali = () => veicolo().km || 0;
// L'ultima volta è quella indicata nel promemoria o, se più recente, quella del registro di manutenzione.
const promemoriaKm = () => (veicolo().promemoria || []).map((p, i) => {
  const ultimo = Math.max(p.ultimo, man.ultimoKm(state.interventi, p.nome));
  return { ...p, i, ultimo, mancano: ultimo + p.ogni - kmAttuali() };
})
  .sort((a, b) => a.mancano - b.mancano);
// Scadenze a data che riguardano l'auto: per titolo o per categoria di spesa.
const scadenzeVeicolo = () => scadenzeAperte().filter((s) => CAT_VEICOLO.includes(s.categoria)
  || /assicur|bollo|revision|tassametr|tagliand|gomm|pneumat|collaudo|leasing|rata auto/i.test(s.titolo));

function rigaPromemoriaKm(p, conAzioni) {
  const badge = !kmAttuali() ? '<span class="badge">Km non impostati</span>'
    : p.mancano <= 0 ? `<span class="badge rosso">Superato di ${num(-p.mancano)} km</span>`
      : `<span class="badge${p.mancano <= 1500 ? ' ambra' : ''}">Tra ${num(p.mancano)} km</span>`;
  return `<li class="scad">
    <${conAzioni ? 'span' : 'button data-a="tab" data-t="veicolo"'} class="scad-corpo">
      <span class="scad-titolo">${esc(p.nome)}</span>
      <span class="scad-info">a ${num(p.ultimo + p.ogni)} km · ogni ${num(p.ogni)} km${conAzioni ? ` · fatto a ${num(p.ultimo)} km` : ''}</span>
    </${conAzioni ? 'span' : 'button'}>
    ${badge}${conAzioni ? `<button class="btn mini" data-a="promemoriaFatto" data-i="${p.i}">Fatto</button><button class="btn mini pericolo" data-a="promemoriaTogli" data-i="${p.i}" aria-label="Elimina ${esc(p.nome)}">✕</button>` : ''}
  </li>`;
}
// Promemoria a chilometri da mostrare tra le scadenze in arrivo: quelli entro 1.000 km o superati.
const promemoriaKmVicini = () => (kmAttuali() ? promemoriaKm().filter((p) => p.mancano <= 1000) : []);

// Consumi dell'anno caricato, dai rifornimenti con i km del contachilometri (metodo del pieno:
// quello che metti a ogni rifornimento è quello che hai consumato dal precedente).
function consumi(mov) {
  const rif = mov.filter((m) => m.tipo === 'spesa' && !m.calcolata && m.categoria === CAT_CARBURANTE);
  const conQ = rif.filter((m) => m.litri > 0);
  const tappe = rif.filter((m) => m.kmVeicolo > 0).sort((a, b) => a.kmVeicolo - b.kmVeicolo);
  const out = { n: rif.length, spesa: somma(rif), quantita: conQ.reduce((t, m) => t + m.litri, 0), prezzo: 0, km: 0, per100: 0, resa: 0, costoKm: 0 };
  if (out.quantita) out.prezzo = somma(conQ) / out.quantita;
  if (tappe.length >= 2) {
    const dopo = tappe.slice(1);
    out.km = tappe[tappe.length - 1].kmVeicolo - tappe[0].kmVeicolo;
    const q = dopo.reduce((t, m) => t + (m.litri || 0), 0);
    if (out.km > 0) {
      out.costoKm = somma(dopo) / out.km;
      // Il consumo si calcola solo se ogni rifornimento ha la quantità.
      if (q && dopo.every((m) => m.litri > 0)) { out.per100 = (q / out.km) * 100; out.resa = out.km / q; }
    }
  }
  return out;
}

// Registro di manutenzione: cosa è stato fatto sull'auto, quando e a quanti km. Copre tutti gli anni.
const VOCI_REGISTRO = 8;
function rigaIntervento(i) {
  const fa = i.km && kmAttuali() > i.km ? ` · ${num(kmAttuali() - i.km)} km fa` : '';
  return `<li><button data-a="modIntervento" data-id="${i.id}">
      <span class="mov-testo"><b>${esc(i.lavori.join(', '))}</b><small>${dataBreve(i.data)}${i.km ? ` · a ${num(i.km)} km${fa}` : ''}</small>${i.officina || i.note ? `<small>${esc([i.officina, i.note].filter(Boolean).join(' · '))}</small>` : ''}</span>
      <span class="mov-importo${i.importo ? ' rosso' : ''}">${i.importo ? `−${fmt(i.importo)}` : '<small>senza costo</small>'}</span>
    </button></li>`;
}
function cardRegistro(mov) {
  const lavori = man.unisciLavori(state.interventi.flatMap((i) => i.lavori)).sort((a, b) => a.localeCompare(b));
  const filtro = lavori.find((l) => man.stessoLavoro(l, state.filtroLavoro)) || '';
  const lista = man.ordina(state.interventi).filter((i) => !filtro || man.haLavoro(i, filtro));
  const mostrati = state.registroTutto ? lista : lista.slice(0, VOCI_REGISTRO);
  // Spese di manutenzione registrate nei movimenti e non ancora descritte nel registro.
  const legate = new Set(state.interventi.map((i) => i.movId).filter(Boolean));
  const sciolte = mov.filter((m) => m.tipo === 'spesa' && !m.calcolata && CAT_INTERVENTI.includes(m.categoria) && !legate.has(m.id)).sort(ordineMov);
  return `<section class="card">
      <h2><span>Registro di manutenzione</span><button class="btn mini primario" data-a="nuovoIntervento">+ Intervento</button></h2>
      ${lavori.length > 1 ? `<label class="campo">Mostra
        <select id="filtroLavoro"><option value="">Tutti i lavori</option>${opzioni(lavori, filtro)}</select></label>` : ''}
      ${lista.length ? `<ul class="movimenti">${mostrati.map(rigaIntervento).join('')}</ul>`
        : '<p class="vuoto">Nessun intervento. Registra tagliandi, freni, gomme, batteria… con data e km.</p>'}
      ${lista.length > VOCI_REGISTRO ? `<button class="btn" data-a="registroTutto">${state.registroTutto ? 'Mostra solo gli ultimi' : `Mostra tutti (${lista.length})`}</button>` : ''}
      ${sciolte.length ? `<h3>Spese del ${state.anno} da completare</h3>
      <p class="nota">Tocca una spesa per indicare quali lavori sono stati fatti: entra nel registro senza essere contata due volte.</p>
      <ul class="movimenti">${sciolte.map((m) => `<li><button data-a="interventoDaSpesa" data-id="${m.id}">
        <span class="mov-testo"><b>${esc(m.note || m.categoria)}</b><small>${dataBreve(m.data)}${m.kmVeicolo ? ` · a ${num(m.kmVeicolo)} km` : ''}</small></span>
        <span class="mov-importo rosso">−${fmt(m.importo)}</span></button></li>`).join('')}</ul>` : ''}
    </section>`;
}

function vistaVeicolo() {
  const v = veicolo(), u = unitaCarburante(), mov = movimenti();
  const spese = mov.filter((m) => m.tipo === 'spesa' && CAT_VEICOLO.includes(m.categoria));
  const tot = somma(spese), tInc = somma(mov.filter((m) => m.tipo === 'incasso'));
  const c = consumi(mov);
  // Km dell'anno: quelli indicati negli incassi, altrimenti la differenza tra i km del contachilometri annotati.
  const kmInc = mov.reduce((t, m) => t + (m.tipo === 'incasso' ? m.km || 0 : 0), 0);
  const conKm = mov.filter((m) => m.kmVeicolo > 0).map((m) => m.kmVeicolo);
  const kmAnno = kmInc || (conKm.length > 1 ? Math.max(...conKm) - Math.min(...conKm) : 0);
  const perCat = Object.entries(spese.reduce((o, m) => { o[m.categoria] = (o[m.categoria] || 0) + m.importo; return o; }, {})).sort((a, b) => b[1] - a[1]);
  const aKm = promemoriaKm(), aData = scadenzeVeicolo();
  const nome = [v.modello, v.targa].filter(Boolean).join(' · ');
  return `
    <section class="card">
      <h2><span>${nome ? esc(nome) : 'Il mio veicolo'}</span><button class="btn mini" data-a="veicoloModifica">${state.veicoloAperto || !nome ? 'Chiudi' : 'Modifica'}</button></h2>
      <div class="km-attuali">
        <span>Contachilometri</span>
        <strong>${kmAttuali() ? `${num(kmAttuali())} km` : '–'}</strong>
        <small>${v.kmData ? `aggiornato il ${dataBreve(v.kmData)}` : 'Indica i km attuali per i promemoria a chilometri'}${v.alimentazione ? ` · ${esc(v.alimentazione)}` : ''}</small>
      </div>
      <form id="formKm" class="riga-form">
        <input name="km" type="number" inputmode="numeric" min="0" step="1" placeholder="Km di oggi" aria-label="Chilometri attuali del contachilometri">
        <button class="btn primario" type="submit">Aggiorna km</button>
      </form>
      ${state.veicoloAperto || !nome ? `<form id="formVeicolo" class="sotto">
        <div class="griglia-turno">
          <label class="campo largo">Marca e modello
            <input name="modello" type="text" maxlength="40" placeholder="es. Toyota Corolla" value="${esc(v.modello || '')}"></label>
          <label class="campo">Targa
            <input name="targa" type="text" maxlength="10" autocapitalize="characters" placeholder="es. AB123CD" value="${esc(v.targa || '')}"></label>
          <label class="campo">Alimentazione
            <select name="alimentazione"><option value="">–</option>${ALIMENTAZIONI.map((a) => `<option${v.alimentazione === a ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
        </div>
        <button class="btn primario" type="submit">Salva veicolo</button>
      </form>` : ''}
    </section>

    ${cardRegistro(mov)}

    <section class="card">
      <h2>Manutenzione a chilometri</h2>
      ${aKm.length ? `<ul class="lista-scad">${aKm.map((p) => rigaPromemoriaKm(p, true)).join('')}</ul>`
        : '<p class="vuoto">Nessun promemoria. Aggiungi tagliando, cambio olio, gomme…</p>'}
      <form id="formPromemoria" class="sotto">
        <div class="griglia-turno">
          <label class="campo largo">Intervento
            <input name="nome" type="text" maxlength="40" list="interventiTipici" placeholder="es. Tagliando" autocomplete="off">
            <datalist id="interventiTipici">${man.LAVORI.map((t) => `<option value="${t}">`).join('')}</datalist></label>
          <label class="campo">Ogni quanti km
            <input name="ogni" type="number" inputmode="numeric" min="1" step="1" placeholder="es. 15000"></label>
          <label class="campo">Ultimo fatto a km
            <input name="ultimo" type="number" inputmode="numeric" min="0" step="1" placeholder="${kmAttuali() || 'es. 80000'}"></label>
        </div>
        <button class="btn primario" type="submit">Aggiungi promemoria</button>
      </form>
    </section>

    <section class="card">
      <h2><span>Scadenze del veicolo</span><button class="btn mini primario" data-a="nuovaScad">+ Aggiungi</button></h2>
      ${aData.length ? `<ul class="lista-scad">${aData.map(rigaScadenza).join('')}</ul>`
        : '<p class="vuoto">Nessuna scadenza. Aggiungi assicurazione, bollo, revisione, verifica del tassametro…</p>'}
    </section>

    <section class="card">
      <h2>Costi del veicolo nel ${state.anno}</h2>
      <div class="kpi">
        <div class="kpi-box"><span>Totale</span><strong class="rosso">${fmt(tot)}</strong>${tInc ? `<small>${num((tot / tInc) * 100)}% degli incassi</small>` : ''}</div>
        <div class="kpi-box"><span>Costo per km</span><strong>${kmAnno && tot ? fmt(tot / kmAnno) : '–'}</strong><small>${kmAnno ? `su ${num(kmAnno)} km` : 'servono i km'}</small></div>
      </div>
      ${barre(perCat, 'sp')}
      <p class="nota">Somma delle spese registrate in: ${CAT_VEICOLO.map((x) => x.toLowerCase()).join(', ')}.${kmAnno ? ` Km ${kmInc ? 'indicati negli incassi' : 'ricavati dal contachilometri'}.` : ' Per il costo per km indica i km negli incassi o nei rifornimenti.'}</p>
    </section>

    <section class="card">
      <h2>Rifornimenti e consumi nel ${state.anno}</h2>
      ${c.n ? `<dl class="numeri">
        <div><dt>Rifornimenti</dt><dd>${c.n}</dd></div>
        <div><dt>Spesa</dt><dd>${fmt(c.spesa)}</dd></div>
        <div><dt>${u === 'L' ? 'Litri' : u}</dt><dd>${c.quantita ? num(c.quantita, 1) : '–'}</dd></div>
        <div><dt>Prezzo medio</dt><dd>${c.prezzo ? `${num(c.prezzo, 3)} €/${u}` : '–'}</dd></div>
        <div><dt>Consumo medio</dt><dd>${c.per100 ? `${num(c.per100, 1)} ${u}/100 km` : '–'}</dd></div>
        <div><dt>Resa</dt><dd>${c.resa ? `${num(c.resa, 1)} km/${u}` : '–'}</dd></div>
        <div><dt>Carburante per km</dt><dd>${c.costoKm ? fmt(c.costoKm) : '–'}</dd></div>
        <div><dt>Km tra i rifornimenti</dt><dd>${c.km ? num(c.km) : '–'}</dd></div>
      </dl>
      <p class="nota sopra">${c.per100 ? 'Il consumo è una stima: è corretta se fai il pieno a ogni rifornimento.' : `Per il consumo servono almeno due rifornimenti con ${u === 'L' ? 'litri' : u} e km del contachilometri.`}</p>`
      : `<p class="vuoto">Nessun rifornimento nel ${state.anno}.</p><p class="nota">Registra una spesa nella categoria "${CAT_CARBURANTE}": puoi indicare ${u === 'L' ? 'litri' : u} e km del contachilometri.</p>`}
      <button class="btn" data-a="nuovoRifornimento">+ Rifornimento</button>
    </section>`;
}

function vistaScadenze() {
  const aperte = scadenzeAperte();
  const fatte = state.scad.filter((s) => s.fatta).sort((a, b) => b.data.localeCompare(a.data));
  const daiTurni = promemoriaTurni().map(rigaEvento);
  if (scadeTurno()) daiTurni.unshift(rigaScadTurno());
  return `
    ${daiTurni.length ? `<section class="card"><h2>Dai turni</h2><ul class="lista-scad">${daiTurni.join('')}</ul></section>` : ''}
    ${promemoriaKmVicini().length ? `<section class="card"><h2>Dal veicolo</h2><ul class="lista-scad">${promemoriaKmVicini().map((p) => rigaPromemoriaKm(p)).join('')}</ul></section>` : ''}
    <section class="card">
      <h2><span>Da fare</span><button class="btn mini primario" data-a="nuovaScad">+ Aggiungi</button></h2>
      ${aperte.length ? `<ul class="lista-scad">${aperte.map(rigaScadenza).join('')}</ul>`
        : '<p class="vuoto">Nessuna scadenza. Aggiungi assicurazione, bollo, revisione, verifica del tassametro, rate…</p>'}
    </section>
    ${fatte.length ? `<section class="card"><h2>Completate</h2><ul class="lista-scad">${fatte.map(rigaScadenza).join('')}</ul></section>` : ''}`;
}

function vistaReport() {
  const v = state.vistaReport, p = periodoReport();
  const tassi = state.imp.commissioni || {}, fissi = fissiPerCorsa();
  const r = calcola(movPeriodo(v), tassi, fissi);
  // "25% + 0,30 € a corsa"
  const regola = (m) => [m.tasso ? `${num(m.tasso, 2)}%` : '', m.fisso ? `${fmt(m.fisso)} a corsa` : ''].filter(Boolean).join(' + ');
  const chip = (id, nome) => `<button class="chip${v === id ? ' attivo' : ''}" data-a="vistaReport" data-v="${id}">${nome}</button>`;

  // Mese per mese: solo per trimestre e anno.
  const primo = v === 'trimestre' ? trimestre() * 3 : 0;
  const righe = (v === 'anno' || v === 'trimestre' ? MESI.slice(primo, primo + (v === 'anno' ? 12 : 3)) : []).map((nome, k) => {
    const i = primo + k;
    const mm = movimenti().filter((m) => m.data.startsWith(`${state.anno}-${pad(i + 1)}`));
    const inc = somma(mm.filter((m) => m.tipo === 'incasso'));
    const sp = totSpese(mm);
    return { nome, i, inc, sp, vuoto: !mm.length };
  });
  const attivi = righe.filter((x) => !x.vuoto).length;

  // Commissioni in dettaglio: un tipo di pagamento alla volta, incasso per incasso.
  const conComm = r.metodi.filter((m) => m.comm > 0);
  const aperto = conComm.some((m) => m.nome === state.dettaglioComm) ? state.dettaglioComm : '';
  const dettaglio = conComm.length ? `<section class="card">
      <h2>Commissioni in dettaglio</h2>
      <p class="nota">Tocca un tipo di pagamento per vedere la commissione di ogni incasso.</p>
      <ul class="movimenti">${conComm.map((m) => `<li>
        <button data-a="dettaglioComm" data-v="${esc(m.nome)}" aria-expanded="${aperto === m.nome}">
          <span class="mov-testo"><b>${esc(m.nome)}</b><small>${regola(m)} su ${m.n} ${m.n === 1 ? 'incasso' : 'incassi'} · ${fmt(m.importo)}</small></span>
          <span class="mov-importo rosso">−${fmt(m.comm)}</span>
          <span class="freccia">${aperto === m.nome ? '▾' : '▸'}</span>
        </button>
        ${aperto === m.nome ? `<div class="tabella-wrap dettaglio"><table>
          <thead><tr><th>Data</th><th>Incasso</th><th>Commissione</th></tr></thead>
          <tbody>${r.righe.filter((x) => x.tipo === 'incasso' && x.metodo === m.nome).map((x) => `<tr data-a="modMov" data-id="${x.id}">
            <td>${x.data.split('-').reverse().join('/')}</td><td>${fmt(x.importo)}</td><td>${fmt(x.comm)}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Totale</td><td>${fmt(m.importo)}</td><td>${fmt(m.comm)}</td></tr></tfoot>
        </table></div>` : ''}
      </li>`).join('')}</ul>
    </section>` : '';
  const sotto = attivi ? `Media ${fmt(r.saldo / attivi)} al mese su ${attivi} ${attivi === 1 ? 'mese' : 'mesi'}`
    : r.tInc ? `Margine ${num((r.saldo / r.tInc) * 100)}% sugli incassi` : r.righe.length ? '' : 'Nessun dato';

  return `
    <div class="chips segmenti">${chip('giorno', 'Giorno')}${chip('mese', 'Mese')}${chip('trimestre', 'Trimestre')}${chip('anno', 'Anno')}</div>
    <section class="kpi">
      <div class="kpi-principale ${r.saldo >= 0 ? 'pos' : 'neg'}">
        <span>${p.kpi}</span><strong>${fmt(r.saldo)}</strong>
        <small>${sotto}</small>
      </div>
      <div class="kpi-box"><span>Incassi</span><strong class="verde">${fmt(r.tInc)}</strong></div>
      <div class="kpi-box"><span>Spese</span><strong class="rosso">${fmt(r.tSp)}</strong></div>
      <div class="kpi-box"><span>Spese registrate</span><strong>${fmt(r.tSpReg)}</strong></div>
      <div class="kpi-box"><span>Commissioni e fissi</span><strong>${fmt(r.tComm)}</strong></div>
    </section>
    ${righe.length ? `<section class="card">
      <h2>Mese per mese</h2>
      <div class="tabella-wrap"><table>
        <thead><tr><th>Mese</th><th>Incassi</th><th>Spese</th><th>Utile</th></tr></thead>
        <tbody>${righe.map((x) => `<tr class="${x.vuoto ? 'spento' : ''}" data-a="vaiMese" data-m="${x.i}">
          <td>${x.nome}</td><td>${x.vuoto ? '–' : fmt(x.inc)}</td><td>${x.vuoto ? '–' : fmt(x.sp)}</td>
          <td class="${x.inc - x.sp >= 0 ? 'verde' : 'rosso'}">${x.vuoto ? '–' : fmt(x.inc - x.sp)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Totale</td><td>${fmt(r.tInc)}</td><td>${fmt(r.tSp)}</td><td>${fmt(r.saldo)}</td></tr></tfoot>
      </table></div>
    </section>` : ''}
    <section class="card">
      <h2>Incassi per tipo di pagamento</h2>
      ${r.metodi.length ? `<div class="tabella-wrap"><table class="fissa">
        <thead><tr><th>Tipo</th><th>Incassi</th><th>%</th><th>Commissione</th></tr></thead>
        <tbody>${r.metodi.map((m) => `<tr><td>${esc(m.nome)}</td><td>${fmt(m.importo)}</td><td>${num(m.quota)}%</td>
          <td>${m.comm ? `${fmt(m.comm)} <small>${regola(m)}</small>` : '–'}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Totale</td><td>${fmt(r.tInc)}</td><td></td><td>${fmt(r.tComm - r.tFissi)}</td></tr></tfoot>
      </table></div>` : '<p class="vuoto">Nessun dato nel periodo.</p>'}
      ${Object.values(tassi).some((t) => t > 0) || Object.values(fissi).some((f) => f?.importo > 0) || r.tFissi ? '' : '<p class="nota">Per calcolare le commissioni imposta percentuali e costi fissi in <b>Altro → Tipi di pagamento</b>.</p>'}
      ${r.tFissi ? `<p class="nota">Costi fissi periodici nel periodo: <b>${fmt(r.tFissi)}</b> (li trovi tra le spese).</p>` : ''}
    </section>
    ${dettaglio}
    <section class="card"><h2>Spese per categoria</h2>${barre(r.spese.map((c) => [c.nome, c.importo]), 'sp')}</section>
    <section class="card"><h2>Incassi per provenienza</h2>${barre(r.provenienza.map((c) => [c.nome, c.importo]), 'inc')}</section>
    <section class="card">
      <h2>Esporta</h2>
      <p class="nota">Report di <b>${esc(p.nome)}</b>: il PDF ha una prima pagina di riepilogo e poi l'elenco dei movimenti; Excel e CSV contengono l'elenco dei movimenti.</p>
      <div class="bottoni">
        <button class="btn primario" data-a="esporta" data-f="pdf">Scarica PDF</button>
        <button class="btn" data-a="esporta" data-f="xlsx">Scarica Excel</button>
        <button class="btn" data-a="esporta" data-f="csv">CSV</button>
      </div>
    </section>`;
}

// Commissione e costi fissi di un tipo di pagamento in una riga: "25% · 0,50 € a corsa · 15,00 € al mese".
function riassuntoMetodo(m) {
  const t = state.imp.commissioni?.[m];
  const parti = [t ? `${num(t, 2)}%` : '', ...fissiDi(m).map((c) => `${fmt(c.importo)} ${OGNI[c.ogni]}`)].filter(Boolean);
  return parti.join(' · ') || 'Nessuna commissione';
}

// Pannello di modifica di un tipo di pagamento. b = bozza con i valori in corso di modifica.
function pannelloMetodo(b, i, quanti) {
  const ripete = { mese: 'ogni mese', trimestre: 'ogni 3 mesi', anno: 'ogni anno' };
  return `<div class="metodo-pannello">
    <label class="campo">Commissione in percentuale
      <span class="con-unita"><input data-b="perc" type="text" inputmode="decimal" placeholder="0" value="${esc(b.perc)}"><i>%</i></span></label>
    <div class="fissi-testa"><b>Costi fissi</b><button class="btn mini" data-a="fissoAggiungi">+ Aggiungi</button></div>
    ${b.fissi.length ? b.fissi.map((c, k) => `<div class="fisso">
      <label class="campo">Importo
        <span class="con-unita"><input data-b="importo" data-k="${k}" type="text" inputmode="decimal" placeholder="0,00" value="${esc(c.importo)}"><i>€</i></span></label>
      <label class="campo">Quando
        <select data-b="ogni" data-k="${k}">${Object.entries(OGNI).map(([id, nome]) => `<option value="${id}"${c.ogni === id ? ' selected' : ''}>${nome}</option>`).join('')}</select></label>
      <label class="campo largo">Descrizione <small>(facoltativa)</small>
        <input data-b="nome" data-k="${k}" type="text" maxlength="40" placeholder="es. canone, abbonamento" value="${esc(c.nome)}"></label>
      ${PASSO_FISSO[c.ogni] ? `<label class="campo largo">A partire dal
        <input data-b="dal" data-k="${k}" type="date" value="${esc(c.dal)}"></label>
      <p class="nota largo">Viene contato tra le spese nel giorno indicato e poi ${ripete[c.ogni]}, nello stesso giorno.</p>`
        : `<p class="nota largo">Si aggiunge alla commissione di ogni corsa incassata con ${esc(b.nome)}.</p>`}
      <button class="btn mini pericolo largo" data-a="fissoTogli" data-k="${k}">Elimina questo costo</button>
    </div>`).join('') : '<p class="vuoto">Nessun costo fisso.</p>'}
    <div class="bottoni">
      <button class="btn primario" data-a="metodoSalva">Salva</button>
      <button class="btn" data-a="metodoApri" data-i="${i}">Annulla</button>
    </div>
    <div class="bottoni secondari">
      <button class="btn mini" data-a="metodoSposta" data-i="${i}" data-d="-1"${i === 0 ? ' disabled' : ''}>↑ Sposta su</button>
      <button class="btn mini" data-a="metodoSposta" data-i="${i}" data-d="1"${i === quanti - 1 ? ' disabled' : ''}>↓ Sposta giù</button>
      <button class="btn mini pericolo" data-a="metodoTogli" data-i="${i}">Togli tipo</button>
    </div>
  </div>`;
}

function vistaAltro() {
  return `
    <section class="card">
      <h2>Account</h2>
      <p>${esc(state.user.name || state.user.email)}${state.user.name ? `<br><small>${esc(state.user.email)}</small>` : ''}</p>
      ${state.user.local ? '' : '<button class="btn" data-a="esci">Esci</button>'}
    </section>
    <section class="card">
      <h2>Obiettivo mensile</h2>
      <p class="nota">Quanto vuoi incassare ogni mese? Vedrai l'avanzamento nel riepilogo.</p>
      <form id="formObiettivo" class="riga-form">
        <input name="obiettivo" type="text" inputmode="decimal" placeholder="es. 4000" value="${state.imp.obiettivo ? String(state.imp.obiettivo).replace('.', ',') : ''}">
        <button class="btn primario" type="submit">Salva</button>
      </form>
    </section>
    <section class="card">
      <h2>Il mio turno</h2>
      <p class="nota">Serve a mostrarti il turno del giorno, il calendario, i riposi e i cambi turno (prospetto ${dataBreve(turni.INIZIO)} – ${dataBreve(turni.FINE)}). Con la licenza si calcolano i riposi per riduzione organico.</p>
      <form id="formTurno">
        <div class="griglia-turno">
          <label class="campo largo">Tipo di turno
            <select name="tipo"><option value="">Non impostato</option>${turni.TIPI.map(([id, nome]) => `<option value="${id}"${state.imp.turno?.tipo === id ? ' selected' : ''}>${esc(nome)}</option>`).join('')}</select></label>
          <label class="campo">Gruppo <small>(a rotazione)</small>
            <select name="gruppo"><option value="">–</option>${Array.from({ length: 20 }, (_, i) => `<option value="${i + 1}"${state.imp.turno?.gruppo === i + 1 ? ' selected' : ''}>${pad(i + 1)}</option>`).join('')}</select></label>
          <label class="campo">Numero di licenza
            <input name="licenza" type="text" inputmode="numeric" placeholder="es. 3456" value="${state.imp.turno?.licenza || ''}"></label>
          <label class="campo largo">Valido fino al <small>(per esenzioni e turni fissi: dopo torni ai turni del gruppo)</small>
            <input name="scade" type="date" value="${esc(state.imp.turno?.scade || '')}"></label>
          <label class="spunta largo"><input name="mu" type="checkbox"${state.imp.turno?.mu ? ' checked' : ''}> Licenza MU</label>
        </div>
        <button class="btn primario" type="submit">Salva turno</button>
      </form>
    </section>
    <section class="card">
      <h2>Tipi di pagamento</h2>
      <p class="nota">Sono i tipi proposti quando registri un incasso. Tocca un tipo per impostare la commissione in percentuale e i costi fissi (a corsa, al mese, al trimestre o all'anno), per spostarlo o toglierlo.</p>
      <ul class="metodi">${metodiIncasso().map((m, i, l) => {
        const b = state.bozzaMetodo?.nome === m ? state.bozzaMetodo : null;
        return `<li class="${b ? 'aperto' : ''}">
        <button class="metodo-testa" data-a="metodoApri" data-i="${i}" aria-expanded="${!!b}">
          <span class="mov-testo"><b>${esc(m)}</b><small>${esc(riassuntoMetodo(m))}</small></span>
          <span class="freccia">${b ? '▾' : '▸'}</span>
        </button>
        ${b ? pannelloMetodo(b, i, l.length) : ''}
      </li>`;
      }).join('')}</ul>
      <form id="formMetodo" class="riga-form">
        <input name="nome" type="text" maxlength="30" placeholder="Nuovo tipo, es. Satispay" aria-label="Nuovo tipo di pagamento">
        <button class="btn primario" type="submit">Aggiungi</button>
      </form>
    </section>
    <section class="card">
      <h2>Backup</h2>
      <p class="nota">Scarica una copia completa di tutti i tuoi dati (tutti gli anni).</p>
      <button class="btn" data-a="backup">Scarica backup</button>
    </section>
    ${state.user.local ? `<section class="card">
      <h2>Modalità demo</h2>
      <p class="nota">Firebase non è ancora configurato: i dati restano solo in questo browser. Segui il file README per collegare il tuo progetto Firebase.</p>
      <button class="btn" data-a="demo">Carica dati di esempio</button>
      <button class="btn" data-a="demoStorico">Carica storico manutenzione</button>
      <button class="btn pericolo" data-a="svuota">Cancella dati locali</button>
    </section>` : ''}
    ${proprietario() ? cardUtenti() : ''}
    ${sviluppo() ? `<section class="card">
      <h2>Sviluppo</h2>
      <p class="nota">Account di sviluppo: i dati qui sono finti e separati da quelli degli altri account.</p>
      <button class="btn" data-a="demo">Carica dati di esempio</button>
      <button class="btn" data-a="demoStorico">Carica storico manutenzione</button>
      <button class="btn pericolo" data-a="svuotaSviluppo">Cancella tutti i dati di questo account</button>
    </section>` : ''}`;
}

// Solo per il proprietario: chi può usare l'app, per email.
function cardUtenti() {
  const testa = '<h2>Utenti autorizzati</h2>';
  if (state.utentiErr) return `<section class="card">${testa}<p class="nota">Non ancora disponibile: pubblica su Firebase le regole aggiornate (<b>firestore.rules</b>), poi riapri l'app.</p></section>`;
  const lista = [...state.utenti].sort((a, b) => a.id.localeCompare(b.id));
  return `<section class="card">
      ${testa}
      <p class="nota">Aggiungi l'email con cui la persona accede con Google. Ognuno vede solo i propri dati.</p>
      ${lista.length ? `<ul class="lista-scad">${lista.map((u) => `<li class="scad">
        <span class="scad-corpo"><span class="scad-titolo">${esc(u.nome || u.id)}</span>${u.nome ? `<span class="scad-info">${esc(u.id)}</span>` : ''}</span>
        <button class="btn mini pericolo" data-a="utenteTogli" data-id="${esc(u.id)}" aria-label="Togli ${esc(u.id)}">Togli</button>
      </li>`).join('')}</ul>` : '<p class="vuoto">Nessuna email aggiunta.</p>'}
      <form id="formUtente" class="sotto">
        <div class="griglia-turno">
          <label class="campo largo">Email
            <input name="email" type="email" maxlength="120" autocomplete="off" autocapitalize="none" placeholder="es. nome@gmail.com"></label>
          <label class="campo largo">Nome <small>(facoltativo)</small>
            <input name="nome" type="text" maxlength="40" autocomplete="off"></label>
        </div>
        <button class="btn primario" type="submit">Autorizza</button>
      </form>
      <p class="nota sopra">Gli account autorizzati in passato con il codice UID restano validi e non compaiono in questo elenco.</p>
    </section>`;
}

function vistaLogin() {
  return `<div class="login">
    <div class="login-card">
      <div class="logo grande"><span>TAXI</span>Conto</div>
      <p class="nota">Incassi, spese e scadenze del tuo taxi sempre sotto controllo. Accesso riservato agli account autorizzati.</p>
      <button class="btn google" data-a="google">
        <svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.2 5.500-4.800 7.200l7.6 5.900c4.500-4.100 7-10.200 7-17.600z"/><path fill="#FBBC05" d="M10.500 28.600c-.5-1.500-.8-3-.8-4.600s.3-3.100.8-4.600l-7.900-6.200C.9 16.500 0 20.100 0 24s.9 7.500 2.600 10.800l7.900-6.200z"/><path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.600-5.900c-2.100 1.400-4.900 2.300-8.300 2.300-6.300 0-11.600-4.200-13.500-9.900l-7.900 6.200C6.500 42.600 14.600 48 24 48z"/></svg>
        Accedi con Google
      </button>
      <p class="errore-login" id="msgLogin"${state.msgLogin ? '' : ' hidden'}>${esc(state.msgLogin)}</p>
      <div class="oppure"><span>oppure</span></div>
      <form id="formLogin">
        <label class="campo">Email<input name="email" type="email" autocomplete="email" required></label>
        <label class="campo">Password<input name="password" type="password" autocomplete="current-password" minlength="6" required></label>
        <button class="btn primario largo" type="submit">Accedi</button>
      </form>
      <p class="login-link">
        <button class="link" data-a="reset">Password dimenticata?</button>
      </p>
    </div>
  </div>`;
}

// Scheda Movimenti: in alto si sceglie tra l'elenco dei movimenti e il report.
function vistaMovimentiReport() {
  const seg = (id, nome) => `<button class="chip${state.sezMov === id ? ' attivo' : ''}" data-a="sezMov" data-v="${id}">${nome}</button>`;
  return `<div class="chips segmenti sezioni">${seg('elenco', 'Elenco')}${seg('report', 'Report')}</div>
    ${state.sezMov === 'report' ? vistaReport() : vistaMovimenti()}`;
}

const VISTE = { riepilogo: vistaRiepilogo, movimenti: vistaMovimentiReport, turni: vistaTurni, veicolo: vistaVeicolo, scadenze: vistaScadenze, altro: vistaAltro };
const TAB = [['riepilogo', 'Riepilogo'], ['movimenti', 'Movimenti'], ['turni', 'Turni'], ['veicolo', 'Veicolo'], ['scadenze', 'Scadenze'], ['altro', 'Altro']];

function render() {
  const app = $('#app');
  if (!state.pronto) return;
  if (!state.user) { app.innerHTML = vistaLogin(); return; }
  const conPeriodo = ['riepilogo', 'movimenti', 'veicolo'].includes(state.tab) || (state.tab === 'turni' && turni.profiloCompleto(profiloTurno()));
  // Il tasto + registra un movimento: sta solo nelle schede dei movimenti, altrove coprirebbe i contenuti.
  const conPiu = ['riepilogo', 'movimenti'].includes(state.tab);
  app.innerHTML = `
    <header class="testata">
      <div class="logo"><span>TAXI</span>Conto</div>
      ${conPeriodo ? `<div class="periodo">
        <button data-a="periodo" data-d="-1" aria-label="Periodo precedente">‹</button>
        <b>${etichettaPeriodo()}</b>
        <button data-a="periodo" data-d="1" aria-label="Periodo successivo">›</button>
      </div>` : ''}
    </header>
    ${state.user.local ? '<div class="avviso">Modalità demo: i dati sono salvati solo su questo dispositivo.</div>' : ''}
    <main>${VISTE[state.tab]()}</main>
    ${conPiu ? '<button class="fab" data-a="nuovoMov" aria-label="Aggiungi movimento">+</button>' : ''}
    <nav class="tab">${TAB.map(([id, nome]) => `<button class="${state.tab === id ? 'attivo' : ''}" data-a="tab" data-t="${id}">${icona(id)}<span>${nome}</span></button>`).join('')}</nav>`;
}

/* ---------- Finestre di inserimento ---------- */
// Ultimo pagamento e ultima categoria usati per ogni tipo di movimento, ricordati su questo dispositivo:
// un nuovo movimento parte da lì, così nella maggior parte dei casi basta scrivere l'importo.
const CHIAVE_ULTIMI = 'taxiconto:ultimi';
function ultimi(tipo) {
  try { return JSON.parse(localStorage.getItem(CHIAVE_ULTIMI))?.[tipo] || {}; } catch { return {}; }
}
function ricordaUltimi(tipo, scelte) {
  try {
    const tutti = JSON.parse(localStorage.getItem(CHIAVE_ULTIMI)) || {};
    localStorage.setItem(CHIAVE_ULTIMI, JSON.stringify({ ...tutti, [tipo]: scelte }));
  } catch { /* memoria del browser non disponibile */ }
}

function impostaTipo(form, tipo, categoria, metodo) {
  const categorie = tipo === 'incasso' ? CAT_INCASSI : CAT_SPESE;
  const metodi = tipo === 'incasso' ? metodiIncasso() : METODI_SPESE;
  // Senza una scelta già fatta si parte dall'ultima usata, se è ancora in elenco.
  const u = ultimi(tipo);
  categoria ||= categorie.includes(u.categoria) ? u.categoria : categorie[0];
  metodo ||= metodi.includes(u.metodo) ? u.metodo : metodi[0];
  form.categoria.innerHTML = opzioni(categorie, categoria);
  // Il pagamento si sceglie con un tocco. Un movimento vecchio può avere un tipo non più in elenco: lo si conserva.
  $('#sceltaMetodo').innerHTML = (metodi.includes(metodo) ? metodi : [...metodi, metodo])
    .map((v) => `<label><input type="radio" name="metodo" value="${esc(v)}"${v === metodo ? ' checked' : ''}><span>${esc(v)}</span></label>`).join('');
  $('#soloIncasso').hidden = tipo !== 'incasso';
  campiVeicolo(form);
}
// Litri e km del contachilometri: solo per le spese di carburante, manutenzione e gomme.
function campiVeicolo(form) {
  const cat = form.categoria.value, spesa = form.tipo.value === 'spesa';
  $('#soloVeicolo').hidden = !(spesa && (cat === CAT_CARBURANTE || CAT_INTERVENTI.includes(cat)));
  $('#campoQuantita').hidden = cat !== CAT_CARBURANTE;
  $('#etichettaQuantita').textContent = { L: 'Litri', kWh: 'kWh', kg: 'Kg' }[unitaCarburante()];
}

function apriMov(m) {
  const f = $('#formMov');
  f.reset();
  const tipo = m?.tipo || 'incasso';
  f.docId.value = m?.id || '';
  f.tipo.value = tipo;
  impostaTipo(f, tipo, m?.categoria, m?.metodo);
  f.importo.value = m ? String(m.importo).replace('.', ',') : '';
  // Nel riepilogo giornaliero un nuovo movimento parte dal giorno che si sta guardando.
  f.data.value = m?.data || (state.tab === 'riepilogo' && state.vista === 'giorno' ? state.giorno : oggi());
  f.corse.value = m?.corse || '';
  f.km.value = m?.km || '';
  f.litri.value = m?.litri ? String(m.litri).replace('.', ',') : '';
  f.kmVeicolo.value = m?.kmVeicolo || '';
  f.note.value = m?.note || '';
  $('#movTitolo').textContent = m ? 'Modifica movimento' : 'Nuovo movimento';
  $('#btnEliminaMov').hidden = !m;
  $('#btnSalvaAncora').hidden = !!m;
  $('#dlgMov').showModal();
  if (!m) f.importo.focus();
}

function apriScad(s) {
  const f = $('#formScad');
  f.reset();
  f.docId.value = s?.id || '';
  f.titolo.value = s?.titolo || '';
  f.data.value = s?.data || oggi();
  f.importo.value = s?.importo ? String(s.importo).replace('.', ',') : '';
  f.ripeti.value = s?.ripeti || 'mai';
  f.categoria.innerHTML = opzioni(CAT_SPESE, s?.categoria || 'Altro');
  f.note.value = s?.note || '';
  $('#scadTitolo').textContent = s ? 'Modifica scadenza' : 'Nuova scadenza';
  $('#btnEliminaScad').hidden = !s;
  $('#dlgScad').showModal();
}

// Finestra di un intervento: i = quello da modificare; base = valori di partenza per uno nuovo
// (dal promemoria "Fatto" o da una spesa già registrata, con il suo movId).
function apriIntervento(i, base = {}) {
  const f = $('#formIntervento'), v = i || base, fatti = v.lavori || [];
  f.reset();
  f.docId.value = i?.id || '';
  f.movId.value = v.movId || '';
  // Oltre ai lavori tipici si propongono i nomi dei promemoria, così segnandoli si aggiornano da soli.
  const lavori = man.unisciLavori(man.LAVORI, (veicolo().promemoria || []).map((p) => p.nome), fatti);
  $('#sceltaLavori').innerHTML = lavori.map((l) => `<label><input type="checkbox" name="lavoro" value="${esc(l)}"${man.haLavoro({ lavori: fatti }, l) ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('');
  f.data.value = v.data || oggi();
  f.km.value = v.km || (i || base.movId ? '' : kmAttuali() || '');
  f.importo.value = v.importo ? String(v.importo).replace('.', ',') : '';
  f.metodo.innerHTML = opzioni([...new Set([...METODI_SPESE, v.metodo].filter(Boolean))], v.metodo || ultimi('spesa').metodo);
  f.officina.value = v.officina || '';
  f.note.value = v.note || '';
  $('#intTitolo').textContent = i ? 'Modifica intervento' : 'Nuovo intervento';
  $('#btnEliminaInt').hidden = !i;
  $('#dlgIntervento').showModal();
}

const chiudiDialoghi = () => document.querySelectorAll('dialog[open]').forEach((d) => d.close());

/* ---------- Salvataggi ---------- */
// L'intervento del registro a cui appartiene una spesa, se c'è.
const interventoDi = (movId) => (movId ? state.interventi.find((i) => i.movId === movId) : undefined);
const FORM = {
  // ancora: true con "Salva e nuovo", che lascia la finestra aperta per il movimento successivo.
  formMov(f, ancora = false) {
    const importo = parseImporto(f.importo.value);
    if (!(importo > 0)) { toast('Inserisci un importo valido'); f.importo.focus(); return; }
    if (!f.data.value) { toast('Inserisci la data'); return; }
    const tipo = f.tipo.value;
    const dati = {
      tipo, importo, data: f.data.value, categoria: f.categoria.value, metodo: f.metodo.value,
      corse: tipo === 'incasso' ? Number(f.corse.value) || 0 : 0,
      km: tipo === 'incasso' ? Number(f.km.value) || 0 : 0,
      note: f.note.value.trim(),
    };
    // Dati del veicolo, solo dove i campi sono visibili.
    const conKm = tipo === 'spesa' && (dati.categoria === CAT_CARBURANTE || CAT_INTERVENTI.includes(dati.categoria));
    const litri = conKm && dati.categoria === CAT_CARBURANTE && f.litri.value.trim() ? parseQuantita(f.litri.value) : 0;
    if (Number.isNaN(litri) || litri < 0) { toast('Quantità non valida'); f.litri.focus(); return; }
    dati.litri = litri;
    dati.kmVeicolo = conKm ? Math.round(Number(f.kmVeicolo.value)) || 0 : 0;
    // Un contachilometri più alto di quello salvato aggiorna i km del veicolo.
    if (dati.kmVeicolo > kmAttuali()) salvaVeicolo({ km: dati.kmVeicolo, kmData: dati.data });
    (f.docId.value ? store.update('movimenti', f.docId.value, dati) : store.add('movimenti', dati)).catch(errore);
    // Se è la spesa di un intervento, il registro di manutenzione resta allineato.
    const intervento = interventoDi(f.docId.value);
    if (intervento) {
      store.update('interventi', intervento.id, tipo === 'spesa'
        ? { importo, data: dati.data, metodo: dati.metodo, categoria: dati.categoria, ...(dati.kmVeicolo ? { km: dati.kmVeicolo } : {}) }
        : { importo: 0, movId: '' }).catch(errore);
    }
    if (!f.docId.value) ricordaUltimi(tipo, { categoria: dati.categoria, metodo: dati.metodo });
    if (ancora) {
      // Restano tipo, data, pagamento e categoria: per il prossimo basta l'importo.
      ['importo', 'corse', 'km', 'litri', 'kmVeicolo', 'note'].forEach((n) => { f[n].value = ''; });
      f.importo.focus();
    } else chiudiDialoghi();
    toast(tipo === 'incasso' ? 'Incasso salvato' : 'Spesa salvata');
    // Porta la vista sul giorno e sul mese del movimento, così si vede subito.
    const [a, m] = dati.data.split('-').map(Number);
    if (a !== state.anno || !inReport()) {
      vaiA(a, m - 1);
      state.giorno = dati.data;
      render();
    }
  },

  formIntervento(f) {
    const lavori = man.unisciLavori([...f.querySelectorAll('[name=lavoro]:checked')].map((x) => x.value), f.altro.value.split(','));
    if (!lavori.length) { toast('Indica almeno un lavoro fatto'); f.altro.focus(); return; }
    if (!f.data.value) { toast('Inserisci la data'); f.data.focus(); return; }
    const km = f.km.value.trim() ? Math.round(Number(f.km.value)) : 0;
    if (!(km >= 0)) { toast('Km non validi'); f.km.focus(); return; }
    const importo = f.importo.value.trim() ? parseImporto(f.importo.value) : 0;
    if (Number.isNaN(importo) || importo < 0) { toast('Costo non valido'); f.importo.focus(); return; }
    const prima = state.interventi.find((x) => x.id === f.docId.value);
    const spesa = state.mov.find((m) => m.id === f.movId.value);
    let movId = f.movId.value;
    if (movId && !importo && !confirm('Senza costo la spesa collegata viene eliminata dai movimenti. Continuare?')) return;
    const dati = {
      data: f.data.value, km, lavori, officina: f.officina.value.trim(), note: f.note.value.trim(), importo, metodo: f.metodo.value,
      // La categoria di una spesa che c'è già non si cambia: può essere stata scelta a mano.
      categoria: (movId && (prima?.categoria || spesa?.categoria)) || man.categoriaSpesa(lavori),
    };
    if (importo) {
      const mov = { tipo: 'spesa', importo, data: dati.data, categoria: dati.categoria, metodo: dati.metodo, kmVeicolo: km };
      const testo = man.descrizione(dati);
      if (movId) {
        // Le note della spesa si riscrivono solo se erano vuote o se sono cambiati lavori o officina.
        if (prima ? man.descrizione(prima) !== testo : !spesa?.note) mov.note = testo;
        store.set('movimenti', movId, mov).catch(errore);
      } else {
        movId = store.newId();
        store.crea('movimenti', movId, { ...mov, note: testo, corse: 0, km: 0, litri: 0 }).catch(errore);
      }
    } else if (movId) {
      store.remove('movimenti', movId).catch(errore);
      movId = '';
    }
    dati.movId = movId;
    (prima ? store.update('interventi', prima.id, dati) : store.add('interventi', dati)).catch(errore);
    if (km > kmAttuali()) salvaVeicolo({ km, kmData: dati.data });
    chiudiDialoghi();
    toast(importo ? 'Intervento salvato, con la spesa nei movimenti' : 'Intervento salvato');
  },

  formScad(f) {
    const titolo = f.titolo.value.trim();
    if (!titolo || !f.data.value) { toast('Inserisci titolo e data'); return; }
    const importo = f.importo.value.trim() ? parseImporto(f.importo.value) : 0;
    if (Number.isNaN(importo) || importo < 0) { toast('Importo non valido'); return; }
    const dati = { titolo, data: f.data.value, importo, ripeti: f.ripeti.value, categoria: f.categoria.value, note: f.note.value.trim() };
    (f.docId.value ? store.update('scadenze', f.docId.value, dati) : store.add('scadenze', { ...dati, fatta: false })).catch(errore);
    chiudiDialoghi();
    toast('Scadenza salvata');
  },

  formUtente(f) {
    const email = f.email.value.trim().toLowerCase(), nome = f.nome.value.trim();
    if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)) { toast('Email non valida'); f.email.focus(); return; }
    if (state.utenti.some((u) => u.id === email)) { toast('Questa email è già autorizzata'); return; }
    store.comune.set('autorizzati', email, { nome, aggiunto: oggi() }).then(() => toast('Utente autorizzato')).catch(erroreUtenti);
  },
  formObiettivo(f) {
    const v = f.obiettivo.value.trim() ? parseImporto(f.obiettivo.value) : 0;
    if (Number.isNaN(v) || v < 0) { toast('Importo non valido'); return; }
    store.set('impostazioni', 'main', { obiettivo: v }).catch(errore);
    toast(v ? 'Obiettivo salvato' : 'Obiettivo rimosso');
  },

  formKm(f) {
    const km = Math.round(Number(f.km.value));
    if (!(km > 0)) { toast('Inserisci i km del contachilometri'); f.km.focus(); return; }
    if (km < kmAttuali() && !confirm(`I km indicati (${num(km)}) sono meno di quelli salvati (${num(kmAttuali())}). Correggere comunque?`)) return;
    salvaVeicolo({ km, kmData: oggi() });
    toast('Km aggiornati');
  },
  formVeicolo(f) {
    state.veicoloAperto = false;
    salvaVeicolo({ modello: f.modello.value.trim(), targa: f.targa.value.trim().toUpperCase().replace(/\s+/g, ''), alimentazione: f.alimentazione.value });
    toast('Veicolo salvato');
    render();
  },
  formPromemoria(f) {
    const nome = f.nome.value.trim(), ogni = Math.round(Number(f.ogni.value));
    const ultimo = f.ultimo.value.trim() ? Math.round(Number(f.ultimo.value)) : kmAttuali();
    if (!nome) { toast('Scrivi il nome dell\'intervento'); f.nome.focus(); return; }
    if (!(ogni > 0)) { toast('Indica ogni quanti km va fatto'); f.ogni.focus(); return; }
    if (!(ultimo >= 0)) { toast('Km non validi'); f.ultimo.focus(); return; }
    salvaVeicolo({ promemoria: [...(veicolo().promemoria || []), { nome, ogni, ultimo }] });
    toast('Promemoria aggiunto');
  },
  formScambio(f) {
    const p = profiloTurno(), sabato = f.sabato.value, turno = Number(f.turno.value);
    const testo = f.licenza.value.trim(), licenza = testo ? Number(testo) : 0;
    if (!turno) { toast('Scegli il turno che farai'); f.turno.focus(); return; }
    if (testo && !(Number.isInteger(licenza) && licenza > 0)) { toast('Numero di licenza non valido'); f.licenza.focus(); return; }
    const mio = turni.turnoDel(sabato, { ...p, scambi: [] });
    if (!mio) { toast('Settimana fuori dal prospetto'); return; }
    if (mio.tabella === turno) { toast(`Quella settimana hai già il T${turno} in tabella`); f.turno.focus(); return; }
    const avvisi = turni.avvisiScambio(p, sabato, turno, licenza);
    if (avvisi.length && !confirm(`${avvisi.join('\n\n')}\n\nSalvare lo scambio?`)) return;
    const voce = { sabato, turno };
    if (licenza) voce.licenza = licenza;
    if (f.nota.value.trim()) voce.nota = f.nota.value.trim();
    if (scambi().some((x) => x.sabato === sabato && x.cambio)) { toast('Quella settimana hai già un cambio concordato con un collega'); return; }
    const c = scambiMiei().some((x) => x.sabato === sabato);
    // Uno scambio per settimana: quello nuovo sostituisce l'eventuale precedente.
    store.set('impostazioni', 'main', { scambi: [...scambiMiei().filter((x) => x.sabato !== sabato), voce] }).catch(errore);
    state.giornoTurni = sabato;
    state.moduloTurni = '';
    render();
    toast(c ? 'Scambio aggiornato' : 'Scambio salvato');
  },
  formCambio(f) {
    const p = profiloTurno(), sabato = f.sabato.value, cerca = Number(f.cerca.value) || 0;
    const nome = f.nome.value.trim();
    if (!nome) { toast('Scrivi il tuo nome: lo vedono i colleghi'); f.nome.focus(); return; }
    const mio = turni.turnoDel(sabato, { ...p, scambi: [] });
    if (!mio) { toast('Settimana fuori dal prospetto'); return; }
    if (cerca === mio.tabella) { toast(`Quella settimana hai già il T${cerca} in tabella`); f.cerca.focus(); return; }
    if (scambi().some((x) => x.sabato === sabato)) { toast('Quella settimana hai già uno scambio'); return; }
    if (state.cambi.some((c) => c.da === state.user.uid && c.sabato === sabato && c.stato === 'aperta')) { toast('Hai già una proposta per quella settimana'); return; }
    if (nome !== state.imp.nome) store.set('impostazioni', 'main', { nome }).catch(errore);
    store.comune.add('cambi', {
      da: state.user.uid, daNome: nome, daLicenza: p.licenza, daMu: !!p.mu, daTurno: mio.tabella,
      sabato, cerca, nota: f.nota.value.trim(), stato: 'aperta',
    }).catch(erroreCambi);
    state.moduloTurni = '';
    render();
    toast('Proposta pubblicata');
  },
  formTurno(f) {
    const tipo = f.tipo.value, gruppo = Number(f.gruppo.value) || 0;
    const testo = f.licenza.value.trim();
    const licenza = testo ? Number(testo) : 0;
    if (testo && !(Number.isInteger(licenza) && licenza > 0)) { toast('Numero di licenza non valido'); f.licenza.focus(); return; }
    if (tipo === 'ordinario' && !gruppo) { toast('Scegli il gruppo'); f.gruppo.focus(); return; }
    if ((tipo === 'mattina' || tipo === 'pomeriggio') && !licenza) { toast('Per il turno fisso serve il numero di licenza (pari o dispari)'); f.licenza.focus(); return; }
    if (tipo && tipo !== 'ordinario' && f.scade.value && !gruppo) { toast('Scegli il gruppo a cui torni dopo la scadenza'); f.gruppo.focus(); return; }
    store.set('impostazioni', 'main', { turno: { tipo, gruppo, licenza, mu: f.mu.checked, scade: tipo ? f.scade.value : '' } }).catch(errore);
    toast(tipo ? 'Turno salvato' : 'Turno rimosso');
  },

  formMetodo(f) {
    const nome = f.nome.value.trim().replace(/\s+/g, ' ');
    if (!nome) { toast('Scrivi il nome del tipo di pagamento'); f.nome.focus(); return; }
    const lista = metodiIncasso();
    if (lista.some((m) => m.toLowerCase() === nome.toLowerCase())) { toast(`"${nome}" c'è già`); return; }
    salvaMetodi([...lista, nome]);
    toast(`Aggiunto ${nome}`);
  },

  formLogin(f) {
    store.signInEmail(f.email.value.trim(), f.password.value).catch(erroreAuth);
  },
};

const ERR_AUTH = {
  'auth/invalid-credential': 'Email o password non corretti.',
  'auth/wrong-password': 'Password non corretta.',
  'auth/user-not-found': 'Nessun account con questa email.',
  'auth/email-already-in-use': 'Esiste già un account con questa email.',
  'auth/weak-password': 'La password deve avere almeno 6 caratteri.',
  'auth/invalid-email': 'Email non valida.',
  'auth/popup-closed-by-user': 'Accesso annullato.',
  'auth/popup-blocked': 'Il browser ha bloccato la finestra di accesso: consenti i popup e riprova.',
  'auth/unauthorized-domain': 'Dominio non autorizzato: aggiungilo in Firebase > Authentication > Impostazioni > Domini autorizzati.',
  'auth/operation-not-allowed': 'Metodo di accesso non attivo: abilitalo in Firebase > Authentication.',
  'auth/admin-restricted-operation': 'Accesso riservato: questo account non è abilitato.',
  'auth/user-disabled': 'Questo account è stato disattivato.',
  'auth/network-request-failed': 'Connessione assente.',
};
const erroreAuth = (e) => {
  console.error(e);
  // Messaggio fisso nella schermata di accesso, con il codice tecnico per la diagnosi.
  state.msgLogin = `${ERR_AUTH[e.code] || 'Errore: ' + e.message} (${e.code || 'errore'})`;
  const el = $('#msgLogin');
  if (el) { el.textContent = state.msgLogin; el.hidden = false; }
};

const proprietario = () => state.user?.uid === UID_PROPRIETARIO;
const sviluppo = () => !!state.user && UID_SVILUPPO.includes(state.user.uid);

// Storico finto di manutenzione, due anni fino a oggi: [mesi fa, lavori, officina, note, costo, pagamento].
const STORICO_DEMO = [
  [23, ['Tagliando', 'Cambio olio', 'Filtri'], 'Officina Rossi', 'Olio 0W-20', 210, 'POS / carta'],
  [22, ['Tassametro'], 'Tassametri Roma', 'Installazione e piombatura', 180, 'Contanti'],
  [19, ['Tagliando', 'Cambio olio'], 'Officina Rossi', '', 165, 'POS / carta'],
  [17, ['Freni anteriori'], 'Officina Rossi', 'Pastiglie', 140, 'Contanti'],
  [15, ['Tagliando', 'Cambio olio', 'Filtri'], 'Officina Rossi', 'Anche filtro abitacolo', 225, 'POS / carta'],
  [14, ['Gomme'], 'Gommista Tuscolana', '4 gomme 205/55 R16, equilibratura e convergenza', 420, 'POS / carta'],
  [12, ['Climatizzatore'], 'Officina Rossi', 'Ricarica gas e igienizzazione', 90, 'Contanti'],
  [11, ['Tagliando', 'Cambio olio'], 'Officina Rossi', '', 170, 'POS / carta'],
  [10, ['Batteria'], 'Concessionaria', 'Batteria 12 V sostituita in garanzia', 0, 'Contanti'],
  [9, ['Carrozzeria'], 'Carrozzeria Appia', 'Paraurti posteriore', 350, 'Bonifico'],
  [7, ['Tagliando', 'Cambio olio', 'Filtri'], 'Officina Rossi', '', 235, 'POS / carta'],
  [6, ['Freni anteriori', 'Freni posteriori'], 'Officina Rossi', 'Dischi e pastiglie davanti, pastiglie dietro', 390, 'POS / carta'],
  [5, ['Luci'], '', 'Lampadina anabbagliante cambiata da me', 12, 'Contanti'],
  [4, ['Revisione'], 'Centro revisioni', 'Esito regolare', 79, 'POS / carta'],
  [3, ['Tagliando', 'Cambio olio'], 'Officina Rossi', '', 180, 'POS / carta'],
  [2, ['Ammortizzatori'], 'Officina Rossi', 'Anteriori, garanzia 2 anni', 460, 'Bonifico'],
  [1, ['Inversione gomme'], 'Gommista Tuscolana', '', 0, 'Contanti'],
];
// Gli id sono fissi: caricandolo di nuovo si riscrivono gli stessi interventi, senza doppioni.
function storicoDemo(km) {
  const alMese = Math.min(3800, km / 25);
  STORICO_DEMO.forEach(([mesi, lavori, officina, note, importo, metodo], n) => {
    const movId = importo ? `demo-spesa-${n}` : '';
    const i = { data: aggiungiMesi(oggi(), -mesi), km: Math.round((km - mesi * alMese) / 10) * 10, lavori, officina, note, importo, metodo, categoria: man.categoriaSpesa(lavori), movId };
    if (movId) store.set('movimenti', movId, { tipo: 'spesa', data: i.data, importo, categoria: i.categoria, metodo, corse: 0, km: 0, litri: 0, kmVeicolo: i.km, note: man.descrizione(i) }).catch(errore);
    store.set('interventi', `demo-intervento-${n}`, i).catch(errore);
  });
}

function datiDemo() {
  const scegli = (l) => l[Math.floor(Math.random() * l.length)];
  const caso = (a, b) => Math.round((a + Math.random() * (b - a)) * 100) / 100;
  for (let g = 75; g >= 0; g--) {
    const d = new Date(); d.setDate(d.getDate() - g);
    const data = ymd(d);
    if (d.getDay() === 0 || Math.random() < 0.1) continue; // riposo
    const corse = Math.round(caso(7, 15));
    store.add('movimenti', { tipo: 'incasso', data, importo: caso(70, 140), categoria: CAT_INCASSI[0], metodo: 'Contanti', corse: Math.ceil(corse / 2), km: caso(50, 90), note: '' });
    store.add('movimenti', { tipo: 'incasso', data, importo: caso(50, 120), categoria: CAT_INCASSI[0], metodo: 'POS / carta', corse: Math.floor(corse / 2), km: caso(40, 80), note: '' });
    // Una o due corse al giorno arrivate da app, radiotaxi o convenzioni.
    for (let n = Math.random() < 0.5 ? 1 : 2; n > 0; n--) {
      const metodo = scegli(['itTaxi', 'Voucher', 'Uber', 'Freenow', 'Bolt']);
      const categoria = metodo === 'itTaxi' ? CAT_INCASSI[1] : metodo === 'Voucher' ? CAT_INCASSI[3] : CAT_INCASSI[2];
      store.add('movimenti', { tipo: 'incasso', data, importo: caso(12, 45), categoria, metodo, corse: 1, km: caso(5, 20), note: '' });
    }
    if (g % 3 === 0) {
      const importo = caso(45, 75);
      store.add('movimenti', { tipo: 'spesa', data, importo, categoria: CAT_SPESE[0], metodo: 'POS / carta', corse: 0, km: 0, note: '', litri: Math.round((importo / 1.79) * 100) / 100, kmVeicolo: 96000 - g * 140 });
    }
    if (g % 10 === 0) store.add('movimenti', { tipo: 'spesa', data, importo: caso(10, 18), categoria: 'Lavaggio', metodo: 'Contanti', corse: 0, km: 0, note: '' });
    if (d.getDate() === 5) {
      store.add('movimenti', { tipo: 'spesa', data, importo: 160, categoria: 'Radiotaxi / cooperativa', metodo: 'Bonifico', corse: 0, km: 0, note: 'Quota mensile' });
      store.add('movimenti', { tipo: 'spesa', data, importo: 420, categoria: 'Rata / leasing auto', metodo: 'Bonifico', corse: 0, km: 0, note: '' });
    }
  }
  store.set('impostazioni', 'main', { veicolo: { modello: 'Toyota Corolla', targa: 'AB123CD', alimentazione: 'Ibrida', km: 96000, kmData: oggi(), promemoria: [{ nome: 'Tagliando', ogni: 15000, ultimo: 81800 }, { nome: 'Gomme', ogni: 40000, ultimo: 70000 }] } });
  storicoDemo(96000);
  store.add('scadenze', { titolo: 'Assicurazione RC', data: aggiungiMesi(oggi(), 1), importo: 1850, ripeti: 'annuale', categoria: 'Assicurazione', note: '', fatta: false });
  store.add('scadenze', { titolo: 'Verifica tassametro', data: aggiungiMesi(oggi(), 4), importo: 0, ripeti: 'annuale', categoria: 'Altro', note: '', fatta: false });
  const d = new Date(); d.setDate(d.getDate() + 12);
  store.add('scadenze', { titolo: 'Contributi INPS', data: ymd(d), importo: 1100, ripeti: 'trimestrale', categoria: 'Contributi INPS', note: '', fatta: false });
}

/* ---------- Azioni ---------- */
const salvaMetodi = (metodi) => store.set('impostazioni', 'main', { metodi }).catch(errore);

// Calendario dei turni: il mese prima (d = -1) o dopo (d = 1) quello mostrato, come "2027-03";
// vuoto se è fuori dal periodo del prospetto.
function meseVicino(d) {
  const [a, m] = giornoTurni().split('-').map(Number), primo = new Date(a, m - 1 + d, 1);
  const pref = `${primo.getFullYear()}-${pad(primo.getMonth() + 1)}`;
  return pref < turni.INIZIO.slice(0, 7) || pref > turni.FINE.slice(0, 7) ? '' : pref;
}
// Passa a quel mese: resta scelto oggi, se c'è, altrimenti il primo giorno.
function meseTurni(d) {
  const pref = meseVicino(d);
  if (!pref) return;
  const g = oggi().startsWith(pref) ? oggi() : `${pref}-01`;
  state.giornoTurni = g < turni.INIZIO ? turni.INIZIO : g > turni.FINE ? turni.FINE : g;
  render();
}
// Lo stesso, ma facendo scorrere la griglia fino al mese nuovo (d = 0 la riporta al suo posto).
// daPx è lo spostamento già fatto col dito, da cui parte l'animazione.
let scorre = false;
function scorriMese(d, daPx = 0) {
  const pista = $('.cal-pista'), box = pista?.parentElement;
  if (d && !meseVicino(d)) d = 0;
  if (!pista || matchMedia('(prefers-reduced-motion: reduce)').matches || (!d && !daPx)) { if (d) meseTurni(d); else if (pista) pista.style.transform = ''; return; }
  if (scorre) return;
  scorre = true;
  // L'altezza segue il mese di arrivo, che può avere una riga in più o in meno.
  box.style.height = `${box.offsetHeight}px`;
  pista.style.transform = `translateX(calc(-100% + ${daPx}px))`;
  pista.offsetWidth; // fissa il punto di partenza prima di animare
  pista.classList.add('animata');
  box.classList.add('animata');
  pista.style.transform = `translateX(${-100 * (1 + d)}%)`;
  box.style.height = `${pista.children[1 + d].firstElementChild.offsetHeight}px`;
  let fatto = false;
  const fine = () => {
    if (fatto) return;
    fatto = true; scorre = false;
    if (d) meseTurni(d);
    else if (pista.isConnected) { pista.classList.remove('animata'); box.classList.remove('animata'); pista.style.transform = ''; box.style.height = ''; }
  };
  pista.addEventListener('transitionend', (e) => { if (e.target === pista && e.propertyName === 'transform') fine(); });
  setTimeout(fine, 400);
}

const AZIONI = {
  tab(el) { state.tab = el.dataset.t; if (el.dataset.g) state.giornoTurni = el.dataset.g; render(); window.scrollTo(0, 0); },
  settimanaVai(el) { state.giornoTurni = el.dataset.s; render(); window.scrollTo(0, 0); },
  // Apre (o richiude) uno dei due moduli della scheda Turni e lo porta in vista.
  moduloTurni(el) {
    state.moduloTurni = state.moduloTurni === el.dataset.m ? '' : el.dataset.m;
    render();
    const modulo = $(state.moduloTurni === 'cambio' ? '#formCambio' : '#formScambio');
    if (state.moduloTurni && modulo) modulo.scrollIntoView({ block: 'center', behavior: 'smooth' });
  },
  cambioAccetta(el) {
    const c = state.cambi.find((x) => x.id === el.dataset.id), p = profiloTurno(), io = state.user.uid;
    if (!c) return;
    const no = turni.motivoNoCambio(c, p, io);
    if (no) { toast(no); return; }
    const nome = nomeMio() || (prompt('Il tuo nome (lo vede il collega):') || '').trim();
    if (!nome) return;
    const mio = turni.turnoDel(c.sabato, { ...p, scambi: [] });
    const avvisi = turni.avvisiScambio(p, c.sabato, c.daTurno, c.daLicenza, !!c.daMu);
    const testo = `Settimana ${etichettaSett(c.sabato)}: fai il T${c.daTurno} ${turni.NOME_TURNO[c.daTurno]} di ${c.daNome || 'un collega'} e cedi il tuo T${mio.tabella} ${turni.NOME_TURNO[mio.tabella]}.`;
    if (!confirm(`${testo}${avvisi.length ? `\n\n${avvisi.join('\n\n')}` : ''}\n\nAccettare il cambio?`)) return;
    if (nome !== state.imp.nome) store.set('impostazioni', 'main', { nome }).catch(errore);
    state.giornoTurni = c.sabato;
    store.comune.update('cambi', c.id, {
      stato: 'accettata', con: io, conNome: nome, conLicenza: p.licenza, conMu: !!p.mu, conTurno: mio.tabella,
    }).catch(erroreCambi);
    toast('Cambio accettato');
  },
  cambioCondividi(el) { state.condividi = state.condividi === el.dataset.id ? '' : el.dataset.id; render(); },
  cambioCopia(el) {
    const c = state.cambi.find((x) => x.id === el.dataset.id);
    if (c) navigator.clipboard?.writeText(`${testoCambio(c)}\n${indirizzoApp()}`).then(() => toast('Testo copiato'), () => toast('Copia non riuscita'));
  },
  cambioAltro(el) {
    const c = state.cambi.find((x) => x.id === el.dataset.id);
    if (c) navigator.share({ text: testoCambio(c), url: indirizzoApp() }).catch(() => {});
  },
  cambioAnnulla(el) {
    const c = state.cambi.find((x) => x.id === el.dataset.id);
    if (!c || !confirm(`Annullare il cambio della settimana ${etichettaSett(c.sabato)}? Torna il turno di tabella per tutti e due: avvisa il collega.`)) return;
    store.comune.update('cambi', c.id, { stato: 'annullata', annullataDa: state.user.uid }).catch(erroreCambi);
    toast('Cambio annullato');
  },
  cambioTogli(el) {
    const c = state.cambi.find((x) => x.id === el.dataset.id);
    if (!c || (c.stato === 'aperta' && !confirm('Ritirare la proposta?'))) return;
    store.comune.remove('cambi', c.id).catch(erroreCambi);
  },
  scambioTogli(el) {
    if (!confirm(`Eliminare lo scambio della settimana ${etichettaSett(el.dataset.s)}?`)) return;
    store.set('impostazioni', 'main', { scambi: scambiMiei().filter((x) => x.sabato !== el.dataset.s) }).catch(errore);
  },
  veicoloModifica() { state.veicoloAperto = !state.veicoloAperto; render(); },
  salvaAncora() { FORM.formMov($('#formMov'), true); },
  nuovoRifornimento() {
    apriMov();
    const f = $('#formMov');
    f.tipo.value = 'spesa';
    impostaTipo(f, 'spesa', CAT_CARBURANTE);
  },
  nuovoIntervento() { apriIntervento(null); },
  modIntervento(el) { const i = state.interventi.find((x) => x.id === el.dataset.id); if (i) apriIntervento(i); },
  // Una spesa di manutenzione già nei movimenti entra nel registro: si aggiungono solo i lavori.
  interventoDaSpesa(el) {
    const m = state.mov.find((x) => x.id === el.dataset.id);
    if (!m) return;
    const testo = (m.note || '').toLowerCase();
    apriIntervento(null, {
      movId: m.id, data: m.data, km: m.kmVeicolo, importo: m.importo, metodo: m.metodo, note: m.note,
      lavori: man.LAVORI.filter((l) => testo.includes(l.toLowerCase())),
    });
  },
  eliminaIntervento() {
    const i = state.interventi.find((x) => x.id === $('#formIntervento').docId.value);
    if (!i || !confirm(i.movId ? `Eliminare l'intervento e la sua spesa di ${fmt(i.importo)} nei movimenti?` : 'Eliminare questo intervento?')) return;
    if (i.movId) store.remove('movimenti', i.movId).catch(errore);
    store.remove('interventi', i.id).catch(errore);
    chiudiDialoghi(); toast('Intervento eliminato');
  },
  utenteTogli(el) {
    const u = state.utenti.find((x) => x.id === el.dataset.id);
    if (!u || !confirm(`Togliere l'accesso a ${u.id}? I suoi dati non vengono cancellati.`)) return;
    store.comune.remove('autorizzati', u.id).then(() => toast('Accesso tolto')).catch(erroreUtenti);
  },
  registroTutto() { state.registroTutto = !state.registroTutto; render(); },
  // "Fatto" su un promemoria: si registra l'intervento, e il promemoria riparte dai suoi km.
  promemoriaFatto(el) {
    const p = (veicolo().promemoria || [])[Number(el.dataset.i)];
    if (p) apriIntervento(null, { lavori: [p.nome] });
  },
  promemoriaTogli(el) {
    const lista = [...(veicolo().promemoria || [])], p = lista[Number(el.dataset.i)];
    if (!p || !confirm(`Eliminare il promemoria "${p.nome}"?`)) return;
    lista.splice(Number(el.dataset.i), 1);
    salvaVeicolo({ promemoria: lista });
  },
  sezMov(el) { state.sezMov = el.dataset.v; render(); window.scrollTo(0, 0); },
  periodo(el) {
    const d = Number(el.dataset.d);
    if (state.tab === 'turni') {
      scorriMese(d);
      return;
    }
    // Il passo dipende dal periodo scelto nella scheda aperta (mese nei movimenti).
    const passo = vistaCorrente();
    if (passo === 'giorno') {
      const g = parseYmd(state.giorno);
      g.setDate(g.getDate() + d);
      state.giorno = ymd(g);
      vaiA(g.getFullYear(), g.getMonth());
    } else {
      vaiA(state.anno, state.mese + d * { mese: 1, trimestre: 3, anno: 12 }[passo]);
      allineaGiorno();
    }
    render();
  },
  metodoApri(el) {
    const nome = metodiIncasso()[Number(el.dataset.i)];
    const t = state.imp.commissioni?.[nome];
    state.bozzaMetodo = state.bozzaMetodo?.nome === nome ? null : {
      nome, perc: t ? String(t).replace('.', ',') : '',
      fissi: fissiDi(nome).map((c) => ({ nome: c.nome || '', importo: String(c.importo).replace('.', ','), ogni: c.ogni, dal: c.dal || oggi() })),
    };
    render();
  },
  // Un nuovo costo fisso parte da oggi: la data si può cambiare.
  fissoAggiungi() { state.bozzaMetodo?.fissi.push({ nome: '', importo: '', ogni: 'mese', dal: oggi() }); render(); },
  fissoTogli(el) { state.bozzaMetodo?.fissi.splice(Number(el.dataset.k), 1); render(); },
  metodoSalva() {
    const b = state.bozzaMetodo;
    if (!b) return;
    const perc = b.perc.trim() ? parseImporto(b.perc.replace('%', '')) : 0;
    if (Number.isNaN(perc) || perc < 0 || perc > 100) { toast('Percentuale non valida (da 0 a 100)'); return; }
    const fissi = [];
    for (const c of b.fissi) {
      const importo = parseImporto(String(c.importo).replace('€', ''));
      if (!(importo > 0)) { toast('Indica l\'importo di ogni costo fisso, oppure eliminalo'); return; }
      const voce = { importo, ogni: c.ogni };
      if (c.nome.trim()) voce.nome = c.nome.trim();
      if (PASSO_FISSO[c.ogni]) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(c.dal || '')) { toast('Indica da quando parte il costo fisso'); return; }
        voce.dal = c.dal;
      }
      fissi.push(voce);
    }
    store.set('impostazioni', 'main', {
      commissioni: { ...(state.imp.commissioni || {}), [b.nome]: perc },
      fissi: { ...(state.imp.fissi || {}), [b.nome]: fissi },
    }).catch(errore);
    state.bozzaMetodo = null;
    toast(`${b.nome} salvato`);
    render();
  },
  metodoSposta(el) {
    const lista = [...metodiIncasso()], i = Number(el.dataset.i), j = i + Number(el.dataset.d);
    if (j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    salvaMetodi(lista);
  },
  metodoTogli(el) {
    const lista = metodiIncasso(), nome = lista[Number(el.dataset.i)];
    if (lista.length < 2) { toast('Deve restare almeno un tipo di pagamento'); return; }
    if (!confirm(`Togliere "${nome}" dai tipi di pagamento? I movimenti già registrati non cambiano; i suoi costi fissi periodici non verranno più contati.`)) return;
    state.bozzaMetodo = null;
    // Restano percentuale e fissi a corsa (servono ai movimenti già registrati), non i costi periodici.
    store.set('impostazioni', 'main', {
      metodi: lista.filter((m) => m !== nome),
      fissi: { ...(state.imp.fissi || {}), [nome]: fissiDi(nome).filter((c) => c.ogni === 'corsa') },
    }).catch(errore);
  },
  vista(el) { state.vista = el.dataset.v; allineaGiorno(); render(); },
  regola(el) { const i = Number(el.dataset.i); state.regolaAperta = state.regolaAperta === i ? -1 : i; render(); },
  calGiorno(el) { state.giornoTurni = el.dataset.g; render(); },
  calOggi() { state.giornoTurni = ''; render(); },
  dettaglioComm(el) { state.dettaglioComm = state.dettaglioComm === el.dataset.v ? '' : el.dataset.v; render(); },
  vistaReport(el) { state.vistaReport = el.dataset.v; allineaGiorno(); render(); },
  filtro(el) { state.filtro = el.dataset.v; render(); },
  filtroMetodo(el) { state.filtroMetodo = el.dataset.v; render(); },
  vaiMese(el) { state.mese = Number(el.dataset.m); state.vista = 'mese'; allineaGiorno(); state.tab = 'riepilogo'; render(); window.scrollTo(0, 0); },
  chiudi: chiudiDialoghi,

  nuovoMov() { apriMov(null); },
  modMov(el) { const m = state.mov.find((x) => x.id === el.dataset.id); if (m) apriMov(m); },
  eliminaMov() {
    const id = $('#formMov').docId.value;
    const intervento = interventoDi(id);
    if (!id || !confirm(intervento ? 'Eliminare questa spesa? L\'intervento resta nel registro di manutenzione, senza costo.' : 'Eliminare questo movimento?')) return;
    store.remove('movimenti', id).catch(errore);
    if (intervento) store.update('interventi', intervento.id, { importo: 0, movId: '' }).catch(errore);
    chiudiDialoghi(); toast('Movimento eliminato');
  },

  nuovaScad() { apriScad(null); },
  modScad(el) { const s = state.scad.find((x) => x.id === el.dataset.id); if (s) apriScad(s); },
  eliminaScad() {
    const id = $('#formScad').docId.value;
    if (!id || !confirm('Eliminare questa scadenza?')) return;
    store.remove('scadenze', id).catch(errore);
    chiudiDialoghi(); toast('Scadenza eliminata');
  },
  fattaScad(el) {
    const s = state.scad.find((x) => x.id === el.dataset.id);
    if (!s) return;
    if (s.importo > 0 && confirm(`Registrare anche la spesa di ${fmt(s.importo)} nei movimenti di oggi?`)) {
      store.add('movimenti', { tipo: 'spesa', data: oggi(), importo: s.importo, categoria: s.categoria || 'Altro', metodo: 'Bonifico', corse: 0, km: 0, note: s.titolo }).catch(errore);
    }
    const passo = PASSO_MESI[s.ripeti];
    if (passo) {
      const prossima = aggiungiMesi(s.data, passo);
      store.update('scadenze', s.id, { data: prossima }).catch(errore);
      toast(`Fatto. Prossima scadenza: ${dataBreve(prossima)}`);
    } else {
      store.update('scadenze', s.id, { fatta: true }).catch(errore);
      toast('Scadenza completata');
    }
  },

  async esporta(el) {
    const p = periodoReport();
    const r = calcola(movPeriodo(state.vistaReport), state.imp.commissioni || {}, fissiPerCorsa());
    if (!r.righe.length) { toast('Nessun movimento da esportare'); return; }
    const meta = { titolo: p.nome, generato: new Date().toLocaleDateString('it-IT'), account: state.user.local ? '' : state.user.email, unita: unitaCarburante() };
    const nome = `taxiconto-${p.file}`;
    try {
      if (el.dataset.f === 'csv') { scarica(`${nome}.csv`, creaCsv(r, meta), 'text/csv;charset=utf-8'); return; }
      toast('Preparo il file…');
      if (el.dataset.f === 'pdf') scarica(`${nome}.pdf`, await creaPdf(r, meta), 'application/pdf');
      else scarica(`${nome}.xlsx`, await creaExcel(r, meta), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    } catch (e) { console.error(e); toast(e.message || 'Esportazione non riuscita'); }
  },
  async backup() {
    try {
      const [movimenti, scadenze, interventi] = await Promise.all(['movimenti', 'scadenze', 'interventi'].map(store.getAll));
      scarica(`taxiconto-backup-${oggi()}.json`, JSON.stringify({ esportato: new Date().toISOString(), movimenti, scadenze, interventi, impostazioni: state.imp }, null, 2), 'application/json');
    } catch (e) { errore(e); }
  },
  demoStorico() {
    if (!sviluppo() && !state.user?.local) return;
    const km = kmAttuali() || 96000, avuti = veicolo().promemoria || [];
    storicoDemo(km);
    // Si completa il veicolo solo dove manca qualcosa.
    const promemoria = [...avuti, ...[['Tagliando', 15000], ['Gomme', 60000], ['Freni anteriori', 40000]]
      .filter(([nome]) => !avuti.some((p) => man.stessoLavoro(p.nome, nome))).map(([nome, ogni]) => ({ nome, ogni, ultimo: 0 }))];
    salvaVeicolo({ modello: veicolo().modello || 'Toyota Corolla', km, kmData: veicolo().kmData || oggi(), promemoria });
    state.tab = 'veicolo'; render(); window.scrollTo(0, 0);
    toast('Storico di manutenzione caricato');
  },
  demo() { datiDemo(); state.tab = 'riepilogo'; render(); toast('Dati di esempio caricati'); },
  svuota() {
    if (!confirm('Cancellare tutti i dati salvati in questo browser?')) return;
    ['movimenti', 'scadenze', 'interventi', 'impostazioni'].forEach((c) => localStorage.removeItem(`taxiconto:${c}`));
    location.reload();
  },

  async svuotaSviluppo() {
    // Solo per gli account di sviluppo: cancella i documenti di questo account, uno per uno.
    if (!sviluppo() || !confirm('Cancellare tutti i dati di questo account di sviluppo?')) return;
    try {
      for (const c of ['movimenti', 'scadenze', 'interventi', 'impostazioni']) {
        const lista = await store.getAll(c);
        await Promise.all(lista.map((x) => store.remove(c, x.id)));
      }
      toast('Dati cancellati');
    } catch (e) { errore(e); }
  },

  google() { store.signInGoogle().catch(erroreAuth); },
  reset() {
    const email = $('#formLogin').email.value.trim();
    if (!email) { toast('Scrivi la tua email e riprova'); return; }
    store.resetPassword(email).then(() => toast('Ti abbiamo inviato una email per reimpostare la password')).catch(erroreAuth);
  },
  esci() { if (confirm('Vuoi uscire?')) store.signOut().catch(errore); },
};

document.addEventListener('click', (e) => {
  if (e.target.tagName === 'DIALOG') { e.target.close(); return; } // tocco sullo sfondo
  const el = e.target.closest('[data-a]');
  if (el) AZIONI[el.dataset.a]?.(el);
});
// Calendario dei turni: la griglia segue il dito in orizzontale e, al rilascio, passa al mese vicino
// se la si è trascinata abbastanza (più di un quinto della larghezza) o con un colpo veloce; altrimenti torna al suo posto.
let tocco = null;
document.addEventListener('touchstart', (e) => {
  const box = e.touches.length === 1 && !scorre ? e.target.closest?.('.cal-mese') : null;
  tocco = box ? { box, pista: box.firstElementChild, x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp, dx: 0, verso: '' } : null;
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!tocco) return;
  const dx = e.touches[0].clientX - tocco.x, dy = e.touches[0].clientY - tocco.y;
  if (!tocco.verso) {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
    tocco.verso = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  }
  if (tocco.verso !== 'x' || !tocco.pista.isConnected) return;
  // Dove non c'è un altro mese la griglia oppone resistenza.
  tocco.dx = meseVicino(dx < 0 ? 1 : -1) ? dx : dx / 4;
  tocco.pista.style.transform = `translateX(calc(-100% + ${tocco.dx}px))`;
}, { passive: true });
const fineTocco = (e) => {
  const t = tocco;
  tocco = null;
  if (!t || t.verso !== 'x') return;
  const veloce = Math.abs(t.dx) > 24 && Math.abs(t.dx) / Math.max(1, e.timeStamp - t.t) > 0.35;
  const cambia = e.type === 'touchend' && (veloce || Math.abs(t.dx) > t.box.offsetWidth / 5);
  scorriMese(cambia ? (t.dx < 0 ? 1 : -1) : 0, t.dx);
};
document.addEventListener('touchend', fineTocco, { passive: true });
document.addEventListener('touchcancel', fineTocco, { passive: true });

document.addEventListener('submit', (e) => {
  e.preventDefault();
  FORM[e.target.id]?.(e.target);
});
document.addEventListener('change', (e) => {
  if (e.target.name === 'tipo' && e.target.form?.id === 'formMov') impostaTipo(e.target.form, e.target.value);
  if (e.target.id === 'filtroLavoro') { state.filtroLavoro = e.target.value; render(); }
  if (e.target.name === 'categoria' && e.target.form?.id === 'formMov') campiVeicolo(e.target.form);
  // Cambiando la cadenza di un costo fisso compare o sparisce la data di inizio.
  if (e.target.dataset.b === 'ogni') { aggiornaBozza(e.target); render(); }
  // Scambio di turno: scelti settimana e gruppo del collega, si propone il turno che fa lui.
  if (e.target.name === 'sabato' && e.target.form?.id === 'formCambio') $('#infoCambio').textContent = infoScambio(profiloTurno(), e.target.value);
  const fs = e.target.form?.id === 'formScambio' ? e.target.form : null;
  if (fs && (e.target.name === 'sabato' || e.target.name === 'gruppo')) {
    const t = turni.turnoGruppo(fs.sabato.value, Number(fs.gruppo.value));
    if (t) fs.turno.value = t;
    $('#infoScambio').textContent = infoScambio(profiloTurno(), fs.sabato.value);
  }
});
// I campi del tipo di pagamento aperto aggiornano la bozza mentre si scrive; si salva con il tasto Salva.
function aggiornaBozza(campo) {
  const b = state.bozzaMetodo, chiave = campo.dataset.b;
  if (!b || !chiave) return;
  if (chiave === 'perc') b.perc = campo.value;
  else if (b.fissi[campo.dataset.k]) b.fissi[campo.dataset.k][chiave] = campo.value;
}
document.addEventListener('input', (e) => aggiornaBozza(e.target));
$('#tipiScadenza').innerHTML = TIPI_SCADENZA.map((t) => `<option value="${esc(t)}">`).join('');

/* ---------- Avvio ---------- */
ricaricaSeVecchia(['dlgMov', 'dlgScad', 'dlgIntervento']);
// Aggiornamento automatico, mai mentre è aperta una finestra di inserimento o si sta scrivendo.
if (avviaAggiornamenti(() => !!$('dialog[open]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName))) {
  setTimeout(() => toast('App aggiornata all\'ultima versione'), 600);
}
store.init((user) => {
  smettiDiAscoltare();
  state.pronto = true;
  state.user = user;
  if (user) { state.msgLogin = ''; ascoltaTutto(); }
  render();
}).catch((e) => {
  console.error(e);
  $('#app').innerHTML = `<div class="splash">Impossibile avviare l'app.<br><small>${esc(e.message)}</small></div>`;
});
