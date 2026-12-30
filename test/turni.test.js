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

test('prospetto: il turno ordinario non cambia dentro la settimana sabato-venerdì', () => {
  for (const data of giorni) {
    if (turni.sabatoDi(data) < turni.INIZIO) continue;
    for (let gruppo = 1; gruppo <= 20; gruppo++) {
      assert.equal(turni.turnoGruppo(data, gruppo), turni.turnoGruppo(turni.sabatoDi(data), gruppo), `${data} gruppo ${gruppo}`);
    }
  }
});

test('scambi: per sette giorni si fa il turno scambiato, con i suoi orari', () => {
  const base = { tipo: 'ordinario', gruppo: 12, licenza: 100 };
  const sabato = '2027-01-23';
  const tabella = turni.turnoDel(sabato, base).turno;
  const nuovo = tabella === 4 ? 5 : 4;
  const p = { ...base, scambi: [{ sabato, turno: nuovo, licenza: 3456 }] };
  for (let i = 0; i < 7; i++) {
    const g = turni.piuGiorni(sabato, i), t = turni.turnoDel(g, p);
    assert.equal(t.turno, nuovo, g);
    assert.equal(t.tabella, tabella);
    assert.equal(t.scambio.licenza, 3456);
    // Stesso orario di un gruppo che quel giorno ha quel turno in tabella.
    const altro = Array.from({ length: 20 }, (_, k) => k + 1).find((k) => turni.turnoGruppo(g, k) === nuovo);
    assert.equal(t.orario, turni.turnoDel(g, { tipo: 'ordinario', gruppo: altro }).orario, g);
  }
  // Prima e dopo la settimana vale la tabella.
  assert.equal(turni.turnoDel(turni.piuGiorni(sabato, -1), p).scambio, null);
  assert.equal(turni.turnoDel(turni.piuGiorni(sabato, 7), p).scambio, null);
  assert.equal(turni.turnoDel(turni.piuGiorni(sabato, 7), p).turno, turni.turnoDel(turni.piuGiorni(sabato, 7), base).turno);
});

test('scambi: dopo notte o seminotte in sostituzione, T5 se in tabella c\'è T1, T2 o T3', () => {
  // Per ogni gruppo e ogni settimana: scambio in notte, poi si guarda la settimana dopo.
  let conT5 = 0, senza = 0;
  for (let gruppo = 1; gruppo <= 20; gruppo++) {
    const base = { tipo: 'ordinario', gruppo, licenza: 100 };
    for (let sab = turni.INIZIO; turni.piuGiorni(sab, 13) <= turni.FINE; sab = turni.piuGiorni(sab, 7)) {
      if (turni.turnoDel(sab, base).turno >= 6) continue;
      const dopo = turni.piuGiorni(sab, 7);
      const t = turni.turnoDel(dopo, { ...base, scambi: [{ sabato: sab, turno: 7 }] });
      if (t.tabella <= 3) { assert.equal(t.turno, 5); assert.equal(t.dopoNotte, true); conT5++; }
      else { assert.equal(t.turno, t.tabella); assert.equal(t.dopoNotte, false); senza++; }
      // Un altro scambio nella settimana dopo ha la precedenza.
      const altro = turni.turnoDel(dopo, { ...base, scambi: [{ sabato: sab, turno: 7 }, { sabato: dopo, turno: 3 }] });
      assert.equal(altro.turno, 3);
      assert.equal(altro.dopoNotte, false);
    }
  }
  assert.ok(conT5 > 0 && senza > 0);
  // Uno scambio in un turno di giorno non cambia la settimana dopo.
  const base = { tipo: 'ordinario', gruppo: 1, licenza: 100 };
  const dopo = turni.piuGiorni(turni.INIZIO, 7);
  assert.equal(turni.turnoDel(dopo, { ...base, scambi: [{ sabato: turni.INIZIO, turno: 4 }] }).dopoNotte, false);
});

test('scambi: per il riposo conta la propria licenza e il turno che si fa', () => {
  // Agosto, periodo A: la licenza 2000 riposa tutta la settimana qualunque turno faccia; la 100 no.
  const sabato = '2027-07-31';
  for (const turno of [1, 4, 7]) {
    assert.equal(turni.turnoDel('2027-08-04', { tipo: 'ordinario', gruppo: 1, licenza: 2000, scambi: [{ sabato, turno, licenza: 100 }] }).riposo, true);
    assert.equal(turni.turnoDel('2027-08-04', { tipo: 'ordinario', gruppo: 1, licenza: 100, scambi: [{ sabato, turno, licenza: 2000 }] }).riposo, false);
  }
});

test('scambi: avvisi su riduzione organico e sul T5 dopo la notte', () => {
  const p = { tipo: 'ordinario', gruppo: 1, licenza: 2000 };
  // Agosto, periodo A (1731–3461): 2000 e 3000 nello stesso periodo, 2000 e 100 no.
  assert.equal(turni.avvisiScambio(p, '2027-07-31', 4, 3000).length, 0);
  assert.match(turni.avvisiScambio(p, '2027-07-31', 4, 100)[0], /riduzione organico/);
  assert.match(turni.avvisiScambio(p, '2027-07-31', 4)[0], /riduzione organico/);
  assert.match(turni.avvisiScambio({ ...p, licenza: 0 }, '2027-07-31', 4, 100)[0], /riduzione organico/);
  // Una settimana normale, anche con riduzione nel fine settimana, non dà avvisi.
  assert.deepEqual(turni.avvisiScambio(p, '2027-02-13', 4, 100), []);
  assert.deepEqual(turni.avvisiScambio(p, '2027-01-23', 4), []);
  // Dicembre-gennaio, periodo A (2163–4326) dal 24 al 28 dicembre.
  assert.match(turni.avvisiScambio({ ...p, licenza: 3000 }, '2027-12-25', 4, 100)[0], /riduzione organico/);
  assert.equal(turni.avvisiScambio({ ...p, licenza: 3000 }, '2027-12-25', 4, 4000).length, 0);
  // Turno di notte: avviso sul T5.
  assert.match(turni.avvisiScambio(p, '2027-07-31', 7, 3000)[0], /T5/);
});

test('scambi: gli eventi segnalano il cambio dovuto allo scambio', () => {
  const base = { tipo: 'ordinario', gruppo: 12, licenza: 100 };
  const sabato = '2027-02-13';
  // Un turno diverso sia da quello in tabella sia da quello della settimana prima.
  const occupati = [turni.turnoDel(sabato, base).turno, turni.turnoDel(turni.piuGiorni(sabato, -1), base).turno];
  const nuovo = [1, 2, 3].find((n) => !occupati.includes(n));
  const lista = turni.eventi({ ...base, scambi: [{ sabato, turno: nuovo }] }, '2027-02-10', 4);
  const cambio = lista.find((e) => e.tipo === 'cambio' && e.data === sabato);
  assert.ok(cambio);
  assert.equal(cambio.turno.turno, nuovo);
  assert.ok(cambio.turno.scambio);
});

test('proposte di cambio: una proposta accettata diventa uno scambio per tutti e due', () => {
  const sabato = '2027-02-06';
  const io = { tipo: 'ordinario', gruppo: 1, licenza: 100, mu: false };
  const mioT = turni.turnoGruppo(sabato, 1);
  const altroG = [...Array(20).keys()].map((i) => i + 1).find((g) => turni.turnoGruppo(sabato, g) !== mioT);
  const altroT = turni.turnoGruppo(sabato, altroG);
  const lui = { tipo: 'ordinario', gruppo: altroG, licenza: 3456, mu: false };
  const aperta = { id: 'c1', da: 'A', daNome: 'Anna', daLicenza: 100, daMu: false, daTurno: mioT, sabato, cerca: 0, stato: 'aperta' };
  assert.deepEqual(turni.scambiDaCambi([aperta], 'A'), []);
  assert.equal(turni.motivoNoCambio(aperta, lui, 'B'), '');
  const fatta = { ...aperta, stato: 'accettata', con: 'B', conNome: 'Bruno', conLicenza: 3456, conMu: false, conTurno: altroT };
  const [mio] = turni.scambiDaCambi([fatta], 'A'), [suo] = turni.scambiDaCambi([fatta], 'B');
  assert.equal(turni.turnoDel(sabato, { ...io, scambi: [mio] }).turno, altroT);
  assert.equal(turni.turnoDel(sabato, { ...lui, scambi: [suo] }).turno, mioT);
  assert.equal(mio.licenza, 3456);
  assert.equal(suo.nota, 'Anna');
  assert.deepEqual(turni.scambiDaCambi([fatta], 'C'), []);
  assert.deepEqual(turni.scambiDaCambi([{ ...fatta, stato: 'annullata' }], 'A'), []);
});

test('proposte di cambio: quando non si può accettare', () => {
  const sabato = '2027-02-06';
  const mioT = turni.turnoGruppo(sabato, 1);
  const stesso = [...Array(20).keys()].map((i) => i + 1).find((g) => g !== 1 && turni.turnoGruppo(sabato, g) === mioT);
  const altroG = [...Array(20).keys()].map((i) => i + 1).find((g) => turni.turnoGruppo(sabato, g) !== mioT);
  const altroT = turni.turnoGruppo(sabato, altroG);
  const c = { id: 'c1', da: 'A', daLicenza: 100, daTurno: mioT, sabato, cerca: 0, stato: 'aperta' };
  const lui = { tipo: 'ordinario', gruppo: altroG, licenza: 3456, mu: false };
  assert.match(turni.motivoNoCambio(c, lui, 'A'), /tua proposta/);
  assert.match(turni.motivoNoCambio({ ...c, stato: 'accettata' }, lui, 'B'), /non è più disponibile/);
  assert.match(turni.motivoNoCambio(c, { ...lui, licenza: 0 }, 'B'), /licenza/);
  assert.match(turni.motivoNoCambio(c, { ...lui, gruppo: stesso }, 'B'), /anche tu/);
  assert.match(turni.motivoNoCambio(c, { ...lui, scambi: [{ sabato, turno: 1 }] }, 'B'), /già uno scambio/);
  const diverso = [1, 2, 3, 4, 5, 6, 7].find((t) => t !== altroT && t !== mioT);
  assert.match(turni.motivoNoCambio({ ...c, cerca: diverso }, lui, 'B'), /Cerca il T/);
  assert.equal(turni.motivoNoCambio({ ...c, cerca: altroT }, lui, 'B'), '');
});

test('scadenza: dopo turno fisso o esenzione si torna ai turni del gruppo', () => {
  const scade = '2027-05-06', gruppo = 16, licenza = 3456;
  const ordinario = { tipo: 'ordinario', gruppo, licenza };
  for (const tipo of ['mattina', 'pomeriggio', 'intermedio', 'seminotte', 'notte']) {
    const fisso = { tipo, gruppo, licenza }, p = { ...fisso, scade };
    for (const data of giorni) assert.deepEqual(turni.turnoDel(data, p), turni.turnoDel(data, data <= scade ? fisso : ordinario), `${tipo} ${data}`);
    // Senza gruppo non si sa a quali turni tornare: resta il turno impostato.
    const senza = { tipo, licenza, gruppo: 0 };
    assert.deepEqual(turni.turnoDel('2027-06-01', { ...senza, scade }), turni.turnoDel('2027-06-01', senza));
  }
  // Al turno ordinario la scadenza non cambia niente.
  assert.deepEqual(turni.turnoDel('2027-06-01', { ...ordinario, scade }), turni.turnoDel('2027-06-01', ordinario));
});

test('scadenza: le proposte di cambio usano il turno del gruppo', () => {
  const p = { tipo: 'mattina', gruppo: 16, licenza: 3456, scade: '2027-05-06' };
  const sabato = giorni.find((g) => g > p.scade && turni.sabatoDi(g) === g && turni.turnoGruppo(g, 16) >= 3);
  const c = { da: 'altro', stato: 'aperta', sabato, cerca: turni.turnoGruppo(sabato, 16), daTurno: 1 };
  assert.equal(turni.motivoNoCambio(c, p, 'io'), '');
});
