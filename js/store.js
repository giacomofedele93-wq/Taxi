// Accesso ai dati: Firebase (Auth + Firestore) se configurato,
// altrimenti localStorage (modalità demo).
import { firebaseConfig } from './firebase-config.js';

export const isConfigured = !!firebaseConfig.apiKey;

const CDN = 'https://www.gstatic.com/firebasejs/10.14.1/';
let fb = null;   // { auth, db, A (modulo auth), F (modulo firestore) }
let uid = null;

export async function init(onUser) {
  if (!isConfigured) {
    uid = 'locale';
    onUser({ uid, email: 'Modalità demo', local: true });
    return;
  }
  const [appM, A, F] = await Promise.all([
    import(CDN + 'firebase-app.js'),
    import(CDN + 'firebase-auth.js'),
    import(CDN + 'firebase-firestore.js'),
  ]);
  const app = appM.initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  let db;
  try {
    // Cache persistente: l'app funziona anche senza rete e sincronizza dopo.
    db = F.initializeFirestore(app, {
      localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
    });
  } catch {
    db = F.getFirestore(app);
  }
  fb = { auth, db, A, F };
  A.onAuthStateChanged(auth, (u) => {
    uid = u ? u.uid : null;
    onUser(u ? { uid: u.uid, email: u.email, name: u.displayName, verificata: u.emailVerified } : null);
  });
}

/* ---------- Autenticazione ---------- */
export const signInGoogle = () => fb.A.signInWithPopup(fb.auth, new fb.A.GoogleAuthProvider());
export const signInEmail = (email, pw) => fb.A.signInWithEmailAndPassword(fb.auth, email, pw);
export const resetPassword = (email) => fb.A.sendPasswordResetEmail(fb.auth, email);
// Email di conferma dell'indirizzo, per chi entra con email e password.
export const inviaVerifica = () => fb.A.sendEmailVerification(fb.auth.currentUser);
export const signOut = () => (fb ? fb.A.signOut(fb.auth) : Promise.resolve());

/* ---------- Backend locale ---------- */
const lsKey = (coll) => `taxiconto:${coll}`;
const lsRead = (coll) => {
  try { return JSON.parse(localStorage.getItem(lsKey(coll))) || []; } catch { return []; }
};
const listeners = {}; // coll -> Set(fn)
const lsWrite = (coll, list) => {
  localStorage.setItem(lsKey(coll), JSON.stringify(list));
  (listeners[coll] || []).forEach((fn) => fn());
};
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

/* ---------- Dati ---------- */
const col = (coll) => fb.F.collection(fb.db, 'users', uid, coll);
const ref = (coll, id) => fb.F.doc(fb.db, 'users', uid, coll, id);

// Ascolta una collezione in tempo reale. range = { from, to } filtra sul campo "data" (AAAA-MM-GG).
export function subscribe(coll, range, cb, onError) {
  if (!fb) {
    const emit = () => {
      let list = lsRead(coll);
      if (range) list = list.filter((x) => x.data >= range.from && x.data <= range.to);
      cb(list);
    };
    (listeners[coll] ||= new Set()).add(emit);
    emit();
    return () => listeners[coll].delete(emit);
  }
  const { F } = fb;
  const q = range
    ? F.query(col(coll), F.where('data', '>=', range.from), F.where('data', '<=', range.to))
    : col(coll);
  return F.onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError);
}

export function add(coll, data) {
  if (!fb) {
    lsWrite(coll, [...lsRead(coll), { id: newId(), ...data, creato: Date.now() }]);
    return Promise.resolve();
  }
  return fb.F.addDoc(col(coll), { ...data, creato: fb.F.serverTimestamp() });
}

// Come add, ma con l'id scelto da chi chiama (newId): serve per collegare subito due documenti, anche senza rete.
export function crea(coll, id, data) {
  if (!fb) {
    lsWrite(coll, [...lsRead(coll), { id, ...data, creato: Date.now() }]);
    return Promise.resolve();
  }
  return fb.F.setDoc(ref(coll, id), { ...data, creato: fb.F.serverTimestamp() });
}

export function update(coll, id, data) {
  if (!fb) {
    lsWrite(coll, lsRead(coll).map((x) => (x.id === id ? { ...x, ...data } : x)));
    return Promise.resolve();
  }
  return fb.F.updateDoc(ref(coll, id), data);
}

// Crea o aggiorna un documento con id fisso (usato per le impostazioni).
export function set(coll, id, data) {
  if (!fb) {
    const list = lsRead(coll);
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) list[i] = { ...list[i], ...data }; else list.push({ id, ...data });
    lsWrite(coll, list);
    return Promise.resolve();
  }
  return fb.F.setDoc(ref(coll, id), data, { merge: true });
}

export function remove(coll, id) {
  if (!fb) {
    lsWrite(coll, lsRead(coll).filter((x) => x.id !== id));
    return Promise.resolve();
  }
  return fb.F.deleteDoc(ref(coll, id));
}

// Lettura una tantum di tutta la collezione (per il backup completo).
export async function getAll(coll) {
  if (!fb) return lsRead(coll);
  const snap = await fb.F.getDocs(col(coll));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/* ---------- Dati in comune tra gli account ---------- */
// Collezioni fuori da users/{uid}, visibili a tutti gli account autorizzati (es. le proposte di cambio turno).
// In modalità demo stanno in localStorage come le altre.
const colCom = (coll) => fb.F.collection(fb.db, coll);
const refCom = (coll, id) => fb.F.doc(fb.db, coll, id);

export const comune = {
  // da = { campo, valore }: solo i documenti con campo >= valore.
  subscribe(coll, da, cb, onError) {
    if (!fb) {
      const emit = () => cb(lsRead(coll).filter((x) => !da || x[da.campo] >= da.valore));
      (listeners[coll] ||= new Set()).add(emit);
      emit();
      return () => listeners[coll].delete(emit);
    }
    const { F } = fb;
    const q = da ? F.query(colCom(coll), F.where(da.campo, '>=', da.valore)) : colCom(coll);
    return F.onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError);
  },
  add(coll, data) {
    if (!fb) { lsWrite(coll, [...lsRead(coll), { id: newId(), ...data, creato: Date.now() }]); return Promise.resolve(); }
    return fb.F.addDoc(colCom(coll), { ...data, creato: fb.F.serverTimestamp() });
  },
  // Crea o aggiorna un documento con id scelto da chi chiama.
  set(coll, id, data) {
    if (!fb) { lsWrite(coll, [...lsRead(coll).filter((x) => x.id !== id), { id, ...data }]); return Promise.resolve(); }
    return fb.F.setDoc(refCom(coll, id), data, { merge: true });
  },
  update(coll, id, data) {
    if (!fb) { lsWrite(coll, lsRead(coll).map((x) => (x.id === id ? { ...x, ...data } : x))); return Promise.resolve(); }
    return fb.F.updateDoc(refCom(coll, id), data);
  },
  remove(coll, id) {
    if (!fb) { lsWrite(coll, lsRead(coll).filter((x) => x.id !== id)); return Promise.resolve(); }
    return fb.F.deleteDoc(refCom(coll, id));
  },
};
