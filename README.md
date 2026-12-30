# Lista de Revelion

Listă de cumpărături cu cantități, prețuri, totaluri și bifare. Este un site static, fără pas de build.

Aplicația merge imediat, dar salvează lista doar pe dispozitivul tău. Ca lista să fie comună, în timp real, urmează pasul 1.

## 1. Lista comună (Firebase, gratuit)

1. Intră pe [console.firebase.google.com](https://console.firebase.google.com) și creează un proiect. Google Analytics nu e necesar.
2. În proiect, deschide **Firestore Database** și creează baza de date. Alege o locație din Europa și modul **production**.
3. În fila **Rules**, înlocuiește tot textul cu conținutul fișierului [firestore.rules](firestore.rules), apoi apasă **Publish**.
4. În **Project settings → General → Your apps**, adaugă o aplicație **Web** (`</>`). Nu bifa Firebase Hosting.
5. Copiază obiectul `firebaseConfig` afișat și pune-l în [firebase-config.js](firebase-config.js), în locul lui `null`:

   ```js
   window.FIREBASE_CONFIG = {
     apiKey: "...",
     authDomain: "...",
     projectId: "...",
     appId: "..."
   };
   ```

Valorile acestea sunt publice prin natura lor, deci pot sta într-un repository public.

## 2. Publicarea pe GitHub Pages

1. Creează un repository nou pe GitHub.
2. Încarcă fișierele din acest folder: `index.html`, `style.css`, `app.js`, `seed.js`, `firebase-config.js`, `firestore.rules` și `README.md`.
3. În **Settings → Pages**, alege **Deploy from a branch**, ramura `main`, folderul `/ (root)`, apoi **Save**.
4. După un minut sau două, site-ul apare la `https://<utilizator>.github.io/<repository>/`.

## 3. Trimite lista prietenilor

1. Deschide site-ul publicat și apasă **Creează lista comună**. Fă asta o singură dată.
2. Apasă **Copiază linkul listei** și trimite linkul celorlalți.

Oricine are linkul poate vedea și modifica lista, așa că nu îl pune public. Nu pune linkul nici în repository.

## Bine de știut

- Prețul este pe unitate, iar totalul se calculează singur. Pentru produsele în grame sau mililitri, scrie prețul pe kg sau pe litru.
- Poți scrie `4 caserole` direct la cantitate; numărul și unitatea se separă singure.
- La cantitate și preț, Enter trece la produsul următor, iar Escape renunță la modificare.
- Fișierul CSV se deschide în Excel sau Google Sheets.
- `seed.js` conține lista inițială. Contează doar la prima deschidere sau la crearea listei comune.
