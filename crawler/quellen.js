// Die Seiten, aus denen Rezepte uebernommen werden. Jede wurde vorher geprueft
// (robots.txt, Nutzungsbedingungen, Testabruf), siehe README.
//
// feed:        RSS-Feed der Kategorie (liefert die neuesten Rezepte)
// feedSeiten:  aeltere Rezepte ueber ?paged=2, 3, ... (WordPress)
// sitemap:     aeltere Rezepte ueber die Sitemap, wenn der Feed nicht blaettert
// details:     wie Zutaten und Dauer gefunden werden
// kategorien:  bekannte Kategorien; alle anderen Feed-Eintraege sind Schlagwoerter
// pflicht:     mindestens eine dieser Kategorien muss vorkommen (Filter Q18)
module.exports = [
  {
    name: 'basenreich-vegan.de',
    feed: 'https://basenreich-vegan.de/category/rezepte/hauptgerichte/feed/',
    feedSeiten: true,
    details: 'jsonld',
  },
  {
    name: 'freiraumfrau.de',
    feed: 'https://kochblog.freiraumfrau.de/kategorie/basische-rezepte/feed/',
    feedSeiten: true,
    details: 'schlagwoerter',
    kategorien: [
      '*basische Rezepte', '*glutenfreie Rezepte', '*vegane Rezepte', '*vegetarische Rezepte',
      '#1TOPF1FACH1MA(H)L', 'Backen', 'Beilagen', 'Fastenprojekt', 'Getränke', 'Grundrezepte',
      'Hauptgerichte', 'Nachtisch', 'Salate', 'Saucen', 'Specials', 'Suppen', 'Vorspeise',
    ],
    pflicht: ['Hauptgerichte', 'Suppen', 'Salate', 'Beilagen'],
  },
  {
    name: 'veggielicious.de',
    feed: 'https://www.veggielicious.de/rezepte?format=rss',
    sitemap: 'https://www.veggielicious.de/sitemap.xml',
    sitemapMuster: /^https:\/\/www\.veggielicious\.de\/rezepte\/[^/?#]+$/,
    details: 'veggielicious',
  },
];
