"use strict";

const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/12.8.0/";
const LOCAL_KEY = "revelion.lista";
const CODE_KEY = "revelion.cod";
const MIDNIGHT = new Date(2027, 0, 1);
const MAX_AMOUNT = 1000000;

const $ = (id) => document.getElementById(id);

/* ---------- Numere și prețuri ---------- */

const moneyFmt = new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n) => moneyFmt.format(n) + " lei";
const showNumber = (n) => (n == null ? "" : String(n).replace(".", ","));

/* Întoarce null pentru câmp gol și NaN pentru text care nu e număr. */
function parseNumber(text) {
  let t = text.trim().replace(/\s/g, "").replace(/(lei|ron)$/i, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return NaN;
  const n = Number(t);
  return n <= MAX_AMOUNT ? n : NaN;
}

/* „4 caserole” scris în câmpul de cantitate devine 4 + „caserole”. */
function parseQty(text) {
  const m = text.trim().match(/^([\d.,]+)\s*([^\d.,\s].*)$/);
  return m ? { qty: parseNumber(m[1]), unit: m[2].trim().slice(0, 60) } : { qty: parseNumber(text) };
}

/* Prețul la raft e pe kg sau litru, chiar dacă în listă scrie grame sau ml. */
function pricing(unit) {
  const u = unit.trim().toLowerCase();
  if (/^(g|gr|gram|grame)\.?$/.test(u)) return { factor: 0.001, label: "lei/kg" };
  if (u === "ml") return { factor: 0.001, label: "lei/l" };
  if (/^(kg|kilograme?)$/.test(u)) return { factor: 1, label: "lei/kg" };
  if (/^(l|litr[ui])$/.test(u)) return { factor: 1, label: "lei/l" };
  return { factor: 1, label: "lei" };
}

function totalOf(item) {
  if (item.price == null) return null;
  if (item.qty == null) return item.price; // fără cantitate: prețul e pentru o bucată
  return item.price * item.qty * pricing(item.unit).factor;
}

/* ---------- Date ---------- */

const state = { cats: {}, items: {}, ready: false };
let store = null;

function newId(length = 20) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const max = 256 - (256 % abc.length);
  let id = "";
  while (id.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length))) {
      if (b < max && id.length < length) id += abc[b % abc.length];
    }
  }
  return id;
}

function seedData() {
  const data = { cats: {}, items: {} };
  let order = 0;
  window.SEED.forEach(([name, products], i) => {
    const category = newId();
    data.cats[category] = { name, order: i };
    for (const [product, qty, unit] of products) {
      data.items[newId()] = { category, name: product, qty, unit, price: null, bought: false, order: order++ };
    }
  });
  return data;
}

function readLocal() {
  try {
    const data = JSON.parse(localStorage.getItem(LOCAL_KEY));
    return data && data.cats && data.items ? data : null;
  } catch {
    return null;
  }
}

/*
  Ambele variante de stocare primesc o listă de modificări:
  { kind: "cats" | "items", id, set: obiect | patch: câmpuri | remove: true }
*/
function localStore() {
  const load = () => Object.assign(state, readLocal() || seedData(), { ready: true });
  load();
  window.addEventListener("storage", (e) => {
    if (e.key === LOCAL_KEY) { load(); render(); }
  });
  setStatus("Lista se salvează doar pe acest dispozitiv.");
  return {
    write() {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify({ cats: state.cats, items: state.items }));
      } catch {
        setStatus("Browserul nu permite salvarea. Modificările se pierd la închiderea paginii.", true);
      }
    },
  };
}

async function connect() {
  const [appSdk, fs] = await Promise.all([
    import(FIREBASE_SDK + "firebase-app.js"),
    import(FIREBASE_SDK + "firebase-firestore.js"),
  ]);
  const app = appSdk.initializeApp(window.FIREBASE_CONFIG);
  const db = fs.initializeFirestore(app, {
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  });
  return { fs, db };
}

function sharedStore({ fs, db }, code) {
  const ref = (kind, id) => fs.doc(db, "lists", code, kind === "cats" ? "categories" : "items", id);
  const meta = { cats: null, items: null };

  const listen = (kind, path) =>
    fs.onSnapshot(fs.collection(db, "lists", code, path), { includeMetadataChanges: true }, (snap) => {
      const docs = {};
      snap.forEach((d) => { docs[d.id] = d.data(); });
      state[kind] = docs;
      meta[kind] = { cached: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites, size: snap.size };
      const both = [meta.cats, meta.items];
      if (both.every(Boolean)) {
        const cached = both.some((m) => m.cached);
        state.ready = !cached || both.some((m) => m.size > 0);
        if (cached) setStatus("Fără conexiune. Modificările se trimit când revine internetul.", true);
        else if (both.some((m) => m.pending)) setStatus("Se salvează…");
        else setStatus("Listă comună, sincronizată.");
      }
      render();
    }, showProblem);

  listen("cats", "categories");
  listen("items", "items");

  return {
    write(ops) {
      const batch = fs.writeBatch(db);
      for (const op of ops) {
        if (op.remove) batch.delete(ref(op.kind, op.id));
        else if (op.set) batch.set(ref(op.kind, op.id), op.set);
        else batch.update(ref(op.kind, op.id), op.patch);
      }
      batch.commit().catch((err) => {
        console.error(err);
        toast(err.code === "not-found"
          ? "Produsul a fost șters între timp de altcineva."
          : "Modificarea nu s-a salvat. Încearcă din nou.");
      });
    },
  };
}

function write(ops) {
  for (const op of ops) {
    const group = state[op.kind];
    if (op.remove) delete group[op.id];
    else if (op.set) group[op.id] = op.set;
    else if (group[op.id]) group[op.id] = { ...group[op.id], ...op.patch };
  }
  store.write(ops);
  render();
}

/* ---------- Afișare ---------- */

const view = { filter: "all", query: "", cards: new Map(), rows: new Map() };
const byOrder = (a, b) => a[1].order - b[1].order || (a[0] < b[0] ? -1 : 1);
const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const canFieldSize = CSS.supports("field-sizing", "content");

/* Nu suprascrie câmpul în care se scrie chiar acum. */
function setValue(el, value) {
  if (el !== document.activeElement && el.value !== value) {
    el.value = value;
    el.removeAttribute("aria-invalid");
  }
}

function fitName(el) {
  if (canFieldSize) return;
  el.style.height = "auto";
  if (el.scrollHeight) el.style.height = el.scrollHeight + 2 + "px";
}

/* Mută un nod doar dacă nu e deja la locul lui, ca să nu piardă focusul. */
function place(parent, node, index) {
  if (parent.children[index] !== node) parent.insertBefore(node, parent.children[index] || null);
}

function dropMissing(map, data) {
  for (const [id, el] of map) {
    if (!data[id]) { el.remove(); map.delete(id); }
  }
}

function makeFromTemplate(tpl, map, id) {
  const el = $(tpl).content.firstElementChild.cloneNode(true);
  el.dataset.id = id;
  map.set(id, el);
  return el;
}

function renderRow(id, item) {
  const row = view.rows.get(id) || makeFromTemplate("rowTpl", view.rows, id);
  const field = (f) => row.querySelector(`[data-f="${f}"]`);
  const { label } = pricing(item.unit);
  const total = totalOf(item);

  field("bought").checked = item.bought;
  field("bought").setAttribute("aria-label", `Cumpărat: ${item.name}`);
  setValue(field("name"), item.name);
  setValue(field("qty"), showNumber(item.qty));
  field("qty").setAttribute("aria-label", `Cantitate: ${item.name}`);
  setValue(field("unit"), item.unit);
  field("unit").setAttribute("aria-label", `Unitate: ${item.name}`);
  setValue(field("price"), showNumber(item.price));
  field("price").setAttribute("aria-label", `Preț în ${label}: ${item.name}`);
  row.querySelector("small").textContent = label;
  row.querySelector(".total").textContent = total == null ? "" : money(total);
  row.querySelector(".del").setAttribute("aria-label", `Șterge ${item.name}`);
  row.classList.toggle("done", item.bought);
  row.hidden =
    (view.filter === "todo" && item.bought) ||
    (view.filter === "done" && !item.bought) ||
    (view.query !== "" && !plain(item.name).includes(view.query));
  return row;
}

function render() {
  const cards = $("cards");
  const narrowed = view.filter !== "all" || view.query !== "";
  const cats = Object.entries(state.cats).sort(byOrder);
  const items = Object.entries(state.items).filter(([, i]) => state.cats[i.category]).sort(byOrder);
  let anyVisible = false;

  dropMissing(view.cards, state.cats);
  dropMissing(view.rows, state.items);

  cats.forEach(([id, cat], c) => {
    const card = view.cards.get(id) || makeFromTemplate("cardTpl", view.cards, id);
    const list = card.querySelector("ul");
    const own = items.filter(([, i]) => i.category === id);
    let sum = 0, bought = 0, visible = 0;
    own.forEach(([itemId, item], n) => {
      const row = renderRow(itemId, item);
      place(list, row, n);
      sum += totalOf(item) || 0;
      bought += item.bought;
      visible += !row.hidden;
    });
    setValue(card.querySelector(".cat-name"), cat.name);
    card.querySelector(".cat-del").setAttribute("aria-label", `Șterge categoria ${cat.name}`);
    card.querySelector(".cat-sum").textContent = `${bought}/${own.length}${sum ? " · " + money(sum) : ""}`;
    card.querySelector(".cols").hidden = own.length === 0;
    card.hidden = narrowed && visible === 0;
    anyVisible ||= !card.hidden;
    place(cards, card, c);
  });
  if (!canFieldSize) cards.querySelectorAll("textarea").forEach(fitName);

  let left = 0, paid = 0, done = 0, unpriced = 0;
  for (const [, item] of items) {
    const total = totalOf(item);
    if (total == null) unpriced++;
    if (item.bought) { done++; paid += total || 0; } else left += total || 0;
  }
  $("sumLeft").textContent = money(left);
  $("sumBought").textContent = money(paid);
  $("sumAll").textContent = money(left + paid);
  $("countBought").textContent = `${done} din ${items.length}`;
  $("noPrice").textContent =
    unpriced === 0 ? "" : unpriced === 1 ? "Un produs nu are încă preț." : `${unpriced}${unpriced % 100 >= 20 || unpriced % 100 === 0 ? " de" : ""} produse nu au încă preț.`;
  $("liquid").style.transform = `translateY(${120 * (1 - (items.length ? done / items.length : 0))}px)`;

  const empty = $("empty");
  empty.hidden = anyVisible || !store;
  empty.textContent = !state.ready ? "Se încarcă lista…"
    : cats.length === 0 ? "Lista e goală. Adaugă prima categorie mai jos."
    : "Niciun produs nu se potrivește cu filtrul ales.";
  $("toolbar").hidden = !store || !state.ready;
  $("newCat").hidden = !store || !state.ready || narrowed;
}

function setStatus(text, warn = false) {
  $("status").textContent = text;
  $("status").classList.toggle("warn", warn);
}

let toastTimer;
function toast(text, undo) {
  const el = $("toast"), button = el.querySelector("button");
  el.querySelector("span").textContent = text;
  button.hidden = !undo;
  button.onclick = () => { el.hidden = true; undo(); };
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 8000);
}

function showProblem(err) {
  console.error(err);
  store = null;
  Object.assign(state, { cats: {}, items: {}, ready: false });
  $("welcome").hidden = true;
  $("problem").hidden = false;
  $("problemText").textContent = err.code === "permission-denied"
    ? "Firebase a refuzat accesul. Verifică dacă ai publicat regulile din firestore.rules și dacă linkul listei e complet."
    : "Nu s-a putut face legătura cu Firebase. Verifică internetul și valorile din firebase-config.js.";
  setStatus("");
  render();
}

/* ---------- Editare ---------- */

const cards = $("cards");
const itemIdOf = (el) => el.closest(".row")?.dataset.id;
const catIdOf = (el) => el.closest(".card").dataset.id;
const cleanText = (s) => s.replace(/\s+/g, " ").trim();

function reject(el, message) {
  el.setAttribute("aria-invalid", "true");
  toast(message);
}

cards.addEventListener("focusin", (e) => { e.target.dataset.start = e.target.value; });

cards.addEventListener("focusout", (e) => {
  const el = e.target;
  const field = el.dataset.f;
  const isCat = el.classList.contains("cat-name");
  if (!isCat && (!field || field === "bought")) return;
  if (!store) return;
  if (el.value === el.dataset.start) return void queueMicrotask(render);

  if (isCat) {
    const name = cleanText(el.value);
    if (name) write([{ kind: "cats", id: catIdOf(el), patch: { name } }]);
    else toast("Categoria are nevoie de un nume.");
    return void queueMicrotask(render);
  }

  const id = itemIdOf(el);
  if (!state.items[id]) return;
  let patch;
  if (field === "name") {
    const name = cleanText(el.value);
    if (!name) toast("Produsul are nevoie de un nume.");
    else patch = { name };
  } else if (field === "unit") {
    patch = { unit: cleanText(el.value) };
  } else {
    patch = field === "qty" ? parseQty(el.value) : { price: parseNumber(el.value) };
    if (Number.isNaN(patch[field])) {
      toast(`„${el.value.trim()}” nu este un număr valid. Am păstrat valoarea dinainte.`);
      patch = null;
    }
  }
  if (patch) write([{ kind: "items", id, patch }]);
  queueMicrotask(render); // după ce câmpul a pierdut focusul, afișează valoarea salvată
});

cards.addEventListener("input", (e) => { if (e.target.dataset.f === "name") fitName(e.target); });

cards.addEventListener("change", (e) => {
  if (e.target.dataset.f === "bought") {
    write([{ kind: "items", id: itemIdOf(e.target), patch: { bought: e.target.checked } }]);
  }
});

cards.addEventListener("keydown", (e) => {
  const el = e.target;
  const field = el.dataset.f;
  if (e.isComposing || !(field || el.classList.contains("cat-name")) || field === "bought") return;
  if (e.key === "Escape") {
    el.value = el.dataset.start;
    el.blur();
  } else if (e.key === "Enter") {
    e.preventDefault();
    // La cantitate și preț, Enter coboară pe rândul următor, ca într-un tabel.
    if (field === "qty" || field === "price") {
      const fields = [...cards.querySelectorAll(`.card:not([hidden]) .row:not([hidden]) [data-f="${field}"]`)];
      const next = fields[fields.indexOf(el) + 1];
      if (next) { next.focus(); next.select(); return; }
    }
    el.blur();
  }
});

cards.addEventListener("click", (e) => {
  const button = e.target.closest(".del");
  if (!button) return;
  if (button.classList.contains("cat-del")) {
    const id = catIdOf(button);
    const cat = state.cats[id];
    const own = Object.entries(state.items).filter(([, i]) => i.category === id);
    write([{ kind: "cats", id, remove: true }, ...own.map(([itemId]) => ({ kind: "items", id: itemId, remove: true }))]);
    toast(`Ai șters categoria „${cat.name}”.`, () =>
      write([{ kind: "cats", id, set: cat }, ...own.map(([itemId, set]) => ({ kind: "items", id: itemId, set }))]));
  } else {
    const id = itemIdOf(button);
    const item = state.items[id];
    write([{ kind: "items", id, remove: true }]);
    toast(`Ai șters „${item.name}”.`, () => write([{ kind: "items", id, set: item }]));
  }
});

cards.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target.elements;
  for (const el of e.target.querySelectorAll("input")) el.removeAttribute("aria-invalid");
  const name = cleanText(f.name.value);
  const amount = parseQty(f.qty.value);
  const price = parseNumber(f.price.value);
  if (!name) return reject(f.name, "Scrie numele produsului.");
  if (Number.isNaN(amount.qty)) return reject(f.qty, "Cantitatea trebuie să fie un număr.");
  if (Number.isNaN(price)) return reject(f.price, "Prețul trebuie să fie un număr.");
  const unit = cleanText(f.unit.value) || amount.unit || "";
  resetView();
  write([{
    kind: "items", id: newId(),
    set: { category: catIdOf(e.target), name, qty: amount.qty, unit, price, bought: false, order: Date.now() },
  }]);
  e.target.reset();
  f.name.focus();
});

$("newCat").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = cleanText(e.target.elements.name.value);
  if (!name) return;
  const id = newId();
  write([{ kind: "cats", id, set: { name, order: Date.now() } }]);
  e.target.reset();
  view.cards.get(id).querySelector(".add [name=name]").focus();
});

/* ---------- Bara de unelte ---------- */

function setFilter(filter) {
  view.filter = filter;
  for (const b of document.querySelectorAll("[data-filter]")) {
    b.setAttribute("aria-pressed", String(b.dataset.filter === filter));
  }
}

function resetView() {
  setFilter("all");
  view.query = $("search").value = "";
}

document.querySelector(".filters").addEventListener("click", (e) => {
  const button = e.target.closest("[data-filter]");
  if (button) { setFilter(button.dataset.filter); render(); }
});

$("search").addEventListener("input", (e) => { view.query = plain(e.target.value.trim()); render(); });

function toCsv() {
  const cell = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@]/.test(s)) s = "'" + s; // să nu fie interpretat ca formulă
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [["Categorie", "Produs", "Cantitate", "Unitate", "Preț unitar", "Preț în", "Total (lei)", "Cumpărat"]];
  for (const [id, cat] of Object.entries(state.cats).sort(byOrder)) {
    for (const [, i] of Object.entries(state.items).filter(([, x]) => x.category === id).sort(byOrder)) {
      const total = totalOf(i);
      rows.push([cat.name, i.name, showNumber(i.qty), i.unit, showNumber(i.price), pricing(i.unit).label,
        total == null ? "" : total.toFixed(2).replace(".", ","), i.bought ? "da" : "nu"]);
    }
  }
  return "\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
}

$("csv").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([toCsv()], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "lista-revelion.csv" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$("share").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    toast("Link copiat. Trimite-l celor cu care faci cumpărăturile.");
  } catch {
    window.prompt("Copiază linkul listei:", location.href);
  }
});

/* ---------- Numărătoarea inversă ---------- */

function tick() {
  const left = Math.ceil((MIDNIGHT - Date.now()) / 1000);
  if (left <= 0) {
    $("countdown").hidden = true;
    $("countdownNote").textContent = "La mulți ani, 2027!";
    return;
  }
  const parts = { d: Math.floor(left / 86400), h: Math.floor(left / 3600) % 24, m: Math.floor(left / 60) % 60, s: left % 60 };
  const names = { d: ["zi", "zile"], h: ["oră", "ore"], m: ["minut", "minute"], s: ["secundă", "secunde"] };
  for (const k in parts) {
    document.querySelector(`[data-t="${k}"]`).textContent = k === "d" ? parts[k] : String(parts[k]).padStart(2, "0");
    document.querySelector(`[data-l="${k}"]`).textContent = names[k][parts[k] === 1 ? 0 : 1];
  }
  setTimeout(tick, 1000 - (Date.now() % 1000));
}

/* ---------- Pornire ---------- */

function codeFrom(text) {
  const m = text.trim().match(/(?:^|lista=)([A-Za-z0-9]{20,40})$/);
  return m && m[1];
}

function remember(code) {
  try { localStorage.setItem(CODE_KEY, code); } catch { /* linkul rămâne în bara de adrese */ }
}

function openShared(connection, code) {
  remember(code);
  history.replaceState(null, "", "#lista=" + code);
  $("welcome").hidden = true;
  $("share").hidden = false;
  store = sharedStore(connection, code);
  setStatus("Se conectează…");
  render();
}

async function start() {
  tick();
  $("retry").addEventListener("click", () => location.reload());

  if (!window.FIREBASE_CONFIG) {
    store = localStore();
    store.write();
    return render();
  }

  render();
  setStatus("Se conectează…");
  let connection;
  try {
    connection = await connect();
  } catch (err) {
    return showProblem(err);
  }

  window.addEventListener("hashchange", () => { if (codeFrom(location.hash)) location.reload(); });

  let saved = null;
  try { saved = localStorage.getItem(CODE_KEY); } catch { /* fără stocare locală */ }
  const code = codeFrom(location.hash) || codeFrom(saved || "");
  if (code) return openShared(connection, code);

  setStatus("");
  $("welcome").hidden = false;
  $("createList").addEventListener("click", () => {
    const data = readLocal() || seedData();
    openShared(connection, newId(24));
    write([
      ...Object.entries(data.cats).map(([id, set]) => ({ kind: "cats", id, set })),
      ...Object.entries(data.items).map(([id, set]) => ({ kind: "items", id, set })),
    ]);
  });
  $("joinForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const joined = codeFrom($("joinCode").value);
    if (joined) openShared(connection, joined);
    else reject($("joinCode"), "Linkul nu pare complet. Copiază-l din nou, cu tot cu partea de după #.");
  });
}

start();
