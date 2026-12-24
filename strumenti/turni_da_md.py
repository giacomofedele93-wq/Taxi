#!/usr/bin/env python3
"""Genera js/turni-dati.js dal prospetto dei turni taxi (file .md ricavato dalla determinazione).

Uso:  python3 strumenti/turni_da_md.py Prospetto.md > js/turni-dati.js

Per ogni giorno della tabella ricava: il turno (1-7) di ciascun gruppo 01-20, gli orari dei
turni, in quale turno cadono i turni fissi/esenzioni di mattina e pomeriggio delle licenze
pari, e le licenze non in servizio (riduzione organico).
"""
import json, re, sys
from datetime import date, timedelta

MESI = ['GENNAIO', 'FEBBRAIO', 'MARZO', 'APRILE', 'MAGGIO', 'GIUGNO', 'LUGLIO', 'AGOSTO', 'SETTEMBRE', 'OTTOBRE', 'NOVEMBRE', 'DICEMBRE']
GIORNO = re.compile(r'^(LUNED|MARTED|MERCOLED|GIOVED|VENERD|SABATO|DOMENICA)\S*\s+(\d{1,2})\s+([A-Z]+)\s+(\d{4})$')
ORA = r'(\d{2}:\d{2})\s*[-–]\s*(\d{2}:\d{2})'


def celle(riga):
    return [c.strip() for c in riga.strip().strip('|').split('|')]


def orari(intestazione, venerdi):
    """Dalle intestazioni 'TURNO n hh:mm-hh:mm [VEN hh:mm-hh:mm]' agli orari dei 7 turni."""
    out = []
    for n, testo in enumerate(intestazione[1:8], 1):
        assert testo.startswith(f'TURNO {n} '), testo
        base = re.search(ORA, testo)
        ven = re.search(r'VEN\s+' + ORA, testo)
        scelta = ven if (ven and venerdi) else base
        out.append(f'{scelta.group(1)}-{scelta.group(2)}')
    return out


def riposo(testo):
    """'DALLA 1 ALLA 2882 + MU 1 - 80 PARI E DISPARI DA T1 A T5' -> licenze non in servizio."""
    if testo == 'X':
        return None
    m = re.match(r'^DALLA (\d+) (?:ALLA (\d+)|A FINE NUMERAZIONE \+ PROVV\.) \+ MU (\d+)\s*-\s*(\d+) PARI E DISPARI\s*(.*)$', testo)
    assert m, testo
    ambito = {'': 'tutti', 'TUTTI I TURNI': 'tutti', 'DA T1 A T5': '1-5', 'SOLO T6 E T7': '6-7'}[m.group(5)]
    # a = 0 significa "fino a fine numerazione, provvisorie comprese"
    return {'da': int(m.group(1)), 'a': int(m.group(2) or 0), 'muDa': int(m.group(3)), 'muA': int(m.group(4)), 'turni': ambito}


def main(percorso):
    intestazione, giorni = None, []
    for riga in open(percorso, encoding='utf-8'):
        if not riga.strip().startswith('|'):
            continue
        c = celle(riga)
        if c[0] == 'DATA':
            intestazione = c
            continue
        m = GIORNO.match(c[0].replace('’', '').replace("'", ''))
        if not m:
            continue
        assert len(c) == 9 and intestazione, riga
        data = date(int(m.group(4)), MESI.index(m.group(3)) + 1, int(m.group(2)))
        gruppi, fissi = {}, {}
        for turno in range(1, 8):
            numeri, _, resto = c[turno].partition('+')
            for g in numeri.strip().split('-'):
                assert g.isdigit() and int(g) not in gruppi, riga
                gruppi[int(g)] = turno
            f = re.search(r'LICENZE (PARI|DISPARI) CON TURNI FISSI/ESENZIONI (MATTINA|POMERIGGIO)', resto)
            if f:
                fissi[(f.group(1), f.group(2))] = turno
        assert sorted(gruppi) == list(range(1, 21)), (data, sorted(gruppi))
        assert {fissi[('PARI', 'MATTINA')], fissi[('DISPARI', 'MATTINA')]} == {1, 2}, riga
        assert {fissi[('PARI', 'POMERIGGIO')], fissi[('DISPARI', 'POMERIGGIO')]} == {4, 5}, riga
        giorni.append({
            'data': data, 'gruppi': ''.join(str(gruppi[g]) for g in range(1, 21)),
            'orari': orari(intestazione, data.weekday() == 4),
            'mattinaPari': fissi[('PARI', 'MATTINA')], 'pomeriggioPari': fissi[('PARI', 'POMERIGGIO')],
            'riposo': riposo(c[8]),
        })

    # Controlli: giorni consecutivi, senza buchi né doppioni.
    for a, b in zip(giorni, giorni[1:]):
        assert b['data'] - a['data'] == timedelta(days=1), (a['data'], b['data'])

    def indice(elenco, valore):
        chiave = json.dumps(valore, sort_keys=True)
        if chiave not in elenco:
            elenco.append(chiave)
        return elenco.index(chiave)

    tab_orari, tab_riposi, righe = [], [json.dumps(None)], []
    for g in giorni:
        # 20 cifre (turno dei gruppi 01-20) + orari + turno mattina licenze pari + turno pomeriggio licenze pari + riposo (2 cifre)
        righe.append(f"{g['gruppi']}{indice(tab_orari, g['orari'])}{g['mattinaPari']}{g['pomeriggioPari']}{indice(tab_riposi, g['riposo']):02d}")
    assert len(tab_orari) < 10 and len(tab_riposi) < 100

    print('// File generato da strumenti/turni_da_md.py: non modificare a mano.')
    print(f"// Turni taxi di Roma Capitale dal {giorni[0]['data']:%d/%m/%Y} al {giorni[-1]['data']:%d/%m/%Y}.")
    print(f"export const INIZIO = '{giorni[0]['data']}';")
    print(f"export const FINE = '{giorni[-1]['data']}';")
    print('// Orari dei turni 1-7, nelle varianti usate dal prospetto (feriali, sabato/festivi, ...).')
    print('export const ORARI = [\n' + ',\n'.join('  ' + o for o in tab_orari) + ',\n];')
    print('// Licenze non in servizio: da/a = numeri di licenza (a = 0: fino a fine numerazione, provvisorie comprese),')
    print("// muDa/muA = licenze MU, turni = a chi si applica ('tutti', '1-5' oppure '6-7').")
    print('export const RIPOSI = [\n' + ',\n'.join('  ' + r for r in tab_riposi) + ',\n];')
    print('// Un elemento per giorno a partire da INIZIO: 20 cifre con il turno dei gruppi 01-20, poi indice in ORARI,')
    print('// turno (1 o 2) dei fissi/esenzioni di mattina delle licenze pari, turno (4 o 5) di quelli di pomeriggio')
    print('// delle licenze pari, indice in RIPOSI (2 cifre).')
    print('export const GIORNI = [')
    for i in range(0, len(righe), 4):
        print('  ' + ', '.join(f"'{r}'" for r in righe[i:i + 4]) + ',')
    print('];')
    print(f'{len(giorni)} giorni, {len(tab_orari)} varianti di orario, {len(tab_riposi) - 1} riposi', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1])
