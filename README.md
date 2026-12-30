# TaxiConto

Web app per tenere sotto controllo incassi, spese e scadenze di un taxi.
Sito statico (HTML, CSS, JavaScript senza build) pubblicabile su **GitHub Pages**, con dati e accesso gestiti da **Firebase** (Authentication + Firestore).

## Cosa fa

- **Riepilogo del mese**: utile, incassi, spese, andamento giornaliero, giorni lavorati, incasso medio per giorno, per corsa e per km, spese per categoria, incassi per tipo di pagamento e provenienza, obiettivo mensile.
- **Movimenti**: inserimento rapido di incassi e spese (tasto `+`), modifica, eliminazione, filtro per tipo.
- **Scadenze**: assicurazione, bollo, revisione, tassametro, rate, INPS… con ripetizione automatica e registrazione della spesa quando la segni come fatta.
- **Veicolo**: dati dell'auto e contachilometri, registro di manutenzione (lavori fatti, data, km, officina; se c'è un costo la spesa collegata compare nei movimenti e resta allineata), costi del veicolo e costo per km, rifornimenti e consumi (litri e km annotati nelle spese di carburante), promemoria di manutenzione a chilometri e scadenze dell'auto.
- **Report** (dentro la scheda Movimenti, accanto all'elenco): per giorno, mese, trimestre o anno, con totali, commissioni ed esportazione in PDF (prima pagina di riepilogo, poi l'elenco dei movimenti), Excel e CSV.
- **Turni** (taxi di Roma Capitale): impostando tipo di turno, gruppo e licenza in Altro → Il mio turno, l'app mostra il turno del giorno, il calendario del mese (un tocco su un giorno ne mostra turno e orario), riposi e cambi turno (anche tra le scadenze in arrivo) e un riassunto delle regole. Al proprio turno si può dare una data di scadenza (utile per esenzioni e turni fissi): compare tra le scadenze e dal giorno dopo l'app mostra i turni a rotazione del gruppo indicato. Nella scheda Turni gli utenti dell'app possono proporsi e accettare i cambi turno settimanali (collezione `cambi` di Firestore, in comune tra gli account autorizzati: vedi `firestore.rules`); chi scambia con un collega che non usa l'app può segnarlo a mano.
- **Tipi di pagamento**: ogni account gestisce i propri in Altro → Tipi di pagamento (aggiungi, togli, riordina), con la percentuale di commissione e uno o più costi fissi (a corsa, oppure al mese, al trimestre o all'anno a partire da una data), contati tra le spese.
- **Altro**: obiettivo mensile, backup completo in JSON, uscita dall'account.

L'accesso è riservato agli account autorizzati (vedi sotto); ognuno vede solo i propri dati. Funziona anche senza rete: i dati si sincronizzano al ritorno della connessione.

## Provarla subito (modalità demo)

Finché `js/firebase-config.js` è vuoto, l'app salva i dati solo nel browser.

```bash
python3 -m http.server 8000
```

Poi apri <http://localhost:8000>. In **Altro** trovi "Carica dati di esempio".
(Aprire `index.html` con doppio clic non funziona: serve un server locale.)

## 1. Configurare Firebase

1. Vai su <https://console.firebase.google.com> e crea un progetto (Google Analytics non serve).
2. **Authentication → Inizia → Metodo di accesso**: abilita **Google** e **Email/Password**.
3. **Firestore Database → Crea database**: modalità *produzione*, località `eur3 (Europe)`.
4. **Firestore → Regole**: incolla il contenuto di `firestore.rules` e premi **Pubblica**.
5. **Impostazioni progetto (ingranaggio) → Le tue app → icona `</>`**: registra un'app web e copia i valori di `firebaseConfig` dentro `js/firebase-config.js`.

Le chiavi di `firebaseConfig` non sono segrete: possono stare nel repository pubblico. La protezione dei dati è data dalle regole di Firestore.

## 2. Pubblicare su GitHub Pages

1. Crea un repository vuoto su <https://github.com/new> (ad esempio `taxiconto`).
2. Da questa cartella:

   ```bash
   git init -b main
   git add .
   git commit -m "TaxiConto"
   git remote add origin https://github.com/TUO-UTENTE/taxiconto.git
   git push -u origin main
   ```

3. Su GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, ramo `main`, cartella `/ (root)`, **Save**.
4. Dopo un minuto il sito è su `https://TUO-UTENTE.github.io/taxiconto/`.

## 3. Autorizzare il dominio

In Firebase: **Authentication → Impostazioni → Domini autorizzati → Aggiungi dominio** e inserisci `TUO-UTENTE.github.io`.
Senza questo passaggio l'accesso con Google dà l'errore "Dominio non autorizzato".

## Accesso riservato agli account autorizzati

L'app non permette di creare nuovi account dalla schermata di accesso. Per bloccare davvero gli altri:

1. **Authentication → Impostazioni → Azioni utente**: togli la spunta da **Abilita creazione (registrazione)** e salva. Nessuno potrà più creare un account, nemmeno con Google.
2. **Authentication → Utenti**: copia il tuo **UID utente** ed elimina eventuali account che non riconosci.
3. **Firestore → Regole**: incolla `firestore.rules` (contiene la lista degli UID autorizzati), poi **Pubblica**.

### Aggiungere un'altra persona

Ogni account ha i propri dati, separati da quelli degli altri (`users/{uid}/…`): chi entra per la prima volta parte da zero.

Il proprietario (`UID_PROPRIETARIO` in `js/app.js`, lo stesso di `proprietario()` in `firestore.rules`) apre **Altro → Utenti autorizzati**, scrive l'email della persona e tocca **Autorizza**. L'elenco sta in Firestore (collezione `autorizzati`), non nel codice: le regole non vanno ripubblicate.

- **Con Google**: la persona entra con quell'indirizzo. Se la registrazione è disattivata (passo 1 qui sopra) il suo account va prima creato in **Authentication → Utenti → Aggiungi utente**; in alternativa si riattiva la registrazione: chi non è autorizzato non può comunque leggere né scrivere dati.
- **Con email e password**: crea l'account in **Authentication → Utenti → Aggiungi utente**. Al primo accesso l'app invia un'email di conferma: aperto il link, la persona accede di nuovo.

In alternativa si può ancora aggiungere l'UID alla lista `inElenco()` di `firestore.rules` e ripubblicare le regole.

### Account di sviluppo

Un account il cui UID è anche in `UID_SVILUPPO` (`js/app.js`) vede in **Altro** la scheda **Sviluppo**, con i comandi per caricare dati di esempio o solo uno storico di manutenzione finto, e per cancellare tutti i dati di quell'account. Serve a provare l'app con dati finti senza toccare quelli reali.

## Installarla sul telefono

Apri il sito sul telefono e scegli **Aggiungi a schermata Home** (Safari: tasto Condividi; Chrome: menu ⋮). Si apre a tutto schermo come un'app.

## Struttura

| File | Contenuto |
| --- | --- |
| `index.html` | Pagina e finestre di inserimento |
| `css/style.css` | Stile (chiaro e scuro automatico) |
| `js/app.js` | Viste, calcoli, azioni |
| `js/store.js` | Accesso ai dati: Firebase oppure localStorage in demo |
| `js/aggiorna.js` | Aggiornamento automatico: controlla se sul sito c'è una versione nuova e ricarica l'app (se aggiungi un file all'app, aggiungilo anche all'elenco `FILE`) |
| `js/manutenzione.js` | Registro di manutenzione: lavori tipici, ultimi km, spesa collegata |
| `js/turni.js` | Turno del giorno, riposi, cambi turno e regole riassunte |
| `js/turni-dati.js` | Prospetto dei turni, generato con `python3 strumenti/turni_da_md.py Prospetto.md > js/turni-dati.js` dal testo della determinazione (da rifare a ogni nuova turnazione; regole e avvisi in `js/turni.js` vanno aggiornati a mano) |
| `js/report.js` | Calcoli del report ed esportazione PDF / Excel / CSV (librerie jsPDF e SheetJS caricate da cdnjs alla prima esportazione) |
| `js/importi.js` | Lettura degli importi scritti a mano (`1.850`, `12,50`, `1.850,00`) |
| `js/firebase-config.js` | Configurazione del tuo progetto Firebase |
| `firestore.rules` | Regole di sicurezza da pubblicare su Firestore |
| `test/` | Test automatici di importi, report e turni |

## Test

Con Node.js 20 o più recente, dalla cartella del progetto:

```bash
npm test
```

Non c'è niente da installare. Conviene lanciarli prima di ogni pubblicazione, e dopo aver rigenerato `js/turni-dati.js`.

Dati su Firestore: `users/{uid}/movimenti`, `users/{uid}/scadenze`, `users/{uid}/impostazioni/main`.
Categorie e metodi di pagamento si modificano in cima a `js/app.js`.
