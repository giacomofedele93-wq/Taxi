import test from 'node:test';
import assert from 'node:assert/strict';
import { parseImporto, parseQuantita } from '../js/importi.js';

test('importi con la virgola decimale', () => {
  assert.equal(parseImporto('12,50'), 12.5);
  assert.equal(parseImporto('0,3'), 0.3);
  assert.equal(parseImporto(',5'), 0.5);
  assert.equal(parseImporto('12,'), 12);
});

test('il punto tra gruppi di tre cifre separa le migliaia', () => {
  assert.equal(parseImporto('1.850'), 1850);
  assert.equal(parseImporto('1.850,00'), 1850);
  assert.equal(parseImporto('12.345,67'), 12345.67);
  assert.equal(parseImporto('1.234.567'), 1234567);
});

test('negli altri casi il punto è il decimale', () => {
  assert.equal(parseImporto('12.5'), 12.5);
  assert.equal(parseImporto('12.50'), 12.5);
  assert.equal(parseImporto('1850.75'), 1850.75);
  assert.equal(parseImporto('0.300'), 0.3);
});

test('numeri interi, spazi e simbolo dell\'euro', () => {
  assert.equal(parseImporto('1850'), 1850);
  assert.equal(parseImporto(' € 20 '), 20);
  assert.equal(parseImporto('1 850,00 €'), 1850);
  assert.equal(parseImporto('0'), 0);
});

test('arrotonda al centesimo', () => {
  assert.equal(parseImporto('10,005'), 10.01);
  assert.equal(parseImporto('10,004'), 10);
});

test('quello che non è un importo dà NaN', () => {
  for (const testo of ['', '   ', 'abc', '12abc', '1,2,3', '-5', '1e3', '1,850.00', '1.85.0', null, undefined]) {
    assert.ok(Number.isNaN(parseImporto(testo)), `"${testo}" doveva dare NaN`);
  }
});

test('quantità: punto e virgola sono sempre il decimale', () => {
  assert.equal(parseQuantita('33,25'), 33.25);
  assert.equal(parseQuantita('33.250'), 33.25);
  assert.equal(parseQuantita('1.850'), 1.85);
  assert.equal(parseQuantita(' 40 '), 40);
  assert.equal(parseQuantita('38,4567'), 38.457);
  for (const testo of ['', 'abc', '-5', '1.850,00', '33,2,5', null]) {
    assert.ok(Number.isNaN(parseQuantita(testo)), `"${testo}" doveva dare NaN`);
  }
});
