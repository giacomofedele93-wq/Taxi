// Registro di manutenzione dell'auto. Un intervento è
// { data, km, lavori: ['Tagliando', …], officina, note, importo, metodo, categoria, movId }:
// movId è la spesa collegata nei movimenti ('' se l'intervento non ha un costo).

// Lavori proposti con un tocco; gli altri si scrivono a mano.
export const LAVORI = [
  'Tagliando', 'Cambio olio', 'Filtri', 'Freni anteriori', 'Freni posteriori', 'Gomme', 'Batteria',
  'Cinghia di distribuzione', 'Ammortizzatori', 'Frizione', 'Climatizzatore', 'Luci', 'Carrozzeria', 'Tassametro', 'Revisione',
];

const chiave = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
export const stessoLavoro = (a, b) => chiave(a) === chiave(b);

// Elenco di lavori senza vuoti né doppioni (maiuscole e minuscole non contano), nell'ordine dato.
export function unisciLavori(...elenchi) {
  const out = [];
  for (const l of elenchi.flat()) {
    const nome = String(l || '').trim().replace(/\s+/g, ' ');
    if (nome && !out.some((x) => stessoLavoro(x, nome))) out.push(nome);
  }
  return out;
}

export const haLavoro = (i, nome) => (i.lavori || []).some((l) => stessoLavoro(l, nome));

// Km più alti a cui risulta fatto un lavoro, 0 se non c'è nel registro.
export const ultimoKm = (interventi, nome) => interventi.reduce((max, i) => (haLavoro(i, nome) ? Math.max(max, i.km || 0) : max), 0);

// Categoria della spesa collegata.
export const categoriaSpesa = (lavori) => (lavori.length && lavori.every((l) => /gomm|pneumatic/i.test(l)) ? 'Pneumatici' : 'Manutenzione e tagliandi');

// Testo della spesa collegata, nelle note del movimento.
export const descrizione = (i) => [(i.lavori || []).join(', '), i.officina].filter(Boolean).join(' · ').slice(0, 200);

// Dal più recente; a parità di giorno, dai km più alti.
export const ordina = (interventi) => [...interventi].sort((a, b) => b.data.localeCompare(a.data) || (b.km || 0) - (a.km || 0));
