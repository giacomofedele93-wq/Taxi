// Importi scritti a mano, alla maniera italiana: "12,50", "1.850", "1.850,00", "€ 20".
// Restituisce il numero arrotondato al centesimo, oppure NaN se il testo non è un importo.
// Il punto vale come separatore delle migliaia quando divide gruppi di tre cifre ("1.850" = 1850),
// altrimenti come decimale ("12.5" = 12,50), per chi scrive con la tastiera del computer.
const MIGLIAIA = /^[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/;
const SEMPLICE = /^(\d+([.,]\d*)?|[.,]\d+)$/;

export function parseImporto(testo) {
  let s = String(testo ?? '').replace(/[\s€]/g, '');
  if (MIGLIAIA.test(s)) s = s.replace(/\./g, '');
  else if (!SEMPLICE.test(s)) return NaN;
  return Math.round(Number(s.replace(',', '.')) * 100) / 100;
}

// Quantità (litri, kWh): punto e virgola sono sempre il decimale, perché "33.250" è 33,25 litri
// e non trentatremila. Restituisce il numero arrotondato al millesimo, oppure NaN.
export function parseQuantita(testo) {
  const s = String(testo ?? '').replace(/\s/g, '');
  if (!SEMPLICE.test(s)) return NaN;
  return Math.round(Number(s.replace(',', '.')) * 1000) / 1000;
}
