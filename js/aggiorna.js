// Aggiornamento automatico: all'avvio e ogni volta che si torna sull'app si controlla
// se i file pubblicati sono cambiati; se sì, si scaricano di nuovo e la pagina si ricarica.
// Così non serve chiudere e riaprire l'app dopo una nuova versione.

const FILE = ['index.html', 'css/style.css', 'css/vetro.css', 'js/app.js', 'js/store.js', 'js/report.js', 'js/importi.js', 'js/manutenzione.js', 'js/turni.js', 'js/turni-dati.js', 'js/aggiorna.js', 'js/firebase-config.js'];
const CHIAVE = 'taxiconto:versione';
const PAUSA = 60 * 1000; // non più di un controllo al minuto
const PAUSA_RICARICA = 5 * 60 * 1000; // e non più di un ricaricamento ogni 5 minuti
let ultimo = 0, inCorso = false;

// "Impronta" della versione pubblicata: le etichette che il server assegna a ogni file.
async function impronta() {
  const parti = await Promise.all(FILE.map(async (f) => {
    const r = await fetch(f, { method: 'HEAD', cache: 'no-store' });
    if (!r.ok) throw new Error(f);
    return (r.headers.get('etag') || r.headers.get('last-modified') || '').replace(/^W\//, '');
  }));
  return parti.join('|');
}

async function controlla(occupato) {
  if (inCorso || !navigator.onLine || Date.now() - ultimo < PAUSA) return;
  inCorso = true;
  try {
    const nuova = await impronta();
    ultimo = Date.now();
    const nota = localStorage.getItem(CHIAVE);
    if (nuova === nota) return;
    if (nota) {
      // Non si ricarica mentre si sta compilando qualcosa: si riprova al prossimo controllo.
      if (occupato()) { ultimo = 0; return; }
      // Prudenza: se il server desse risposte altalenanti non si ricarica a ripetizione.
      if (Date.now() - Number(localStorage.getItem(CHIAVE + ':quando') || 0) < PAUSA_RICARICA) return;
      localStorage.setItem(CHIAVE + ':quando', String(Date.now()));
      // Rinfresca la copia locale dei file, altrimenti il ricaricamento userebbe quella vecchia.
      await Promise.all(FILE.map((f) => fetch(f, { cache: 'reload' })));
      sessionStorage.setItem(CHIAVE, 'aggiornata');
    }
    localStorage.setItem(CHIAVE, nuova);
    if (nota) location.reload();
  } catch {
    // Senza rete o con il server irraggiungibile si riprova più tardi.
  } finally {
    inCorso = false;
  }
}

// occupato(): true se non è il momento di ricaricare (es. una finestra di inserimento aperta).
// Restituisce true se la pagina è appena stata ricaricata per un aggiornamento.
export function avviaAggiornamenti(occupato) {
  let appena = false;
  try {
    appena = sessionStorage.getItem(CHIAVE) === 'aggiornata';
    sessionStorage.removeItem(CHIAVE);
  } catch { /* memoria del browser non disponibile */ }
  const prova = () => controlla(occupato).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') prova(); });
  window.addEventListener('focus', prova);
  window.addEventListener('online', prova);
  prova();
  return appena;
}
