// Turni taxi: dal prospetto (turni-dati.js) al turno di una licenza in un giorno,
// con riposi, cambi di turno e le regole riassunte dalla determinazione.
import { INIZIO, FINE, ORARI, RIPOSI, GIORNI } from './turni-dati.js';

export { INIZIO, FINE };

// Tipi di turnazione che si possono scegliere in Altro > Il mio turno.
export const TIPI = [
  ['ordinario', 'Ordinario (a rotazione, per gruppo)'],
  ['mattina', 'Mattina fissa o esenzione mattina'],
  ['pomeriggio', 'Pomeriggio fisso o esenzione pomeriggio'],
  ['intermedio', 'Esenzione intermedio o rosa'],
  ['seminotte', 'Esenzione seminotte'],
  ['notte', 'Esenzione notte'],
];
export const NOME_TURNO = ['', 'Mattina', 'Mattina', 'Intermedio', 'Pomeriggio', 'Pomeriggio', 'Seminotte', 'Notte'];

// Avvisi del prospetto validi per un giorno preciso.
const NOTE = {
  '2027-12-24': 'Dalle 18:00 alle 04:00 del 25 tutte le vetture possono fare servizio, anche se non in servizio o fuori turno, esclusi gli aeroporti.',
  '2027-12-31': 'Dalle 18:00 alle 06:00 del 1° gennaio tutte le vetture possono fare servizio, anche se non in servizio o fuori turno, esclusi gli aeroporti.',
};

// Periodi di riduzione organico (agosto, dicembre-gennaio) in cui i cambi turno hanno limiti.
const PERIODI_RIDUZIONE = [['2027-07-31', '2027-09-03'], ['2027-12-24', '2028-01-12']];

const pad = (n) => String(n).padStart(2, '0');
const daYmd = (s) => { const [a, m, g] = s.split('-').map(Number); return new Date(a, m - 1, g); };
const aYmd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const piuGiorni = (s, n) => { const d = daYmd(s); d.setDate(d.getDate() + n); return aYmd(d); };
const distanza = (a, b) => Math.round((daYmd(b) - daYmd(a)) / 86400000);

// Il profilo basta per calcolare il turno? (per i turni fissi serve la licenza, per sapere se è pari o dispari)
export function profiloCompleto(p) {
  if (!p?.tipo) return false;
  if (p.tipo === 'ordinario') return p.gruppo >= 1 && p.gruppo <= 20;
  if (p.tipo === 'mattina' || p.tipo === 'pomeriggio') return p.licenza > 0;
  return true;
}

// Turno fisso o esenzione con una scadenza (p.scade, ultimo giorno in cui vale) e il gruppo a cui si torna dopo?
export const tornaAlGruppo = (p) => !!p?.tipo && p.tipo !== 'ordinario' && !!p.scade && p.gruppo >= 1 && p.gruppo <= 20;
// Il profilo che vale in un giorno: dopo la scadenza di turno fisso o esenzione si fanno i turni del proprio gruppo.
export const profiloDel = (data, p) => (tornaAlGruppo(p) && data > p.scade ? { ...p, tipo: 'ordinario' } : p);

// Sabato della settimana (sabato-venerdì) che contiene il giorno.
export function sabatoDi(data) {
  return piuGiorni(data, -((daYmd(data).getDay() + 1) % 7));
}

const rigaDel = (data) => GIORNI[distanza(INIZIO, data)];
// Turno previsto dal prospetto per il profilo, senza scambi.
function turnoTabella(riga, p) {
  const pari = p.licenza ? p.licenza % 2 === 0 : false;
  return {
    ordinario: () => Number(riga[p.gruppo - 1]),
    mattina: () => (pari ? Number(riga[21]) : 3 - Number(riga[21])),
    pomeriggio: () => (pari ? Number(riga[22]) : 9 - Number(riga[22])),
    intermedio: () => 3, seminotte: () => 6, notte: () => 7,
  }[p.tipo]();
}
// La licenza è tra quelle non in servizio dell'elenco r?
const inRiduzione = (r, licenza, mu) => !!r && licenza > 0
  && (mu ? licenza >= r.muDa && licenza <= r.muA : licenza >= r.da && (r.a === 0 || licenza <= r.a));

// Turno di un gruppo ordinario in un giorno (per sapere che turno fa il collega con cui si scambia), 0 fuori periodo.
export function turnoGruppo(data, gruppo) {
  return data >= INIZIO && data <= FINE && gruppo >= 1 && gruppo <= 20 ? Number(rigaDel(data)[gruppo - 1]) : 0;
}

// Turno di un giorno per il profilo { tipo, gruppo, licenza, mu, scade, scambi }.
// Dopo la scadenza di un turno fisso o di un'esenzione vale la rotazione del gruppo (vedi profiloDel).
// scambi: cambi turno settimanali con un collega, [{ sabato, turno, licenza, nota }], uno per settimana (sabato-venerdì).
// Restituisce null fuori dal periodo del prospetto o con profilo incompleto, altrimenti
// { data, turno, nome, orario, riposo, riduzione, nota, tabella, scambio, dopoNotte }:
//   riposo: true se la licenza quel giorno non è in servizio;
//   riduzione: true se quel giorno c'è una riduzione organico ma manca la licenza per sapere se tocca a te;
//   tabella: il turno del prospetto; scambio: lo scambio della settimana, se c'è;
//   dopoNotte: true se si fa il T5 perché la settimana prima si è fatta notte o seminotte in sostituzione.
export function turnoDel(data, p) {
  if (!profiloCompleto(p) || data < INIZIO || data > FINE) return null;
  const riga = rigaDel(data);
  const tabella = turnoTabella(riga, profiloDel(data, p));
  const sab = sabatoDi(data), scambi = p.scambi || [];
  const scambio = scambi.find((x) => x.sabato === sab && x.turno >= 1 && x.turno <= 7) || null;
  // Chi ha fatto notte o seminotte in sostituzione, la settimana dopo fa il T5 se in tabella ha T1, T2 o T3
  // (salvo un altro scambio).
  const prima = scambi.find((x) => x.sabato === piuGiorni(sab, -7));
  const dopoNotte = !scambio && !!prima && prima.turno >= 6 && tabella <= 3;
  const turno = scambio ? scambio.turno : dopoNotte ? 5 : tabella;
  // Per il riposo conta il turno che si fa, ma sempre con la propria licenza.
  const r = RIPOSI[Number(riga.slice(23))];
  const tocca = r && (r.turni === 'tutti' || (r.turni === '1-5' ? turno <= 5 : turno >= 6));
  const n = p.licenza || 0;
  return {
    data, turno, nome: NOME_TURNO[turno], orario: ORARI[Number(riga[20])][turno - 1].replace('-', '–'),
    riposo: !!(tocca && inRiduzione(r, n, p.mu)), riduzione: !!(tocca && !n), nota: NOTE[data] || '',
    tabella, scambio, dopoNotte,
  };
}

// Proposte di cambio turno tra gli utenti dell'app (collezione in comune "cambi"):
// { da, daNome, daLicenza, daMu, daTurno, sabato, cerca (turno cercato, 0 = qualsiasi), nota,
//   stato: 'aperta' | 'accettata' | 'annullata', con, conNome, conLicenza, conMu, conTurno }.
// Chi propone cede il proprio turno di tabella (daTurno) e fa quello di chi accetta (conTurno), e viceversa.

// Gli scambi che derivano dalle proposte accettate, per l'utente uid: stesso formato di p.scambi.
export function scambiDaCambi(cambi, uid) {
  const out = [];
  for (const c of cambi || []) {
    if (c.stato !== 'accettata') continue;
    if (c.da === uid) out.push({ sabato: c.sabato, turno: c.conTurno, licenza: c.conLicenza, mu: !!c.conMu, nota: c.conNome || '', cambio: c.id });
    else if (c.con === uid) out.push({ sabato: c.sabato, turno: c.daTurno, licenza: c.daLicenza, mu: !!c.daMu, nota: c.daNome || '', cambio: c.id });
  }
  return out;
}

// Perché l'utente uid, con il profilo p, non può accettare la proposta c: testo vuoto se può.
export function motivoNoCambio(c, p, uid) {
  if (c.stato !== 'aperta') return 'La proposta non è più disponibile.';
  if (c.da === uid) return 'È una tua proposta.';
  if (!profiloCompleto(p) || !p.licenza) return 'Per accettare imposta turno e numero di licenza in Altro → Il mio turno.';
  if ((p.scambi || []).some((x) => x.sabato === c.sabato)) return 'Quella settimana hai già uno scambio.';
  const mio = turnoDel(c.sabato, { ...p, scambi: [] });
  if (!mio) return 'Settimana fuori dal prospetto.';
  if (mio.tabella === c.daTurno) return `Quella settimana hai anche tu il T${mio.tabella}.`;
  if (c.cerca && c.cerca !== mio.tabella) return `Cerca il T${c.cerca}, tu quella settimana hai il T${mio.tabella}.`;
  return '';
}

// Controlli su uno scambio nella settimana che inizia il sabato indicato, con il turno scelto e la licenza
// del collega (0 se non si conosce). Restituisce gli avvisi da mostrare; non impedisce di salvarlo.
export function avvisiScambio(p, sabato, turno, licenzaCollega = 0, muCollega = false) {
  const avvisi = [];
  let riduzione = false, diversi = false;
  for (let i = 0; i < 7; i++) {
    const g = piuGiorni(sabato, i);
    if (g < INIZIO || g > FINE) continue;
    const r = RIPOSI[Number(rigaDel(g).slice(23))];
    // Contano i periodi di riduzione di agosto e di dicembre-gennaio, non i fine settimana.
    if (!r || !PERIODI_RIDUZIONE.some(([dal, al]) => g >= dal && g <= al)) continue;
    riduzione = true;
    if (p.licenza && licenzaCollega && inRiduzione(r, p.licenza, p.mu) !== inRiduzione(r, licenzaCollega, muCollega)) diversi = true;
  }
  if (diversi) avvisi.push('In questa settimana una delle due licenze è in riduzione organico e l\'altra no: il cambio turno è ammesso solo tra licenze non in riduzione o dello stesso periodo.');
  else if (riduzione && !(p.licenza && licenzaCollega)) avvisi.push('In questa settimana c\'è una riduzione organico: il cambio turno è ammesso solo tra licenze non in riduzione o dello stesso periodo.');
  if (turno >= 6) avvisi.push('Dopo notte o seminotte in sostituzione, il sabato successivo fai il turno di pomeriggio T5 se in tabella hai T1, T2 o T3: ti serve anche la fustella T5.');
  return avvisi;
}

// Prossimi eventi dal giorno indicato: riposi (giorni consecutivi uniti) e cambi di turno.
// [{ tipo: 'riposo', dal, al } | { tipo: 'cambio' | 'inizio', data, turno }]
export function eventi(p, da, quanti = 6) {
  const out = [];
  if (!profiloCompleto(p)) return out;
  let g = da < INIZIO ? INIZIO : da;
  let prima = turnoDel(piuGiorni(g, -1), p);
  // Un riposo già cominciato nei giorni scorsi e ancora in corso si mostra dal suo inizio.
  let riposo = null;
  if (prima?.riposo && turnoDel(g, p)?.riposo) {
    let dal = prima.data;
    while (turnoDel(piuGiorni(dal, -1), p)?.riposo) dal = piuGiorni(dal, -1);
    out.push(riposo = { tipo: 'riposo', dal, al: g });
  }
  for (; g <= FINE && out.length < quanti + 1; g = piuGiorni(g, 1)) {
    const t = turnoDel(g, p);
    if (g === INIZIO) out.push({ tipo: 'inizio', data: g, turno: t });
    else if (prima && t.turno !== prima.turno) out.push({ tipo: 'cambio', data: g, turno: t });
    if (t.riposo) {
      if (riposo) riposo.al = g; else out.push(riposo = { tipo: 'riposo', dal: g, al: g });
    } else riposo = null;
    prima = t;
  }
  return out.slice(0, quanti);
}

/* ---------- Regole, riassunte dalla determinazione ---------- */
export const FONTE = 'Riassunto della Determinazione Dirigenziale QG/2559/2026 del 23/12/2026 di Roma Capitale (turni taxi dal 16 gennaio 2027 al 14 gennaio 2028). In caso di dubbio vale il testo ufficiale.';

export const REGOLE = [
  ['Criteri generali', [
    'L\'orario minimo giornaliero del turno ordinario è di 6 ore.',
    'Le esenzioni partono dal primo sabato utile; i turni fissi iniziano il primo sabato del mese.',
    'Per turno e riposi si segue sempre la propria licenza (il proprio gruppo), non quella del collega sostituito.',
  ]],
  ['Flessibilità', [
    'Le vetture in turno hanno la priorità ovunque (strada, posteggio, radio) su quelle in flessibilità.',
    'La flessibilità si fa 1 ora prima dell\'inizio e 1 ora dopo la fine di tutti i turni.',
    'Sabato, domenica e festivi chi fa l\'orario 06:00–16:00 può anticipare la flessibilità alle 04:00, dando priorità alle vetture in turno di notte.',
  ]],
  ['Mattina fissa (azzurra) ed esenzione mattina', [
    'Inizio alle 06:00 e fine alle 15:00 nelle settimane in cui fanno il turno di mattina le vetture del proprio colore.',
    'Inizio alle 07:00 e fine alle 16:00 nelle settimane in cui lo fanno le vetture dell\'altro colore.',
    'Sabato, domenica e festivi: 06:00–16:00 e 07:00–17:00, salvo diversa indicazione in tabella.',
  ]],
  ['Pomeriggio fisso (arancione) ed esenzione pomeriggio', [
    'Inizio alle 15:00 e fine alle 24:00 nelle settimane in cui fanno il turno di pomeriggio le vetture del proprio colore.',
    'Inizio alle 14:00 e fine alle 23:00 nelle settimane in cui lo fanno le vetture dell\'altro colore.',
    'Sabato, domenica e festivi: 14:00–24:00 e 15:00–01:00, salvo diversa indicazione in tabella.',
  ]],
  ['Intermedio (T3) e turno rosa', [
    'Dal lunedì al venerdì: 08:30–17:30. Negli aeroporti il numero progressivo si prende solo dopo le 08:00 e si può affittare fino alle 17:30, partecipando alla conta di pomeriggio.',
    'Sabato, domenica e festivi: 10:00–20:00. Negli aeroporti il numero progressivo si prende solo dopo le 09:00 e si può affittare fino alle 20:00, partecipando alla conta di pomeriggio.',
  ]],
  ['Seminotte (T6) e notte (T7)', [
    'Seminotte: dal lunedì al giovedì 17:00–02:00; venerdì, sabato, domenica e prefestivi 17:00–03:00. Negli aeroporti inizia sempre alle 17:00.',
    'La seminotte va dalle 17:00 del sabato alle 03:00 del sabato successivo; la notte dalle 20:00 del sabato alle 06:00 del sabato successivo. La conta negli aeroporti per la notte è sempre alle 20:00.',
    'Le donne, a qualsiasi età, e gli uomini dai 70 anni in su possono essere esentati dal turno di notte, facendo un turno a scelta con il modulo di autocertificazione.',
    'Chi fa seminotte o notte in sostituzione di un collega, il sabato successivo fa sempre il turno di pomeriggio T5 (se in tabella è in T1, T2 o T3, salvo un altro cambio turno) e deve avere anche la fustella T5 da esporre.',
    'Nei fine settimana con riduzione dell\'organico le licenze in T6 e T7 riposano la domenica e il lunedì; quelle nei turni da 1 a 5 riposano il sabato e la domenica (salvo diversa indicazione in tabella).',
  ]],
  ['Turni fissi, esenzioni e cambio turno', [
    'Turni fissi ed esenzioni di mattina e pomeriggio fanno sempre il turno scelto: non fanno intermedio, seminotte e notte.',
    'Il cambio di turno fisso si fa tra gruppi di colore diverso (pari verdi con dispari rossi); restano validi e rinnovabili i turni fissi già fatti.',
    'Chi è esentato dal proprio turno deve ritirare la fustella con la lettera E entro 10 giorni dal rilascio dell\'esenzione e applicarla sulla vettura.',
    'I cambi turno settimanali durano 7 giorni, dal sabato al venerdì, con le fustelle da T1 a T7; si possono fare tra licenze pari e dispari, pari con pari, dispari con dispari.',
    'Vetture attrezzate per il trasporto di persone con disabilità: l\'esenzione dal turno vale solo per quel tipo di trasporto.',
  ]],
  ['Cambio turno settimanale (scambio con un collega)', [
    'Dura sempre 7 giorni, dal sabato al venerdì, e si fa con le fustelle da T1 a T7.',
    'Si può fare tra licenze pari e dispari, pari con pari, dispari con dispari.',
    'Per i riposi si segue sempre la propria licenza, non quella del collega sostituito.',
    'Chi fa notte o seminotte in sostituzione, il sabato successivo fa il pomeriggio T5 se in tabella ha T1, T2 o T3 (salvo un altro cambio): serve anche la fustella T5.',
    'Nei periodi di riduzione organico (agosto, dicembre–gennaio) il cambio è ammesso solo tra licenze non in riduzione o dello stesso periodo di riduzione.',
    'Tutti i cambi turno vanno comunicati ad ADR, che registra la posizione di entrambi anche su richiesta di uno solo.',
    'Il periodo di riduzione organico assegnato si può cambiare solo tra licenze pari con pari e dispari con dispari, tramite le strutture abilitate, entro il 30 luglio 2027 (agosto) e il 23 dicembre 2027 (dicembre–gennaio).',
  ]],
  ['Turno spezzato (facoltativo)', [
    'Riservato ai gruppi senza turno fisso, esenzione o seconda guida, e non alle licenze in seminotte (T6) e notte (T7).',
    'Sono 10 ore in due frazioni da 5 ore; ogni frazione inizia tra le 07:00 e le 22:00, a scatti di 30 minuti, con una pausa di almeno 3 ore tra l\'una e l\'altra. Esempi: 07:00–12:00 e 15:00–20:00; 09:00–14:00 e 22:00–03:00.',
    'La flessibilità è ammessa solo per 1 ora, al termine della seconda frazione.',
    'Si può fare per 7 giorni (dal sabato al venerdì) o per 5 giorni (dal lunedì al venerdì), con apposita autodichiarazione.',
    'Negli aeroporti il numero progressivo si prende solo dopo l\'entrata in servizio; le frazioni vanno comunicate ad ADR.',
  ]],
  ['Aeroporti (Fiumicino e Ciampino)', [
    'I turni iniziano alle 06:30, 14:30, 17:00 e 20:00. Il turno di pomeriggio va dalle 14:30 alle 24:00.',
    'A fine turno le vetture rimaste negli stalli hanno 30 minuti di tolleranza per affittare, poi devono lasciarli.',
    'Ai terminal T1 e T3 di Fiumicino solo le prime due vetture di notte possono restare fino alle 07:00.',
    'Il numero progressivo non viene assegnato prima di 90 minuti dall\'inizio del turno.',
    'Cambi turno e modifiche vanno comunicati ad ADR.',
  ]],
  ['Riduzione organico', [
    'Nei fine settimana indicati in tabella riposa una parte delle licenze (al 33% o al 25%), individuate per numero di licenza.',
    'Agosto 2027, una settimana a testa dalle 06:00 del sabato: A (31 lug – 7 ago) licenze 1731–3461 e MU 49–97; B (7–14 ago) 3462–5191 e MU 98–146; C (14–21 ago) 5192–6922 e MU 147–194; D (21–28 ago) da 6923 a fine numerazione più provvisorie e MU 195–241; E (28 ago – 4 set) 1–1730 e MU 1–48.',
    'Il periodo di agosto si può cambiare entro il 30 luglio 2027, solo pari con pari e dispari con dispari. La fustella rossa va esposta dal 31 luglio al 3 settembre 2027 da tutte le vetture, anche da chi non cambia.',
    'Dicembre 2027 – gennaio 2028, dalle 06:00: A (24–29 dic) licenze 2163–4326 e MU 61–120; B (29 dic – 3 gen) 4327–6488 e MU 121–180; C (3–8 gen) da 6489 a fine numerazione più provvisorie e MU 181–241; D (8–13 gen) 1–2162 e MU 1–60.',
    'Il periodo di dicembre si può cambiare entro il 23 dicembre 2027, solo pari con pari e dispari con dispari. La fustella rossa va esposta dal 24 dicembre 2027 al 12 gennaio 2028.',
    'Durante una riduzione i cambi turno si fanno solo tra licenze non in riduzione o dello stesso periodo.',
    'Il 24 dicembre 2027 dalle 18:00 alle 04:00 e il 31 dicembre 2027 dalle 18:00 alle 06:00 tutte le vetture possono fare servizio, anche se non in servizio, esclusi gli aeroporti.',
  ]],
  ['Seconda guida (turno integrativo)', [
    'Le nuove regole valgono dal 6 febbraio 2027; fino al 5 febbraio restano valide le doppie guide già autorizzate, con turno integrativo di non più di 4 ore.',
    'Il turno integrativo dura da 4 a 8 ore; è di 4 ore dal 16 gennaio al 31 marzo 2027 e dal 1° al 14 gennaio 2028. Deve iniziare tra le 07:00 e le 22:00, a scatti di mezz\'ora.',
    'Con turno ordinario di mattina: integrativo con inizio tra le 16:00 e le 22:00 e fine non oltre le 06:00. Con intermedio o rosa: inizio tra le 20:00 e le 22:00, fine non oltre le 06:00.',
    'Con turno ordinario di pomeriggio: integrativo tra le 07:00 e le 15:00. Con seminotte: tra le 07:00 e le 17:00. Con notte: tra le 07:00 e le 20:00.',
    'Riposi e riduzioni organico sono obbligatori sia per la prima sia per la seconda guida.',
    'Flessibilità del turno integrativo: 1 ora prima e 1 ora dopo, esclusi gli aeroporti. Negli aeroporti il numero progressivo si prende solo dopo l\'entrata in servizio.',
  ]],
];
