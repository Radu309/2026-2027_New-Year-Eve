/*
  Configurația Firebase pentru lista comună (pașii sunt în README.md).

  Aceste valori sunt gândite de Firebase să fie publice, deci pot sta în
  repository. Accesul la date este controlat de regulile din firestore.rules.

  Cu `window.FIREBASE_CONFIG = null;` aplicația salvează doar pe dispozitiv.
*/
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyALRp8GauXjbhcblM9LpiXgdWuZhgt5rV4",
  authDomain: "new-year-ev-list.firebaseapp.com",
  projectId: "new-year-ev-list",
  storageBucket: "new-year-ev-list.firebasestorage.app",
  messagingSenderId: "1070839310543",
  appId: "1:1070839310543:web:36a8cff4518e0de40fafba",
};

// Lista pe care o deschide site-ul. Alt cod (20-40 de litere și cifre) înseamnă altă listă, goală.
window.LIST_CODE = "revelion2027listacomuna";
