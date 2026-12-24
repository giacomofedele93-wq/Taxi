import test from 'node:test';
import assert from 'node:assert/strict';
import { calcola, commissioneDi, creaCsv, CAT_COMMISSIONI } from '../js/report.js';

const TASSI = { Uber: 25, 'POS / carta': 1.5 };
const FISSI = { 'POS / carta': { importo: 0.3, ogni: 'corsa' } };

test('commissione: percentuale sull\'importo', () => {
  assert.equal(commissioneDi({ tipo: 'incasso', importo: 40, metodo: 'Uber', corse: 1 }, TASSI), 10);
  assert.equal(commissioneDi({ tipo: 'incasso', importo: 0.1, metodo: 'Uber' }, TASSI), 0.03);
});

test('commissione: il fisso a corsa si moltiplica per le corse (una se non indicate)', () => {
  assert.equal(commissioneDi({ tipo: 'incasso', importo: 100, metodo: 'POS / carta', corse: 4 }, TASSI, FISSI), 2.7);
  assert.equal(commissioneDi({ tipo: 'incasso', importo: 100, metodo: 'POS / carta', corse: 0 }, TASSI, FISSI), 1.8);
});

test('commissione: zero per le spese e per i tipi di pagamento senza regole', () => {
  assert.equal(commissioneDi({ tipo: 'spesa', importo: 50, metodo: 'Uber' }, TASSI, FISSI), 0);
  assert.equal(commissioneDi({ tipo: 'incasso', importo: 50, metodo: 'Contanti', corse: 3 }, TASSI, FISSI), 0);
  assert.equal(commissioneDi({ tipo: 'incasso', importo: 50, metodo: 'Uber' }), 0);
});

test('commissione: un costo fisso periodico non si applica alle corse', () => {
  const fissi = { Uber: { importo: 15, ogni: 'mese' } };
  assert.equal(commissioneDi({ tipo: 'incasso', importo: 40, metodo: 'Uber', corse: 2 }, {}, fissi), 0);
});

const MOVIMENTI = [
  { id: 'a', tipo: 'incasso', data: '2026-12-02', importo: 100, metodo: 'POS / carta', categoria: 'Radiotaxi', corse: 4, km: 30.5 },
  { id: 'b', tipo: 'incasso', data: '2026-12-01', importo: 40, metodo: 'Uber', categoria: 'App', corse: 1, km: 10 },
  { id: 'c', tipo: 'incasso', data: '2026-12-01', importo: 60, metodo: 'Contanti', categoria: 'Radiotaxi', corse: 3, km: 20 },
  { id: 'd', tipo: 'spesa', data: '2026-12-02', importo: 30, metodo: 'Contanti', categoria: 'Lavaggio' },
  // Costo fisso periodico di un tipo di pagamento: una spesa "calcolata".
  { calcolata: true, tipo: 'spesa', data: '2026-12-01', importo: 15, metodo: 'Uber', categoria: CAT_COMMISSIONI },
];

test('report: totali del periodo', () => {
  const r = calcola(MOVIMENTI, TASSI, FISSI);
  assert.equal(r.tInc, 200);
  assert.equal(r.tSpReg, 30);     // spese registrate a mano
  assert.equal(r.tFissi, 15);     // costi fissi periodici
  assert.equal(r.tComm, 27.7);    // 10 (Uber) + 2,70 (POS) + 15 di fissi
  assert.equal(r.tSp, 57.7);      // registrate + commissioni e fissi
  assert.equal(r.tUscite, 45);    // le spese che compaiono come righe
  assert.equal(r.saldo, 142.3);
  assert.equal(r.giorni, 2);
  assert.equal(r.corse, 8);
  assert.equal(r.km, 60.5);
});

test('report: i conti tornano tra loro', () => {
  const r = calcola(MOVIMENTI, TASSI, FISSI);
  const cent = (n) => Math.round(n * 100) / 100;
  assert.equal(cent(r.tInc - r.tSp), r.saldo);
  assert.equal(cent(r.tSpReg + r.tComm), r.tSp);
  assert.equal(cent(r.metodi.reduce((t, m) => t + m.importo, 0)), r.tInc);
  assert.equal(cent(r.provenienza.reduce((t, c) => t + c.importo, 0)), r.tInc);
  assert.equal(cent(r.spese.reduce((t, c) => t + c.importo, 0)), r.tSp);
  assert.equal(cent(r.metodi.reduce((t, m) => t + m.comm, 0)), cent(r.tComm - r.tFissi));
});

test('report: incassi per tipo di pagamento, dal più grande', () => {
  const r = calcola(MOVIMENTI, TASSI, FISSI);
  assert.deepEqual(r.metodi.map((m) => [m.nome, m.n, m.importo, m.comm, m.quota]), [
    ['POS / carta', 1, 100, 2.7, 50],
    ['Contanti', 1, 60, 0, 30],
    ['Uber', 1, 40, 10, 20],
  ]);
  assert.deepEqual(r.metodi.map((m) => [m.tasso, m.fisso]), [[1.5, 0.3], [0, 0], [25, 0]]);
});

test('report: le commissioni finiscono tra le spese, nella loro categoria', () => {
  const r = calcola(MOVIMENTI, TASSI, FISSI);
  const comm = r.spese.find((c) => c.nome === CAT_COMMISSIONI);
  assert.equal(comm.importo, 27.7);
  assert.equal(r.spese.find((c) => c.nome === 'Lavaggio').importo, 30);
});

test('report: righe in ordine di data', () => {
  const r = calcola(MOVIMENTI, TASSI, FISSI);
  assert.deepEqual(r.righe.map((m) => m.data), ['2026-12-01', '2026-12-01', '2026-12-01', '2026-12-02', '2026-12-02']);
});

test('report: senza movimenti è tutto a zero', () => {
  const r = calcola([]);
  assert.equal(r.tInc, 0);
  assert.equal(r.tSp, 0);
  assert.equal(r.saldo, 0);
  assert.deepEqual(r.metodi, []);
  assert.deepEqual(r.righe, []);
});

test('report: gli importi non accumulano errori di arrotondamento', () => {
  const tanti = Array.from({ length: 30 }, (_, i) => ({ tipo: 'incasso', data: '2026-12-01', importo: 0.1, metodo: 'Contanti', creato: i }));
  assert.equal(calcola(tanti).tInc, 3);
});

test('CSV: intestazione, virgola decimale e virgolette raddoppiate', () => {
  const r = calcola([{ tipo: 'incasso', data: '2026-12-01', importo: 12.5, metodo: 'Uber', categoria: 'App', corse: 1, km: 3.2, note: 'cliente "abituale"; aeroporto' }], TASSI);
  const righe = creaCsv(r).replace('\ufeff', '').split('\r\n');
  assert.equal(righe[0], 'Data;Tipo;Categoria;Pagamento;Incasso;Spesa;Commissione;Corse;Km;Litri;Contachilometri;Note');
  assert.equal(righe[1], '01/12/2026;Incasso;"App";"Uber";12,5;;3,13;1;3,2;;;"cliente ""abituale""; aeroporto"');
});

test('CSV: litri e contachilometri dei rifornimenti, con l\'unità del veicolo nell\'intestazione', () => {
  const r = calcola([{ tipo: 'spesa', data: '2026-12-01', importo: 60, metodo: 'Contanti', categoria: 'Carburante / ricarica', litri: 33.25, kmVeicolo: 80000 }]);
  const righe = creaCsv(r, { unita: 'kWh' }).replace('\ufeff', '').split('\r\n');
  assert.equal(righe[0], 'Data;Tipo;Categoria;Pagamento;Incasso;Spesa;Commissione;Corse;Km;kWh;Contachilometri;Note');
  assert.equal(righe[1], '01/12/2026;Spesa;"Carburante / ricarica";"Contanti";;60;;;;33,25;80000;""');
});
