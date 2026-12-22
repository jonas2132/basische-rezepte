// Liest die Seiten aus quellen.js und aktualisiert rezepte.json.
// Aufruf: node crawler/crawl.js   (Node 20 oder neuer, keine Abhaengigkeiten)
//
// Hoeflich: robots.txt wird beachtet, mindestens 5 s zwischen Abrufen derselben
// Seite, jede Rezeptseite wird nur einmal geladen, pro Lauf und Quelle hoechstens
// MAX_NEU neue Rezeptseiten (der Rest folgt an den naechsten Tagen).
const fs = require('fs');
const path = require('path');
const quellen = require('./quellen');
const x = require('./extrahieren');

const WURZEL = path.join(__dirname, '..');
const REZEPTE = path.join(WURZEL, 'rezepte.json');
const VERWORFEN = path.join(WURZEL, 'verworfen.json');
const ARCHIV = path.join(WURZEL, 'archiv.json'); // je Quelle: Archiv schon vollstaendig gelesen?
const KENNUNG = 'basische-rezepte-crawler/1.0 (+https://github.com/jonas2132/basische-rezepte)';
const PAUSE_MS = 5000;
const MAX_NEU = 40;           // neue Rezeptseiten je Quelle und Lauf
const MAX_FEEDSEITEN = 30;    // Blaettern im Feed beim ersten Lauf
const PRUEFEN_JE_LAUF = 10;   // bekannte Rezepte, die je Lauf auf 404 geprueft werden

const heute = () => new Date().toISOString().slice(0, 10);
const lesen = (datei, leer) => fs.existsSync(datei) ? JSON.parse(fs.readFileSync(datei, 'utf8')) : leer;

// ---- Netzwerk mit Pause je Host und robots.txt ----
const letzterAbruf = new Map();
const robotsRegeln = new Map();

async function warten(host) {
  const seit = Date.now() - (letzterAbruf.get(host) || 0);
  if (seit < PAUSE_MS) await new Promise(r => setTimeout(r, PAUSE_MS - seit));
  letzterAbruf.set(host, Date.now());
}

async function rohAbruf(url, methode = 'GET') {
  await warten(new URL(url).host);
  return fetch(url, {method: methode, headers: {'User-Agent': KENNUNG}, redirect: 'follow',
    signal: AbortSignal.timeout(30000)});
}

// Disallow-Regeln fuer "*" und fuer unsere Kennung; Muster mit * und $.
async function erlaubt(url) {
  const u = new URL(url);
  if (!robotsRegeln.has(u.host)) {
    let regeln = [];
    try {
      const antwort = await rohAbruf(`${u.origin}/robots.txt`);
      if (antwort.ok) regeln = robotsLesen(await antwort.text());
    } catch { /* ohne robots.txt gilt alles als erlaubt */ }
    robotsRegeln.set(u.host, regeln);
  }
  const pfad = u.pathname + u.search;
  let bestes = null;
  for (const r of robotsRegeln.get(u.host)) {
    if (r.muster.test(pfad) && (!bestes || r.laenge > bestes.laenge)) bestes = r;
  }
  return !bestes || bestes.erlauben;
}

function robotsLesen(text) {
  const regeln = [];
  let agents = [], gruppeHatRegeln = false;
  for (const roh of text.split('\n')) {
    const zeile = roh.replace(/#.*/, '').trim();
    const m = zeile.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const [, feld, wert] = m;
    if (/^user-agent$/i.test(feld)) {
      if (gruppeHatRegeln) {agents = []; gruppeHatRegeln = false;}
      agents.push(wert.toLowerCase());
    } else if (/^(dis)?allow$/i.test(feld)) {
      gruppeHatRegeln = true;
      const fuerUns = agents.some(a => a === '*' || KENNUNG.toLowerCase().startsWith(a));
      if (!fuerUns || (!wert && /^disallow$/i.test(feld))) continue;
      const muster = new RegExp('^' + wert.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$|\$$/, '$'));
      regeln.push({muster, erlauben: /^allow$/i.test(feld), laenge: wert.length});
    }
  }
  return regeln;
}

async function holeText(url) {
  if (!(await erlaubt(url))) throw new Error(`robots.txt sperrt ${url}`);
  const antwort = await rohAbruf(url);
  if (!antwort.ok) {const f = new Error(`HTTP ${antwort.status} ${url}`); f.status = antwort.status; throw f;}
  return antwort.text();
}

// ---- Rezepte einer Quelle sammeln ----
// Solange das Archiv einer Quelle nicht vollstaendig gelesen ist, wird bei
// jedem Lauf geblaettert bzw. die Sitemap gelesen; danach reicht der Feed.
async function kandidaten(quelle, archivLesen) {
  const liste = [];
  const seiten = quelle.feedSeiten && archivLesen ? MAX_FEEDSEITEN : 1;
  for (let s = 1; s <= seiten; ++s) {
    const url = s === 1 ? quelle.feed : `${quelle.feed}${quelle.feed.includes('?') ? '&' : '?'}paged=${s}`;
    let eintraege;
    try { eintraege = x.feedLesen(await holeText(url)); } catch (f) {
      if (s === 1) throw f;
      break; // Ende des Archivs
    }
    if (!eintraege.length) break;
    liste.push(...eintraege);
  }
  if (quelle.sitemap && archivLesen) {
    try {
      const urls = x.sitemapLesen(await holeText(quelle.sitemap)).filter(u => quelle.sitemapMuster.test(u));
      for (const link of urls) liste.push({titel: '', link, kategorien: []});
    } catch (f) { console.warn(`  Sitemap nicht lesbar: ${f.message}`); }
  }
  return liste;
}

async function details(quelle, kandidat, url) {
  if (quelle.details === 'schlagwoerter') {
    return {titel: kandidat.titel, zutaten: x.schlagwortZutaten(kandidat.kategorien, quelle.kategorien || []), minuten: null};
  }
  const html = await holeText(url);
  if (quelle.details === 'jsonld') {
    const r = x.jsonLdRezept(html);
    return {
      titel: kandidat.titel || (r && r.name) || x.seitenTitel(html),
      zutaten: r && Array.isArray(r.recipeIngredient) ? x.hauptzutaten(r.recipeIngredient) : [],
      minuten: r ? x.jsonLdDauer(r) : null,
    };
  }
  if (quelle.details === 'veggielicious') {
    return {titel: kandidat.titel || x.seitenTitel(html), zutaten: x.hauptzutaten(x.veggieliciousZutaten(html)),
      minuten: x.textDauer(html)};
  }
  throw new Error(`unbekannte Detailart ${quelle.details}`);
}

async function quelleVerarbeiten(quelle, rezepte, verworfen, archiv) {
  const bekannt = new Set(rezepte.filter(r => r.quelle === quelle.name).map(r => r.url));
  const archivLesen = !archiv[quelle.name];
  const liste = await kandidaten(quelle, archivLesen);
  let neu = 0, geladen = 0, aufgeschoben = 0;
  const schonGesehen = new Set();
  for (const k of liste) {
    let url;
    try { url = x.urlBereinigen(k.link); } catch { continue; }
    if (bekannt.has(url) || verworfen[url] || schonGesehen.has(url)) continue;
    schonGesehen.add(url);
    if (url.length > x.MAX_URL) {verworfen[url] = 'Link zu lang'; continue;}
    if (k.titel && !x.istGericht(x.titelBereinigen(k.titel), k.kategorien, quelle.pflicht)) {
      verworfen[url] = 'kein Gericht'; continue;
    }
    if (quelle.details !== 'schlagwoerter' && geladen >= MAX_NEU) {++aufgeschoben; continue;} // naechster Lauf
    try {
      if (quelle.details !== 'schlagwoerter') ++geladen;
      const d = await details(quelle, k, url);
      const titel = x.titelBereinigen(d.titel);
      if (!titel || !x.istGericht(titel, k.kategorien, quelle.pflicht)) {verworfen[url] = 'kein Gericht'; continue;}
      const eintrag = {id: x.idAusUrl(url), titel, minuten: d.minuten, zutaten: d.zutaten,
        quelle: quelle.name, url, gefunden: heute(), geprueft: heute()};
      if (!x.eintragGueltig(eintrag)) {verworfen[url] = 'ungültig'; continue;}
      rezepte.push(eintrag);
      bekannt.add(url);
      ++neu;
    } catch (f) {
      console.warn(`  übersprungen: ${f.message}`);
      if (f.status === 404 || f.status === 410) verworfen[url] = `HTTP ${f.status}`;
    }
  }
  if (archivLesen && aufgeschoben === 0) archiv[quelle.name] = new Date().toISOString().slice(0, 10);
  if (aufgeschoben) console.log(`  ${aufgeschoben} weitere folgen beim nächsten Lauf`);
  return neu;
}

// Einige bekannte Rezepte pro Lauf pruefen; nur 404/410 entfernt sie.
async function stichprobe(rezepte) {
  const alt = [...rezepte].sort((a, b) => (a.geprueft || '').localeCompare(b.geprueft || '')).slice(0, PRUEFEN_JE_LAUF);
  const weg = new Set();
  for (const r of alt) {
    try {
      if (!(await erlaubt(r.url))) continue;
      const antwort = await rohAbruf(r.url, 'HEAD');
      if (antwort.status === 404 || antwort.status === 410) weg.add(r.id);
      else if (antwort.ok) r.geprueft = heute();
    } catch { /* Netzfehler: beim naechsten Mal */ }
  }
  return weg;
}

async function main() {
  const daten = lesen(REZEPTE, {version: 1, stand: null, rezepte: []});
  const verworfen = lesen(VERWORFEN, {});
  const archiv = lesen(ARCHIV, {});
  const vorherArchiv = JSON.stringify(archiv);
  const vorher = JSON.stringify(daten.rezepte);
  const vorherVerworfen = JSON.stringify(verworfen);
  let rezepte = daten.rezepte;

  for (const quelle of quellen) {
    console.log(`${quelle.name} ...`);
    try {
      const neu = await quelleVerarbeiten(quelle, rezepte, verworfen, archiv);
      console.log(`  ${neu} neue Rezepte`);
    } catch (f) {
      console.warn(`  Quelle nicht erreichbar, bisherige Rezepte bleiben: ${f.message}`);
    }
  }
  const weg = await stichprobe(rezepte);
  if (weg.size) {
    console.log(`${weg.size} Rezepte existieren nicht mehr und werden entfernt.`);
    for (const r of rezepte) if (weg.has(r.id)) verworfen[r.url] = 'nicht mehr vorhanden';
    rezepte = rezepte.filter(r => !weg.has(r.id));
  }

  rezepte.sort((a, b) => a.id.localeCompare(b.id));
  const geaendert = JSON.stringify(rezepte) !== vorher;
  if (geaendert) {
    const ausgabe = {version: 1, stand: new Date().toISOString(), anzahl: rezepte.length, rezepte};
    fs.writeFileSync(REZEPTE, JSON.stringify(ausgabe, null, 1) + '\n');
  }
  if (JSON.stringify(verworfen) !== vorherVerworfen) {
    const sortiert = Object.fromEntries(Object.entries(verworfen).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(VERWORFEN, JSON.stringify(sortiert, null, 1) + '\n');
  }
  if (JSON.stringify(archiv) !== vorherArchiv) fs.writeFileSync(ARCHIV, JSON.stringify(archiv, null, 1) + '\n');
  console.log(`${rezepte.length} Rezepte insgesamt${geaendert ? '' : ', keine Änderung'}.`);
}

if (require.main === module) {
  main().catch(f => { console.error(f); process.exit(1); });
}
module.exports = {robotsLesen};
