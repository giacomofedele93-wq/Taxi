import test from 'node:test';
import assert from 'node:assert/strict';
import * as turni from '../js/turni.js';
import { GIORNI, ORARI, RIPOSI } from '../js/turni-dati.js';

const giorni = [];
for (let d = turni.INIZIO; d <= turni.FINE; d = turni.piuGiorni(d, 1)) giorni.push(d);

test('date: piuGiorni e sabatoDi', () => {
  assert.equal(turni.piuGiorni('2027-02-28', 1), '2027-03-01');
  assert.equal(turni.piuGiorni('2028-01-01', -1), '2027-12-31');
  assert.equal(turni.piuGiorni('2027-03-27', 2), '2027-03-29'); // attraverso il cambio dell'ora
  assert.equal(turni.sabatoDi('2027-01-16'), '2027-01-16');     // un sabato
  assert.equal(turni.sabatoDi('2027-01-22'), '2027-01-16');     // il venerdì dopo
  assert.equal(turni.sabatoDi('2027-01-23'), '2027-01-23');
});

test('prospetto: una riga per ogni giorno del periodo, nel formato previsto', () => {
  assert.equal(GIORNI.length, giorni.length);
  for (const riga of GIORNI) {
    assert.match(riga, /^[1-7]{20}\d[12][45]\d{2}$/);
    assert.ok(ORARI[Number(riga[20])], `orari mancanti: ${riga}`);
    assert.ok(Number(riga.slice(23)) < RIPOSI.length, `riposo mancante: ${riga}`);
  }
  assert.equal(turni.sabatoDi(turni.INIZIO), turni.INIZIO, 'il prospetto inizia di sabato');
});

test('profilo: quando basta per calcolare il turno', () => {
  assert.equal(turni.profiloCompleto(null), false);
  assert.equal(turni.profiloCompleto({ tipo: '' }), false);
  assert.equal(turni.profiloCompleto({ tipo: 'ordinario', gruppo: 0 }), false);
  assert.equal(turni.profiloCompleto({ tipo: 'ordinario', gruppo: 20 }), true);
  assert.equal(turni.profiloCompleto({ tipo: 'mattina', licenza: 0 }), false);
  assert.equal(turni.profiloCompleto({ tipo: 'mattina', licenza: 3456 }), true);
  assert.equal(turni.profiloCompleto({ tipo: 'notte' }), true);
});

test('turno: niente fuori dal periodo o con profilo incompleto', () => {
  const p = { tipo: 'ordinario', gruppo: 1 };
  assert.equal(turni.turnoDel(turni.piuGiorni(turni.INIZIO, -1), p), null);
  assert.equal(turni.turnoDel(turni.piuGiorni(turni.FINE, 1), p), null);
  assert.equal(turni.turnoDel(turni.INIZIO, { tipo: 'ordinario' }), null);
  assert.ok(turni.turnoDel(turni.INIZIO, p));
  assert.ok(turni.turnoDel(turni.FINE, p));
});

test('turno ordinario: ogni gruppo ha un turno valido in ogni giorno', () => {
  for (const data of giorni) {
    for (let gruppo = 1; gruppo <= 20; gruppo++) {
      const t = turni.turnoDel(data, { tipo: 'ordinario', gruppo, licenza: 3456 });
      assert.ok(t.turno >= 1 && t.turno <= 7, `${data} gruppo ${gruppo}`);
      assert.equal(t.nome, turni.NOME_TURNO[t.turno]);
      assert.match(t.orario, /^\d{2}:\d{2}–\d{2}:\d{2}$/);
      assert.equal(t.data, data);
    }
  }
});

test('turni fissi: pari e dispari si alternano, le esenzioni non cambiano mai turno', () => {
  for (const data of giorni) {
    const turno = (tipo, licenza) => turni.turnoDel(data, { tipo, licenza }).turno;
    assert.deepEqual([turno('mattina', 2), turno('mattina', 1)].sort(), [1, 2], data);
    assert.deepEqual([turno('pomeriggio', 2), turno('pomeriggio', 1)].sort(), [4, 5], data);
    assert.equal(turno('intermedio', 0), 3);
    assert.equal(turno('seminotte', 0), 6);
    assert.equal(turno('notte', 0), 7);
  }
});

test('riposi: le settimane di agosto 2027 corrispondono alle regole scritte', () => {
  // Settimana A (31 lug – 7 ago): licenze 1731–3461 e MU 49–97, tutti i turni.
  const mercoledi = '2027-08-04';
  const riposa = (licenza, mu = false) => turni.turnoDel(mercoledi, { tipo: 'ordinario', gruppo: 1, licenza, mu }).riposo;
  assert.equal(riposa(1731), true);
  assert.equal(riposa(3461), true);
  assert.equal(riposa(1730), false);
  assert.equal(riposa(3462), false);
  assert.equal(riposa(49, true), true);
  assert.equal(riposa(97, true), true);
  assert.equal(riposa(98, true), false);
  // Settimana D (21–28 ago): da 6923 a fine numerazione.
  const fine = turni.turnoDel('2027-08-25', { tipo: 'ordinario', gruppo: 1, licenza: 99999 });
  assert.equal(fine.riposo, true);
});

test('riposi: senza licenza si segnala la riduzione organico, non il riposo', () => {
  const t = turni.turnoDel('2027-08-04', { tipo: 'ordinario', gruppo: 1 });
  assert.equal(t.riposo, false);
  assert.equal(t.riduzione, true);
});

test('avvisi: vigilia di Natale e ultimo dell\'anno', () => {
  const p = { tipo: 'ordinario', gruppo: 1 };
  assert.match(turni.turnoDel('2027-12-24', p).nota, /18:00/);
  assert.match(turni.turnoDel('2027-12-31', p).nota, /18:00/);
  assert.equal(turni.turnoDel('2027-12-23', p).nota, '');
});

test('eventi: in ordine, non più di quanti richiesti, dentro il periodo', () => {
  const profili = [
    { tipo: 'ordinario', gruppo: 7, licenza: 3456 },
    { tipo: 'mattina', licenza: 2000 },
    { tipo: 'notte', licenza: 6000 },
    { tipo: 'pomeriggio', licenza: 51, mu: true },
  ];
  for (const p of profili) {
    for (const da of ['2026-12-24', turni.INIZIO, '2027-07-30', '2027-12-20', turni.FINE]) {
      const lista = turni.eventi(p, da, 6);
      assert.ok(lista.length <= 6);
      const quando = lista.map((e) => e.dal || e.data);
      assert.deepEqual(quando, [...quando].sort(), `${p.tipo} dal ${da}`);
      for (const e of lista) {
        assert.ok(['riposo', 'cambio', 'inizio'].includes(e.tipo));
        if (e.tipo === 'riposo') assert.ok(e.dal <= e.al && e.al <= turni.FINE);
        else assert.ok(e.data >= turni.INIZIO && e.data <= turni.FINE && e.turno);
      }
    }
  }
});

test('eventi: prima dell\'inizio del prospetto il primo evento è la nuova turnazione', () => {
  const [primo] = turni.eventi({ tipo: 'ordinario', gruppo: 1, licenza: 3456 }, '2026-12-24', 6);
  assert.equal(primo.tipo, 'inizio');
  assert.equal(primo.data, turni.INIZIO);
});

test('eventi: nessuno con profilo incompleto', () => {
  assert.deepEqual(turni.eventi(null, turni.INIZIO), []);
  assert.deepEqual(turni.eventi({ tipo: 'ordinario' }, turni.INIZIO), []);
});
