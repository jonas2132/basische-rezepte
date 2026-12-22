# basische-rezepte

Eine täglich aktualisierte Liste basischer Rezepte für ein privates E-Paper-Display (ESP32). Das Display zeigt jeden Tag zwei Rezepte mit einem QR-Code, der zum vollständigen Rezept auf der Originalseite führt.

**Übernommen werden nur Titel, bis zu 4 Hauptzutaten, die Dauer (falls angegeben) und der Link.** Rezepttexte und Bilder bleiben auf den Originalseiten.

## Dateien

| Datei | Inhalt |
|---|---|
| `rezepte.json` | Die Liste, die das Display lädt |
| `archiv.json` | Für welche Quellen das Archiv schon vollständig gelesen ist |
| `verworfen.json` | Links, die bewusst nicht aufgenommen wurden, mit Grund (z. B. „kein Gericht“) |
| `crawler/quellen.js` | Die Seiten und wie sie gelesen werden |
| `crawler/extrahieren.js` | Titel bereinigen, Zutaten und Dauer finden, filtern |
| `crawler/crawl.js` | Ablauf: Feeds lesen, neue Rezepte aufnehmen, `rezepte.json` schreiben |
| `test/` | Tests mit selbst gebauten Beispieldaten |
| `.github/workflows/crawl.yml` | Läuft täglich um 03:00 UTC und speichert Änderungen |

## Format von `rezepte.json`

```json
{
  "version": 1,
  "stand": "2026-12-22T03:00:00.000Z",
  "anzahl": 1,
  "rezepte": [
    {
      "id": "a3f9c2d1",
      "titel": "Brokkoli Püree mit Rettich Schnitzel",
      "minuten": null,
      "zutaten": ["Brokkoli-Röschen", "Kartoffeln", "Rettich", "Nüsse & Kerne"],
      "quelle": "basenreich-vegan.de",
      "url": "https://basenreich-vegan.de/brokkoli-pueree-mit-rettich-schnitzel/",
      "gefunden": "2026-12-22",
      "geprueft": "2026-12-22"
    }
  ]
}
```

`id` sind die ersten 8 Hex-Zeichen des SHA-1 der URL und ändern sich nie. `minuten` ist `null`, wenn die Seite keine eindeutige Zeit angibt; das Display zeigt dann „~“.

## Regeln des Crawlers

- robots.txt wird beachtet; Kennung `basische-rezepte-crawler/1.0` mit Link auf dieses Repo.
- Mindestens 5 Sekunden zwischen zwei Abrufen derselben Seite.
- Jede Rezeptseite wird nur einmal geladen. Pro Lauf und Quelle höchstens 40 neue Rezeptseiten; der Rest folgt an den nächsten Tagen. Ältere Rezepte (Archiv, Sitemap) werden gelesen, bis eine Quelle vollständig ist, danach nur noch der Feed.
- Nur Gerichte: Brot, Eis, Snacks, Pasten, Getränke und Ähnliches werden aussortiert.
- Ist eine Seite nicht erreichbar, bleiben ihre Rezepte in der Liste. Ein Rezept verschwindet nur, wenn seine Seite nicht mehr existiert (HTTP 404/410); geprüft werden 10 Rezepte pro Lauf.

## Quellen

| Seite | Geprüft am | Ergebnis |
|---|---|---|
| [basenreich-vegan.de](https://basenreich-vegan.de/) | 22.12.2026 | robots.txt erlaubt alles; Impressum erlaubt nicht-kommerzielle Nutzung mit Link |
| [kochblog.freiraumfrau.de](https://kochblog.freiraumfrau.de/) | 22.12.2026 | robots.txt sperrt nur `/datenschutz/`; Impressum mit Urheberrechtshinweis, kein Verbot |
| [veggielicious.de](https://www.veggielicious.de/) | 22.12.2026 | robots.txt erlaubt normale Crawler (sperrt KI-Bots); kein Impressum gefunden |

### Eine Seite hinzufügen

1. robots.txt und Impressum bzw. Nutzungsbedingungen prüfen. Verbietet die Seite automatisches Auslesen, nicht aufnehmen.
2. Einen RSS-Feed der Kategorie mit basischen Rezepten suchen (bei WordPress meist `…/kategorie/name/feed/`).
3. Eintrag in `crawler/quellen.js` ergänzen und ggf. eine Detailart in `crawler/crawl.js` und `crawler/extrahieren.js` hinzufügen.
4. Test mit Beispieldaten im Aufbau der Seite ergänzen und die Tabelle oben aktualisieren.

## Lokal ausführen

Node 20 oder neuer, keine weiteren Pakete nötig.

```
npm test
npm run crawl
```

Der Crawler kann auch auf GitHub unter **Actions → Rezepte aktualisieren → Run workflow** von Hand gestartet werden.

## Hinweis für Seitenbetreiber

Wer nicht in dieser Liste stehen möchte, kann ein Issue öffnen; die Seite wird dann entfernt.
