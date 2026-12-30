import test from 'node:test';
import assert from 'node:assert/strict';
import * as man from '../js/manutenzione.js';

const registro = [
  { data: '2026-03-01', km: 80000, lavori: ['Tagliando', 'Filtri'] },
  { data: '2026-09-01', km: 95000, lavori: ['tagliando '] },
  { data: '2026-10-01', km: 0, lavori: ['Freni anteriori'] },
];

test('lavori: niente vuoti né doppioni', () => {
  assert.deepEqual(man.unisciLavori(['Gomme', ' gomme'], ['', 'Cambio  olio']), ['Gomme', 'Cambio olio']);
});
test('ultimoKm: il più alto per quel lavoro, 0 se manca o senza km', () => {
  assert.equal(man.ultimoKm(registro, 'Tagliando'), 95000);
  assert.equal(man.ultimoKm(registro, 'filtri'), 80000);
  assert.equal(man.ultimoKm(registro, 'Freni anteriori'), 0);
  assert.equal(man.ultimoKm(registro, 'Freni'), 0);
});
test('categoria della spesa: Pneumatici solo se si sono fatte soltanto le gomme', () => {
  assert.equal(man.categoriaSpesa(['Gomme']), 'Pneumatici');
  assert.equal(man.categoriaSpesa(['Gomme', 'Tagliando']), 'Manutenzione e tagliandi');
});
test('descrizione e ordine', () => {
  assert.equal(man.descrizione({ lavori: ['Tagliando', 'Filtri'], officina: 'Rossi' }), 'Tagliando, Filtri · Rossi');
  assert.equal(man.descrizione({ lavori: ['Batteria'], officina: '' }), 'Batteria');
  assert.deepEqual(man.ordina(registro).map((i) => i.data), ['2026-10-01', '2026-09-01', '2026-03-01']);
});
