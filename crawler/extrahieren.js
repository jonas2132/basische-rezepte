// Reine Funktionen ohne Netzwerk: Feeds lesen, Titel bereinigen, Zutaten und
// Dauer finden, filtern. Getestet in test/extrahieren.test.js.
const crypto = require('crypto');

const MAX_TITEL = 60;
const MAX_ZUTAT = 20;
const MAX_ZUTATEN = 4;
const MAX_URL = 120;

function entitaeten(s) {
  const benannt = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…'};
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => benannt[n.toLowerCase()] ?? m);
}

const ohneTags = s => s.replace(/<[^>]*>/g, ' ');
const leer = s => s.replace(/\s+/g, ' ').trim();
const cdata = s => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1');

// RSS: Titel, Link und Kategorien je Eintrag.
function feedLesen(xml) {
  const eintraege = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const feld = name => {
      const f = it.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`));
      return f ? leer(entitaeten(cdata(f[1]))) : '';
    };
    const kategorien = [...it.matchAll(/<category\b[^>]*>([\s\S]*?)<\/category>/g)]
      .map(k => leer(entitaeten(cdata(k[1])))).filter(Boolean);
    const link = feld('link');
    if (link) eintraege.push({titel: feld('title'), link, kategorien});
  }
  return eintraege;
}

function sitemapLesen(xml) {
  return [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(m => entitaeten(m[1]));
}

// Tracking-Anhaenge und Sprungmarken entfernen.
function urlBereinigen(u) {
  const url = new URL(entitaeten(u));
  url.hash = '';
  for (const k of [...url.searchParams.keys()]) if (/^utm_/i.test(k)) url.searchParams.delete(k);
  return url.toString();
}

const idAusUrl = u => crypto.createHash('sha1').update(u).digest('hex').slice(0, 8);

// Kuerzt an einer Wortgrenze.
function kuerzen(s, max) {
  const zeichen = [...s];
  if (zeichen.length <= max) return s;
  const teil = zeichen.slice(0, max + 1).join('');
  const i = teil.lastIndexOf(' ');
  return (i > max / 2 ? teil.slice(0, i) : zeichen.slice(0, max).join('')).replace(/[\s,;:–-]+$/, '');
}

const TITEL_ZUSAETZE = /^(werbung|anzeige|rezept|basisch|basenüberschüssig|basenueberschuessig|vegan|vegetarisch|glutenfrei|laktosefrei|zuckerfrei)$/i;

// "[basisch] Brokkoli Püree – Rezept", "Lauch in Kokos *vegan *basisch" -> Kern des Titels
function titelBereinigen(t) {
  let s = leer(entitaeten(t))
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/(^|\s)\*\S+/g, ' ');
  s = s.split(/\s+[|–—-]\s+/).map(leer).filter(teil => teil && !TITEL_ZUSAETZE.test(teil)).join(' – ');
  return kuerzen(leer(s), MAX_TITEL);
}

const EINHEITEN = 'kg|g|mg|ml|l|cl|dl|EL|TL|Msp\\.?|Prisen?|Stück|Stk\\.?|Bund|Dosen?|Becher|Tassen?|Schuss|Handvoll|Zehen?|cm|Packung(?:en)?|Pck\\.?|Scheiben?|Blätter|Blatt|Stängel|Stiele?|Zweige?|Kapseln?|Streifen|Rollen?|Dolden?|Stangen?|Knollen?|Köpfe?|Kopf|Gläser|Glas|Spritzer|Tropfen|etwas|einige|wenig';
const ZAHL = '[\\d½¼¾⅓⅔.,/]+';
const MENGE = new RegExp(`^(?:ca\\.|etwa|je)?\\s*(?:${ZAHL}(?:\\s*[–-]\\s*${ZAHL})?\\s*)?(?:(${EINHEITEN})\\b\\.?)?\\s*`, 'i');
const KLEINE_EINHEIT = /^(EL|TL|Msp\.?|Prisen?|Schuss|Spritzer|Tropfen|etwas|wenig)$/i;
const NEBENSACHE = /salz|pfeffer|wasser|^öl$|öl\b|pulver|muskat|kurkuma|curry|kümmel|zimt|gewürz|kräuter|mehl|stärke|backpulver|natron|essig|hefeflocken|zucker|honig|senf|brühe|zitronensaft|limettensaft|sirup|vanille|chili(flocken)?$|paprika(pulver)?$|oregano|thymian|rosmarin|lorbeer|nelke|ingwerpulver|knoblauchpulver/i;

// Eine Zutatenzeile -> {name, gewicht}; gewicht ordnet nach Menge (Gramm zaehlt).
function zutatLesen(zeile) {
  let s = leer(entitaeten(ohneTags(zeile)))
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\*\S*/g, ' ');
  s = leer(s);
  const m = s.match(MENGE);
  const menge = parseFloat((s.match(/^(?:ca\.|etwa)?\s*([\d.,]+)/i) || [])[1]?.replace(',', '.'));
  const einheit = m && m[1] ? m[1] : '';
  s = s.slice(m ? m[0].length : 0);
  const stuecke = s.split(',').map(leer);
  s = stuecke.find(st => /(^|\s)[A-ZÄÖÜ]/.test(st)) || stuecke[0];
  s = s.split(/\s+(?:oder|und|aus|für|zum|zur|nach|je nach|mit|ohne|zB|z\.B\.)\s+/i)[0];
  // fuehrende Eigenschaftswoerter entfernen: "grüne Oliven" -> "Oliven"
  const woerter = leer(s).split(' ');
  // ... und Einheiten nach Eigenschaftswoertern: "große Scheiben rustikales Brot" -> "Brot"
  const nurEinheit = new RegExp(`^(${EINHEITEN})$`, 'i');
  while (woerter.length > 1 && (/^[a-zäöüß]/.test(woerter[0]) || nurEinheit.test(woerter[0]))) woerter.shift();
  let name = leer(woerter.join(' ')).replace(/[\s/–-]+$/, '');
  if (/^(Bete|Beete)$/.test(name)) name = 'Rote ' + name;
  if (!/[A-Za-zÄÖÜäöüß]{3}/.test(name) || /^[a-zäöüß]/.test(name)) name = ''; // nur Hauptwoerter
  let gewicht = 100;
  if (KLEINE_EINHEIT.test(einheit)) gewicht = 5;
  else if (/^(kg)$/i.test(einheit)) gewicht = (menge || 1) * 1000;
  else if (/^(g|ml)$/i.test(einheit)) gewicht = menge || 100;
  else if (/^(l)$/i.test(einheit)) gewicht = (menge || 1) * 1000;
  else if (einheit || menge > 0) gewicht = 250; // Stück, Bund, Dose oder "4 Tomaten"
  return {name, gewicht};
}

// Bis zu 4 Hauptzutaten: Nebensachen weg, nach Menge sortiert, ohne Doppelte.
function hauptzutaten(zeilen) {
  const gesehen = new Set();
  const liste = [];
  zeilen.forEach((z, i) => {
    const {name, gewicht} = zutatLesen(z);
    const schluessel = name.toLowerCase();
    if (!name || [...name].length < 3 || NEBENSACHE.test(name) || gesehen.has(schluessel)) return;
    gesehen.add(schluessel);
    liste.push({name: kuerzen(name, MAX_ZUTAT), gewicht, i});
  });
  liste.sort((a, b) => b.gewicht - a.gewicht || a.i - b.i);
  return liste.slice(0, MAX_ZUTATEN).map(z => z.name);
}

// Schlagwoerter (freiraumfrau): alles, was keine Kategorie und kein Allgemeinbegriff ist.
const KEINE_ZUTAT = /^(wok|infografik|zeichnung|illustration|video|foodblog|kochblog|blog|rezepte?|busrezept|gemüse|obst|vegan|basisch|glutenfrei|gesundheit|fasten|basenfasten|frühling|sommer|herbst|winter|schnell|einfach|party|weihnachten|ostern|kinder|meal ?prep|vorrat|resteverwertung|low ?carb|rohkost|frühstück|abendessen|mittagessen|snack)$/i;
function schlagwortZutaten(kategorien, bekannteKategorien) {
  const bekannt = new Set(bekannteKategorien.map(k => k.toLowerCase()));
  const namen = kategorien.filter(k => !bekannt.has(k.toLowerCase()) && !KEINE_ZUTAT.test(k) && !NEBENSACHE.test(k) &&
    /^([A-ZÄÖÜ][a-zäöüß-]+)( [A-ZÄÖÜ][a-zäöüß-]+)?$/.test(k) &&           // Hauptwort, hoechstens 2 Woerter
    !/(pfanne|suppe|salat|rezepte?|blog|gericht|küche|verlag)$/i.test(k));
  return [...new Set(namen)].slice(0, MAX_ZUTATEN).map(n => kuerzen(n, MAX_ZUTAT));
}

// ISO-8601-Dauer wie PT1H20M -> 80
function isoMinuten(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i.exec(iso || '');
  if (!m) return null;
  const min = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
  return min > 0 ? min : null;
}

function jsonLdRezept(html) {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    let daten;
    try { daten = JSON.parse(m[1]); } catch { continue; }
    const alle = [].concat(daten).flatMap(d => d && d['@graph'] ? d['@graph'] : [d]);
    for (const o of alle) if (o && [].concat(o['@type']).includes('Recipe')) return o;
  }
  return null;
}

function jsonLdDauer(rezept) {
  const gesamt = isoMinuten(rezept.totalTime);
  if (gesamt) return gesamt;
  const teile = [isoMinuten(rezept.prepTime), isoMinuten(rezept.cookTime)];
  return teile.some(Boolean) ? teile.reduce((a, b) => a + (b || 0), 0) : null;
}

// Nur eindeutige Angaben: genau eine Minutenzahl im Satz mit "Personen".
function textDauer(text) {
  const t = leer(entitaeten(ohneTags(text)));
  const i = t.search(/Personen|Portionen/);
  if (i < 0) return null;
  const satz = t.slice(i, i + 140).split(/(?<=\.)\s+[A-ZÄÖÜ]/)[0];
  const treffer = [...satz.matchAll(/(\d+)(?:\s*[–-]\s*\d+)?\s*(?:Min\.|Minuten)/g)];
  if (treffer.length !== 1 || /\d+\s*[–-]\s*\d+\s*(?:Min\.|Minuten)|Stunde/.test(satz)) return null;
  const min = Number(treffer[0][1]);
  return min > 0 && min < 600 ? min : null;
}

// Eine Zutat, die ueber zwei Zeilen geht: offene Klammer, oder die Zeile endet
// mit einem kleingeschriebenen Wort und die naechste beginnt ohne Menge.
function zeilenVerbinden(zeilen) {
  const aus = [];
  for (const z of zeilen) {
    const vorher = aus[aus.length - 1];
    const offen = vorher && (vorher.split('(').length > vorher.split(')').length);
    const haengt = vorher && /(^|\s)[a-zäöüß]+$/.test(vorher) && !/^(ca\.|etwa|je\s|[\d½¼¾])/i.test(z);
    if (offen || haengt) aus[aus.length - 1] = vorher + ' ' + z;
    else aus.push(z);
  }
  return aus;
}

// veggielicious (Squarespace): Zeilen im Textblock nach "ZUTATEN".
function veggieliciousZutaten(html) {
  const i = html.search(/class="tab-section">\s*ZUTATEN\s*</);
  if (i < 0) return [];
  const start = html.indexOf('sqs-html-content', i);
  if (start < 0) return [];
  const ende = html.indexOf('</div>', start);
  const block = html.slice(html.indexOf('>', start) + 1, ende);
  const zeilen = block.split(/<br\s*\/?>|<\/(?:p|h\d|li)>/i)
    .map(z => leer(entitaeten(ohneTags(z))))
    .filter(z => z && !z.endsWith(':'));
  return zeilenVerbinden(zeilen);
}

function seitenTitel(html) {
  const og = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i);
  const t = og ? og[1] : (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const teile = leer(entitaeten(t)).split(/\s+[|—–-]\s+/).filter(teil => !/\.(de|com|org|net|at|ch)$/i.test(teil));
  return teile.join(' – ');
}

// Filter Q18: nur richtige Gerichte.
const KEIN_GERICHT = /\b(brot|brötchen|eis|kugeln|energiekugeln|paste|schnaps|likör|smoothie|kuchen|kekse?|plätzchen|muffins?|riegel|drink|tee|saft|limonade|granola|müsli|marmelade|aufstrich|gomasio|dip|dessert|mousse|pudding|sorbet|parfait|tiramisu|kompott|grütze|waffeln|tarte|chutney|ofenschlupfer|torte|makronen|cracker|pickles|senf|gin|negroni|cocktail|nata|jamun|pudim|bärentatzen|nussbutter|schoko\w*|vanille\w*|konfitüre|gelee)\b|(brot|kuchen|schnaps|likör|tartelettes?|tartletts?|plätzchen|kekse|cookies|kugeln|bällchen|torte|makronen|cracker|pickles|senf|butter|erdbeeren|bananen|äpfel|kirschen|pflaumen|aprikosen|sablés?|labneh|kompott|mousse|pudding|sorbet|parfait)$/i;
function istGericht(titel, kategorien = [], pflicht = null) {
  const einfach = titel.toLowerCase().replace(/[-–]/g, ' ');
  if (KEIN_GERICHT.test(einfach) || einfach.split(' ').some(w => KEIN_GERICHT.test(w))) return false;
  if (pflicht && !kategorien.some(k => pflicht.includes(k))) return false;
  return true;
}

function eintragGueltig(e) {
  return /^[0-9a-f]{8}$/.test(e.id) && e.titel && e.url.startsWith('https://') && e.url.length <= MAX_URL;
}

module.exports = {
  MAX_TITEL, MAX_ZUTAT, MAX_URL, entitaeten, feedLesen, sitemapLesen, urlBereinigen, idAusUrl,
  kuerzen, titelBereinigen, zutatLesen, hauptzutaten, schlagwortZutaten, isoMinuten, jsonLdRezept,
  jsonLdDauer, textDauer, veggieliciousZutaten, zeilenVerbinden, seitenTitel, istGericht, eintragGueltig,
};
