// Report di un periodo: calcoli (comprese le commissioni) ed esportazione in PDF ed Excel.
// Le librerie per i file si caricano solo quando servono, la prima volta che si esporta.

const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const LIB = {
  pdf: ['jspdf/2.5.1/jspdf.umd.min.js', 'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk'],
  tabelle: ['jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js', 'sha384-fCAW/rDWORTbQXSiB7mOg0QtQ5c+r0f544y6XoKjuVva0nMBlCpNUjiFeG5iMdS3'],
  excel: ['xlsx/0.18.5/xlsx.mini.min.js', 'sha384-6fBkVFQw1YKyYpZpKf7bguegzeJqso45fTePEWGNuVaGy70fxEhICA/yswrPjW4+'],
};
const caricate = {};
function carica(nome) {
  return (caricate[nome] ||= new Promise((ok, ko) => {
    const [percorso, integrity] = LIB[nome];
    const s = document.createElement('script');
    Object.assign(s, { src: CDN + percorso, integrity, crossOrigin: 'anonymous' });
    s.onload = ok;
    s.onerror = () => {
      delete caricate[nome];
      s.remove();
      ko(new Error('Non riesco a preparare il file: controlla la connessione e riprova.'));
    };
    document.head.append(s);
  }));
}

/* ---------- Calcoli ---------- */
// Le commissioni calcolate sugli incassi contano come spesa, in questa categoria.
export const CAT_COMMISSIONI = 'Commissioni app e POS';
const cent = (n) => Math.round(n * 100) / 100;

function gruppi(lista, chiave, totale) {
  const g = new Map();
  lista.forEach((m) => {
    const k = m[chiave] || 'Altro';
    const v = g.get(k) || { nome: k, n: 0, importo: 0, comm: 0 };
    v.n++; v.importo += m.importo; v.comm += m.comm;
    g.set(k, v);
  });
  return [...g.values()]
    .map((v) => ({ ...v, importo: cent(v.importo), comm: cent(v.comm), quota: totale ? (v.importo / totale) * 100 : 0 }))
    .sort((a, b) => b.importo - a.importo);
}

// Commissione di un incasso: percentuale sull'importo più l'eventuale fisso per ogni corsa.
// tassi: { 'Uber': 25, … } percentuali. fissi: { 'POS / carta': { importo: 0.3, ogni: 'corsa' }, … }.
export function commissioneDi(m, tassi = {}, fissi = {}) {
  if (m.tipo !== 'incasso') return 0;
  const f = fissi[m.metodo];
  const fisso = f?.ogni === 'corsa' ? (f.importo || 0) * (m.corse || 1) : 0;
  return cent(((m.importo || 0) * (tassi[m.metodo] || 0)) / 100 + fisso);
}

// mov: movimenti del periodo; quelli con "calcolata: true" sono i costi fissi periodici (mese, anno…)
// dei tipi di pagamento, che contano insieme alle commissioni.
export function calcola(mov, tassi = {}, fissi = {}) {
  const righe = mov
    .map((m) => ({ ...m, importo: m.importo || 0, comm: commissioneDi(m, tassi, fissi) }))
    .sort((a, b) => a.data.localeCompare(b.data) || (a.creato?.seconds ?? a.creato ?? 0) - (b.creato?.seconds ?? b.creato ?? 0));
  const inc = righe.filter((m) => m.tipo === 'incasso');
  const sp = righe.filter((m) => m.tipo === 'spesa');
  const tot = (l, c = 'importo') => cent(l.reduce((t, m) => t + m[c], 0));
  // tSpReg: spese registrate a mano. tComm: commissioni sugli incassi più costi fissi periodici.
  // tSp: tutte le spese. tUscite: le spese che compaiono come righe nell'elenco dei movimenti.
  const tInc = tot(inc), tSpReg = tot(sp.filter((m) => !m.calcolata)), tFissi = tot(sp.filter((m) => m.calcolata));
  const tComm = cent(tot(inc, 'comm') + tFissi), tSp = cent(tSpReg + tComm);
  const speseTutte = [...sp, ...inc.filter((m) => m.comm).map((m) => ({ categoria: CAT_COMMISSIONI, importo: m.comm, comm: 0 }))];
  return {
    righe, tInc, tSp, tSpReg, tComm, tFissi, tUscite: tot(sp),
    saldo: cent(tInc - tSp),
    giorni: new Set(inc.map((m) => m.data)).size,
    corse: inc.reduce((t, m) => t + (m.corse || 0), 0),
    km: inc.reduce((t, m) => t + (m.km || 0), 0),
    metodi: gruppi(inc, 'metodo', tInc).map((g) => ({ ...g, tasso: tassi[g.nome] || 0, fisso: fissi[g.nome]?.ogni === 'corsa' ? fissi[g.nome].importo || 0 : 0 })),
    provenienza: gruppi(inc, 'categoria', tInc),
    spese: gruppi(speseTutte, 'categoria', tSp),
  };
}

/* ---------- Formati ---------- */
const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
// Nel PDF lo spazio non separabile non è disegnato bene: si usa lo spazio normale.
const euro = (n) => eur.format(n || 0).replace(/\s/g, ' ');
const numero = (n, dec = 0) => (n || 0).toLocaleString('it-IT', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: 'always' });
const perc = (n, dec = 1) => `${numero(n, dec)}%`;
const dataIt = (s) => s.split('-').reverse().join('/');
// Intestazione della colonna della quantità di carburante, secondo l'unità del veicolo (L, kWh, kg).
const colQuantita = (u) => ({ kWh: 'kWh', kg: 'Kg' }[u] || 'Litri');
// Come si calcola la commissione di un tipo di pagamento: "25,00% + 0,30 € a corsa".
const regola = (m) => [m.tasso ? perc(m.tasso, 2) : '', m.fisso ? `${euro(m.fisso)} a corsa` : ''].filter(Boolean).join(' + ') || '-';

/* ---------- PDF ---------- */
const INCHIOSTRO = [22, 24, 29], GIALLO = [255, 196, 0], VERDE = [15, 138, 95], ROSSO = [200, 60, 50], TENUE = [110, 116, 128];

// meta: { titolo: 'Dicembre 2026', generato: '24/12/2026', account: 'email' }
export async function creaPdf(r, meta) {
  await carica('pdf');
  await carica('tabelle');
  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
  const L = 14, LARG = 210 - 2 * L;

  // Testata
  doc.setFillColor(...INCHIOSTRO); doc.rect(0, 0, 210, 30, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
  doc.setTextColor(...GIALLO); doc.text('TAXI', L, 14);
  doc.setTextColor(255); doc.text('Conto', L + doc.getTextWidth('TAXI') + 1.2, 14);
  doc.setFontSize(13); doc.text(`Report ${meta.titolo}`, L, 23);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  if (meta.account) doc.text(meta.account, 210 - L, 14, { align: 'right' });
  doc.text(`Generato il ${meta.generato}`, 210 - L, 23, { align: 'right' });

  // Riquadri con i totali
  const riquadro = (col, riga, etichetta, valore, colore = INCHIOSTRO) => {
    const w = (LARG - 8) / 3, x = L + col * (w + 4), y = 36 + riga * 22;
    doc.setDrawColor(215); doc.setFillColor(248, 248, 246); doc.roundedRect(x, y, w, 18, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...TENUE); doc.text(etichetta, x + 4, y + 6.5);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(...colore); doc.text(valore, x + 4, y + 14);
  };
  riquadro(0, 0, 'Entrate', euro(r.tInc), VERDE);
  riquadro(1, 0, 'Uscite (commissioni comprese)', euro(r.tSp), ROSSO);
  riquadro(2, 0, 'Saldo (entrate - uscite)', euro(r.saldo), r.saldo >= 0 ? VERDE : ROSSO);
  riquadro(0, 1, 'Spese registrate', euro(r.tSpReg), ROSSO);
  riquadro(1, 1, 'Commissioni e costi fissi', euro(r.tComm), ROSSO);
  riquadro(2, 1, 'Margine sulle entrate', r.tInc ? perc((r.saldo / r.tInc) * 100) : '-');

  // Tabelle
  let y = 36 + 22 + 18;
  const base = {
    margin: { left: L, right: L },
    showFoot: 'lastPage', // il totale solo alla fine, anche se la tabella continua su più pagine
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.4, textColor: INCHIOSTRO },
    headStyles: { fillColor: INCHIOSTRO, textColor: 255, fontStyle: 'bold' },
    footStyles: { fillColor: [235, 235, 232], textColor: INCHIOSTRO, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 248, 246] },
  };
  const destra = (...colonne) => Object.fromEntries(colonne.map((c) => [c, { halign: 'right' }]));
  // Allinea a destra anche le intestazioni delle colonne numeriche.
  const intestazioni = (colonne) => (d) => { if (d.section !== 'body' && colonne.includes(d.column.index)) d.cell.styles.halign = 'right'; };
  // Disegna una tabella con il suo titolo a partire da y; sinistra/destra ne limitano la larghezza.
  const disegna = (titolo, opzioni, numeriche, sinistra = L, destraMargine = L) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...INCHIOSTRO); doc.text(titolo, sinistra, y);
    doc.autoTable({ ...base, startY: y + 2.5, columnStyles: destra(...numeriche), didParseCell: intestazioni(numeriche), ...opzioni,
      margin: { left: sinistra, right: destraMargine } });
    return { pagina: doc.getNumberOfPages(), fine: doc.lastAutoTable.finalY };
  };
  const nuovaSezione = () => { y += 9; if (y > 255) { doc.addPage(); y = 20; } };
  const tabella = (titolo, opzioni, numeriche) => {
    nuovaSezione();
    y = disegna(titolo, opzioni, numeriche).fine;
  };
  // Due tabelle affiancate, per far stare il riepilogo nella prima pagina.
  const affiancate = (a, b) => {
    nuovaSezione();
    const pagina = doc.getNumberOfPages(), meta = L + (LARG - 6) / 2;
    const fa = disegna(...a, L, 210 - meta);
    doc.setPage(pagina);
    const fb = disegna(...b, meta + 6, L);
    // Si prosegue sotto la tabella che finisce più in basso (o più avanti).
    const ultima = fa.pagina > fb.pagina || (fa.pagina === fb.pagina && fa.fine > fb.fine) ? fa : fb;
    doc.setPage(ultima.pagina);
    y = ultima.fine;
  };

  tabella('Numeri del periodo', {
    head: [['Giorni lavorati', 'Corse', 'Km', 'Entrate / giorno', 'Entrate / corsa', 'Entrate / km']],
    body: [[r.giorni, numero(r.corse), numero(r.km, 1), r.giorni ? euro(r.tInc / r.giorni) : '-', r.corse ? euro(r.tInc / r.corse) : '-', r.km ? euro(r.tInc / r.km) : '-']],
    styles: { ...base.styles, halign: 'center' },
    showFoot: 'never',
  }, []);

  tabella('Entrate per metodo di pagamento', {
    head: [['Metodo', 'Mov.', 'Importo', '% entrate', 'Regola', 'Commissione', 'Netto']],
    body: r.metodi.map((m) => [m.nome, m.n, euro(m.importo), perc(m.quota), regola(m), m.comm ? euro(m.comm) : '-', euro(m.importo - m.comm)]),
    foot: [['Totale', r.metodi.reduce((t, m) => t + m.n, 0), euro(r.tInc), r.tInc ? '100,0%' : '-', '', euro(r.tComm - r.tFissi), euro(r.tInc - r.tComm + r.tFissi)]],
  }, [1, 2, 3, 4, 5, 6]);
  if (y < 280) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...TENUE);
    doc.text('Commissioni calcolate con percentuali e fissi impostati in Altro > Tipi di pagamento. I costi fissi periodici sono tra le uscite.', L, y + 4);
    y += 3;
  }

  const perCategoria = (lista, totale) => ({
    head: [['Categoria', 'Mov.', 'Importo', '%']],
    body: lista.map((c) => [c.nome, c.n, euro(c.importo), perc(c.quota)]),
    foot: [['Totale', lista.reduce((t, c) => t + c.n, 0), euro(totale), totale ? '100,0%' : '-']],
  });
  affiancate(['Entrate per provenienza', perCategoria(r.provenienza, r.tInc), [1, 2, 3]],
    ['Uscite per categoria', perCategoria(r.spese, r.tSp), [1, 2, 3]]);

  // Elenco dei movimenti, da una pagina nuova
  doc.addPage(); y = 11;
  tabella('Elenco dei movimenti', {
    head: [['Data', 'Tipo', 'Categoria', 'Pagamento', 'Entrata', 'Uscita', 'Comm.', 'Note']],
    body: r.righe.map((m) => [dataIt(m.data), m.tipo === 'incasso' ? 'Entrata' : 'Uscita', m.categoria || '', m.metodo || '',
      m.tipo === 'incasso' ? euro(m.importo) : '', m.tipo === 'spesa' ? euro(m.importo) : '', m.comm ? euro(m.comm) : '',
      [m.litri ? `${numero(m.litri, 2)} ${meta.unita || 'L'}` : '', m.kmVeicolo ? `a ${numero(m.kmVeicolo)} km` : '', m.note || ''].filter(Boolean).join(' · ')]),
    foot: [['Totale', `${r.righe.length} mov.`, '', '', euro(r.tInc), euro(r.tUscite), euro(r.tComm - r.tFissi), '']],
    styles: { ...base.styles, fontSize: 8, overflow: 'linebreak' },
    columnStyles: { 0: { cellWidth: 19 }, 1: { cellWidth: 14 }, 2: { cellWidth: 44 }, 3: { cellWidth: 22 },
      4: { cellWidth: 21, halign: 'right' }, 5: { cellWidth: 21, halign: 'right' }, 6: { cellWidth: 18, halign: 'right' } },
  }, [4, 5, 6]);

  // Piè di pagina
  const pagine = doc.getNumberOfPages();
  for (let p = 1; p <= pagine; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...TENUE);
    doc.text(`TaxiConto - Report ${meta.titolo}`, L, 290);
    doc.text(`Pagina ${p} di ${pagine}`, 210 - L, 290, { align: 'right' });
  }
  return doc.output('blob');
}

/* ---------- Excel ---------- */
export async function creaExcel(r, meta) {
  await carica('excel');
  const X = window.XLSX;
  const soldi = (v) => ({ t: 'n', v: v || 0, z: '#,##0.00' });
  const quota = (v) => ({ t: 'n', v: (v || 0) / 100, z: '0.0%' });
  // Data come numero di serie di Excel, così si può ordinare e filtrare.
  const giorno = (s) => { const [a, m, g] = s.split('-').map(Number); return { t: 'n', v: (Date.UTC(a, m - 1, g) - Date.UTC(1899, 11, 30)) / 86400000, z: 'dd/mm/yyyy' }; };

  const movimenti = [
    ['Data', 'Tipo', 'Categoria', 'Pagamento', 'Entrata', 'Uscita', 'Commissione', 'Corse', 'Km', colQuantita(meta.unita), 'Contachilometri', 'Note'],
    ...r.righe.map((m) => [giorno(m.data), m.tipo === 'incasso' ? 'Entrata' : 'Uscita', m.categoria || '', m.metodo || '',
      m.tipo === 'incasso' ? soldi(m.importo) : null, m.tipo === 'spesa' ? soldi(m.importo) : null, m.comm ? soldi(m.comm) : null,
      m.corse || null, m.km || null, m.litri || null, m.kmVeicolo || null, m.note || '']),
    ['Totale', '', '', '', soldi(r.tInc), soldi(r.tUscite), soldi(r.tComm - r.tFissi), r.corse || null, r.km || null, r.righe.reduce((t, m) => t + (m.litri || 0), 0) || null, '', ''],
  ];
  const riepilogo = [
    [`TaxiConto - Report ${meta.titolo}`],
    [`Generato il ${meta.generato}`],
    [],
    ['Entrate', soldi(r.tInc)],
    ['Spese registrate', soldi(r.tSpReg)],
    ['Commissioni e costi fissi', soldi(r.tComm)],
    ['Uscite (commissioni comprese)', soldi(r.tSp)],
    ['Saldo (entrate - uscite)', soldi(r.saldo)],
    [],
    ['Giorni lavorati', r.giorni], ['Corse', r.corse], ['Km', r.km],
    [],
    ['Entrate per metodo di pagamento', 'Movimenti', 'Importo', '% entrate', 'Comm. %', 'Fisso a corsa', 'Commissione', 'Netto'],
    ...r.metodi.map((m) => [m.nome, m.n, soldi(m.importo), quota(m.quota), { t: 'n', v: m.tasso / 100, z: '0.00%' }, soldi(m.fisso), soldi(m.comm), soldi(m.importo - m.comm)]),
    [],
    ['Entrate per provenienza', 'Movimenti', 'Importo', '%'],
    ...r.provenienza.map((c) => [c.nome, c.n, soldi(c.importo), quota(c.quota)]),
    [],
    ['Uscite per categoria (commissioni comprese)', 'Movimenti', 'Importo', '%'],
    ...r.spese.map((c) => [c.nome, c.n, soldi(c.importo), quota(c.quota)]),
  ];

  const libro = X.utils.book_new();
  const foglio = (nome, righe, larghezze) => {
    const f = X.utils.aoa_to_sheet(righe);
    f['!cols'] = larghezze.map((wch) => ({ wch }));
    X.utils.book_append_sheet(libro, f, nome);
  };
  foglio('Movimenti', movimenti, [12, 9, 30, 14, 12, 12, 12, 8, 8, 9, 16, 30]);
  foglio('Riepilogo', riepilogo, [34, 11, 13, 11, 10, 13, 13, 13]);
  return new Blob([X.write(libro, { bookType: 'xlsx', type: 'array' })],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/* ---------- CSV ---------- */
export function creaCsv(r, meta = {}) {
  const campo = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const dec = (n) => (n ? String(n).replace('.', ',') : '');
  const righe = r.righe.map((m) => [
    dataIt(m.data), m.tipo === 'incasso' ? 'Incasso' : 'Spesa', campo(m.categoria), campo(m.metodo),
    m.tipo === 'incasso' ? dec(m.importo) : '', m.tipo === 'spesa' ? dec(m.importo) : '', dec(m.comm), m.corse || '', dec(m.km), dec(m.litri), m.kmVeicolo || '', campo(m.note),
  ].join(';'));
  return '\ufeff' + [`Data;Tipo;Categoria;Pagamento;Incasso;Spesa;Commissione;Corse;Km;${colQuantita(meta.unita)};Contachilometri;Note`, ...righe].join('\r\n');
}
