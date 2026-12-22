// Tests mit selbst gebauten Beispieldaten im Aufbau der echten Seiten
// (keine Kopien fremder Inhalte). Aufruf: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const x = require('../crawler/extrahieren');
const {robotsLesen} = require('../crawler/crawl');

test('Feed: Titel, Link, Kategorien mit CDATA und Entitaeten', () => {
  const xml = `<rss><channel><title>Blog</title>
    <item><title>Kürbis Fries &#8211; Rezept &#8211; basenüberschüssig</title>
      <link>https://example.org/kuerbis/?utm_source=rss&#038;utm_medium=rss</link>
      <category><![CDATA[Hauptgerichte]]></category><category><![CDATA[Gewürze & Dips]]></category></item>
    <item><title>Ohne Link</title></item></channel></rss>`;
  const e = x.feedLesen(xml);
  assert.equal(e.length, 1);
  assert.equal(e[0].titel, 'Kürbis Fries – Rezept – basenüberschüssig');
  assert.deepEqual(e[0].kategorien, ['Hauptgerichte', 'Gewürze & Dips']);
  assert.equal(x.urlBereinigen(e[0].link), 'https://example.org/kuerbis/');
});

test('Titel werden bereinigt', () => {
  assert.equal(x.titelBereinigen('[basisch] Brokkoli Püree mit Rettich Schnitzel &#8211; Rezept'),
    'Brokkoli Püree mit Rettich Schnitzel');
  assert.equal(x.titelBereinigen('Kürbis Fries mit creamy Mais Sauce – Rezept – basenüberschüssig'),
    'Kürbis Fries mit creamy Mais Sauce');
  assert.equal(x.titelBereinigen('Lauch in Kokos *vegan *basisch *glutenfrei'), 'Lauch in Kokos');
  assert.equal(x.titelBereinigen('Bohnen-Artischocken-Salat&nbsp;'), 'Bohnen-Artischocken-Salat');
  const lang = x.titelBereinigen('Sehr langer Titel mit vielen Wörtern der niemals auf zwei Zeilen passen würde ganz sicher');
  assert.ok([...lang].length <= x.MAX_TITEL && !lang.endsWith(' '));
});

test('Zutaten: Mengen, Klammern, Nebensachen, Reihenfolge nach Menge', () => {
  const zeilen = ['ca. 300 g Rettich', '40 g Süßlupinenmehl (*beachte Rezept-Notiz)', 'ca. 100 ml Wasser',
    'Salz &amp; Pfeffer', '80 g Nüsse &amp; Kerne ([Sesam, Kürbiskerne &amp; Mandeln])', '1 TL Paprikapulver',
    '400 g Brokkoli-Röschen', '400 g Kartoffeln ([geschält])', '1 EL helles Mandelmus', '1 Msp. Muskat'];
  assert.deepEqual(x.hauptzutaten(zeilen), ['Brokkoli-Röschen', 'Kartoffeln', 'Rettich', 'Nüsse & Kerne']);
  assert.deepEqual(x.hauptzutaten(['4-5 aromatische Tomaten', '50 g grüne Oliven (ohne Kerne)', '3 EL Olivenöl',
    'schwarzer Pfeffer aus der Mühle', '2 Stangen Lauch']), ['Tomaten', 'Lauch', 'Oliven']);
  assert.deepEqual(x.hauptzutaten([]), []);
});

test('Schlagwoerter als Zutaten (freiraumfrau)', () => {
  const kat = ['*basische Rezepte', 'Beilagen', 'Kokosmilch', 'Lauch', 'Gesundheit', 'Curry'];
  assert.deepEqual(x.schlagwortZutaten(kat, ['*basische Rezepte', 'Beilagen']), ['Kokosmilch', 'Lauch']);
});

test('Dauer: JSON-LD und eindeutige Textangaben', () => {
  assert.equal(x.isoMinuten('PT1H20M'), 80);
  assert.equal(x.isoMinuten('PT0M'), null);
  assert.equal(x.jsonLdDauer({prepTime: 'PT15M', cookTime: 'PT20M'}), 35);
  assert.equal(x.jsonLdDauer({}), null);
  assert.equal(x.textDauer('<p>Für 2 Personen, ca. 25 Minuten</p>'), 25);
  assert.equal(x.textDauer('<p>Für 4 Personen, ca. 20 Minuten plus 10-15 Minuten Backen</p>'), null);
  assert.equal(x.textDauer('<p>Für 4 Personen, 30-40 Minuten</p>'), null);
  assert.equal(x.textDauer('<p>Ohne Angabe</p>'), null);
});

test('JSON-LD-Rezept auch in @graph', () => {
  const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},
    {"@type":"Recipe","name":"Test","recipeIngredient":["200 g Brokkoli"],"totalTime":"PT30M"}]}</script>
    <script type="application/ld+json">{kaputt</script>`;
  const r = x.jsonLdRezept(html);
  assert.equal(r.name, 'Test');
  assert.deepEqual(x.hauptzutaten(r.recipeIngredient), ['Brokkoli']);
  assert.equal(x.jsonLdRezept('<p>nichts</p>'), null);
});

test('veggielicious: Zeilen nach ZUTATEN, Zwischenueberschriften weg', () => {
  const html = `<div class="tab-section">ZUTATEN</div></div><div class="x"><div class="sqs-html-content" data-a>
    <h3>Für die Füllung:<br>200 g Spinat<br>2 Zwiebeln&nbsp;</h3><h3>Außerdem:<br>Salz</h3></div>`;
  assert.deepEqual(x.veggieliciousZutaten(html), ['200 g Spinat', '2 Zwiebeln', 'Salz']);
  assert.deepEqual(x.veggieliciousZutaten('<p>keine</p>'), []);
});

test('Filter: nur richtige Gerichte', () => {
  assert.ok(x.istGericht('Gemüsepfanne mit Reis'));
  assert.ok(x.istGericht('Lauch in Kokos', ['Beilagen'], ['Hauptgerichte', 'Beilagen']));
  for (const t of ['Buchweizen-Brot', 'Christofs-Energiekugeln', 'Ingwer-Zitronen-Honig-Paste',
    'Zick-Zack Erdbeer-Bananen-Eis', 'Löwenzahn-Schnaps', 'Grüner Smoothie', 'Gomasio Sesamsalz'])
    assert.ok(!x.istGericht(t), t);
  assert.ok(!x.istGericht('Kartoffelsalat', ['Grundrezepte'], ['Hauptgerichte', 'Salate']));
});

test('ids, Links und Gueltigkeit', () => {
  assert.match(x.idAusUrl('https://example.org/a'), /^[0-9a-f]{8}$/);
  assert.equal(x.idAusUrl('https://example.org/a'), x.idAusUrl('https://example.org/a'));
  assert.equal(x.urlBereinigen('https://e.org/a/?utm_campaign=x&p=1#respond'), 'https://e.org/a/?p=1');
  assert.ok(x.eintragGueltig({id: 'a3f9c2d1', titel: 'T', url: 'https://e.org/a'}));
  assert.ok(!x.eintragGueltig({id: 'a3f9c2d1', titel: 'T', url: 'http://e.org/a'}));
});

test('robots.txt: Gruppen, Muster, Allow', () => {
  const regeln = robotsLesen(`User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n\n` +
    `User-agent: *\nDisallow: /search\nDisallow:/*?format=json\nAllow: /api/ok/\nDisallow: /api/\nDisallow:\n`);
  const erlaubt = p => { let b = null; for (const r of regeln) if (r.muster.test(p) && (!b || r.laenge > b.laenge)) b = r; return !b || b.erlauben; };
  assert.ok(erlaubt('/rezepte?format=rss'));
  assert.ok(erlaubt('/rezepte/tomatencrumble'));
  assert.ok(!erlaubt('/rezepte?format=json'));
  assert.ok(!erlaubt('/search?q=x'));
  assert.ok(erlaubt('/api/ok/1') && !erlaubt('/api/geheim'));
});

test('Zutaten aus echten Stolperfaellen', () => {
  assert.deepEqual(x.hauptzutaten(['2 l gute, kräftige Gemüsebrühe', '1 kleine Aubergine', '200 g Reisbandnudeln']),
    ['Aubergine', 'Reisbandnudeln']);
  assert.equal(x.zutatLesen('4 Rote Bete mit Blättern').name, 'Rote Bete');
  assert.equal(x.zutatLesen('2 rote Bete').name, 'Rote Bete');
  assert.equal(x.zutatLesen('125 g milder, cremiger Ziegenkäse (z.B. Taler)').name, 'Ziegenkäse');
  assert.equal(x.zutatLesen('1 - 1,5 TL Ur-/Steinsalz').name, 'Ur-/Steinsalz');
  assert.deepEqual(x.hauptzutaten(['1 - 1,5 TL Ur-/Steinsalz', '1 Zwiebel']), ['Zwiebel']);
  assert.equal(x.zutatLesen('- 1').name, '');
});

test('Umgebrochene Zeilen werden verbunden', () => {
  assert.deepEqual(x.zeilenVerbinden(['1 Dose Thunfisch (in Olivenöl oder', 'Wasser)', 'je ½ Bund Koriander und glatte',
    'Petersilie', 'Pfeffer, frisch gemahlen', '500 g Nudeln']),
    ['1 Dose Thunfisch (in Olivenöl oder Wasser)', 'je ½ Bund Koriander und glatte Petersilie',
     'Pfeffer, frisch gemahlen', '500 g Nudeln']);
});

test('Seitentitel ohne Seitennamen, Schlagwoerter streng', () => {
  assert.equal(x.seitenTitel('<title>veggielicious.de | Rote-Bete-Nudeln</title>'), 'Rote-Bete-Nudeln');
  assert.equal(x.seitenTitel('<meta property="og:title" content="Vegane Pho — veggielicious.de">'), 'Vegane Pho');
  assert.deepEqual(x.schlagwortZutaten(['basisch', 'Foodblog', 'Gemüse', 'Apfel', 'Hildegard von Bingen', 'Rote Beete',
    'St. Benno Verlag', 'Gemüsepfanne', 'Kürbis'], []), ['Apfel', 'Rote Beete', 'Kürbis']);
  assert.ok(!x.istGericht('Feigentartelettes'));
  assert.ok(!x.istGericht('Apfelkompott'));
});

test('Zweite Runde Stolperfaelle', () => {
  assert.equal(x.zutatLesen('je ½ Bund Koriander und glatte Petersilie').name, 'Koriander');
  assert.equal(x.zutatLesen('2 Stängel Zitronengras').name, 'Zitronengras');
  assert.equal(x.titelBereinigen('WERBUNG | Bärlauchspätzle'), 'Bärlauchspätzle');
  assert.deepEqual(x.schlagwortZutaten(['Infografik', 'Pilze', 'Zeichnung'], []), ['Pilze']);
  assert.ok(!x.istGericht('Apfel-Zwiebel-Chutney') && !x.istGericht('Ofenschlupfer'));
  assert.ok(x.istGericht('Gemüse mit Reis und Tofu'));
});

test('Dritte Runde: Suesses und kleingeschriebene Reste', () => {
  for (const t of ['Pistazienkugeln', 'Butterplätzchen', 'Schokoladensablés', 'Vanille-Labneh']) assert.ok(!x.istGericht(t), t);
  assert.ok(x.istGericht('Spargel-Erdbeer-Salat'));
  assert.equal(x.zutatLesen('1 Prise sel').name, '');
  assert.deepEqual(x.schlagwortZutaten(['Kokosmilch', 'Reis', 'Wok'], []), ['Kokosmilch', 'Reis']);
});

test('Vierte Runde: alle Titel durchgesehen', () => {
  for (const t of ['Erdbeer-Biskuit-Torte', 'Ofengebackene Erdbeeren', 'Gebackene Bananen', 'Erdbeeren', 'Gin Negroni',
    'Haselnussmakronen', 'Buchweizencracker', 'Kürbis-Pickles', 'Aprikosensenf', 'Grüne Bärlauch-Nussbutter',
    'Pastéis de nata', 'Gulab Jamun', 'Pudim caseiro', 'Bärentatzen']) assert.ok(!x.istGericht(t), t);
  for (const t of ['Spargel-Erdbeer-Salat', 'Bärlauchspätzle', 'Grüne Stulle', 'Linsen-Maultaschen', 'Kürbis-Tajine',
    'Gemüserösti', 'Spaghetti Carbonara', 'Original Rezept']) assert.ok(x.istGericht(t), t);
  assert.equal(x.zutatLesen('4 große Scheiben rustikales Brot').name, 'Brot');
  assert.equal(x.zutatLesen('2 Streifen Bio-Zitrone').name, 'Bio-Zitrone');
});
