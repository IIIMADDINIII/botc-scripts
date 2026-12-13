# Clocktower-Skripte

Eine statische, frameworkfreie Bibliothek für Blood-on-the-Clocktower-Skripte.

## [Zur Skriptbibliothek →](https://iiimaddiniii.github.io/botc-scripts/)

## Skripte hinzufügen

Lege für jedes Skript einen eigenen Ordner direkt unter `scripts/` an. Jede
Version wird als JSON-Array im Script-Tool-Format gespeichert. Zum Beispiel:

```text
scripts/
  My Script - Author Name [Grün] [Homebrew]/
    1.0.json
    1.1.json
    beta.json
```

Das erforderliche Ordnerformat ist `Skriptname - Autorenname [Tags]`. Skriptname
und Autorenname müssen nicht leer sein und durch ` - ` getrennt werden. Am Ende
können beliebig viele optionale `[Tags]` stehen. Ungültige Ordnernamen führen zu
einem Build-Fehler. Die Kombination aus Skriptname und Autorenname muss
eindeutig sein, auch wenn sich die Tags unterscheiden. Verschiedene Autoren
dürfen denselben Skriptnamen verwenden.

Der Dateiname ohne `.json` bestimmt die Version, unabhängig von `_meta.version`.
In der Liste und bei der Suche werden unabhängig von der gewählten Version
immer Skriptname und Autor aus dem Ordnernamen verwendet. Die Metadaten in der
JSON-Datei bleiben unverändert und werden an den externen Viewer übergeben.

Standardmäßig wird die höchste numerische Version im Format `X`, `X.Y` oder
`X.Y.Z` ausgewählt. Die Bestandteile werden numerisch verglichen; fehlende
Bestandteile zählen als null. Andere Versionen bleiben auswählbar. Gibt es
keine numerische Version, wird der erste Dateiname in sortierter Reihenfolge
ausgewählt. In der Versionsauswahl stehen numerische Versionen in absteigender
Reihenfolge, gefolgt von den übrigen Versionsnamen in absteigender natürlicher
Sortierung. Manuelle Auswahlen werden im lokalen Speicher des Browsers für jede
Kombination aus Skriptname und Autor getrennt gespeichert. Eine Umbenennung
von Skript oder Autor beginnt eine neue Versionsauswahl; Tag-Änderungen nicht.

Sowohl offizielle Charakter-IDs als auch vollständige benutzerdefinierte
Charakterobjekte werden unterstützt. Skriptnamen, Charakterdetails und andere
bereitgestellte Daten werden wie eingegeben angezeigt.

Skriptlinks öffnen die ausgewählte Version im
[BOTC Script Viewer](https://botc-script-viewer.sthom.kiwi/). Die vollständige
archivierte Skript-JSON wird im Browser als UTF-8 mit Raw-DEFLATE komprimiert
und als URL-sicheres Base64 direkt in den Pfad `/json/<Daten>/` eingebettet.
Beim Öffnen wird die JSON somit an den externen Viewer übermittelt; eine
separate JSON-URL oder ein Upload ist nicht erforderlich. Sowohl im Viewer-Link
als auch in der kopierten JSON verweisen Bild-URLs auf archivierte Dateien unter
`raw.githubusercontent.com`, da der Viewer nur bestimmte Bild-Hosts zulässt.
Die eigene Skriptübersicht und ihre bisherigen `script.html`-Links entfallen.
Die Linkerzeugung benötigt einen aktuellen Browser mit Unterstützung für
`CompressionStream("deflate-raw")`.

Ein Klick auf eine beliebige Stelle einer Skriptkarte öffnet die ausgewählte
Version im externen Viewer in einem separaten Tab namens `scriptview`.
Weitere Skriptlinks verwenden denselben Tab wieder, solange er geöffnet bleibt.
Die Versionsauswahl und die Schaltfläche zum Kopieren
bleiben separat bedienbar. Suche und Tag-/Rollenfilter stehen als Parameter
`search`, `tag` und `role` in der URL der Bibliothek. Geteilte Links stellen diese Einstellungen
wieder her; mit den Zurück- und Vorwärtsfunktionen des Browsers lassen sich
vorherige Filterzustände wiederherstellen.

### Darstellung der Tags

In `site/tags.json` können Tags aus Ordnernamen Anzeigetexte und
CSS-Rahmenfarben zugeordnet werden:

```json
{
  "Grün": {"label": "🍏Grün", "color": "#65b96e"}
}
```

Die Anzeigetexte werden in der Bibliothek und im Tag-Filter verwendet.
Ordnernamen und Filterwerte bleiben unverändert. Nicht zugeordnete Tags behalten
ihren ursprünglichen Text und haben einen weißen Rahmen.

Externe `image`-URLs von Charakteren (einschließlich Arrays) sowie die
`_meta`-URLs `logo` und `background` werden in `image-archive/` heruntergeladen.
Die JSON verweist auf die Kopien im Standardbranch über GitHub-Raw-URLs; das
Archiv wird nicht in GitHub Pages veröffentlicht. Neue Bilder sind über diese
URLs erst verfügbar, nachdem sie in den Standardbranch gepusht wurden.
Unterstützt werden
PNG, JPEG, GIF, WebP und SVG bis zu 10 MiB. SVG-Dateien werden unverändert und
ohne Inhaltsprüfung oder Bereinigung archiviert. Verwende nur SVGs aus
vertrauenswürdigen Quellen: Sie können aktive Inhalte enthalten.

Bei Download-Fehlern oder nicht unterstützten Bilddaten wird der Download einmal
über den Bildproxy `https://wsrv.nl/?url=` wiederholt. Dabei wird die vollständige
Original-URL an wsrv.nl übermittelt. Für die Proxy-Antwort gelten dieselben
Bildformate und dieselbe Größenbegrenzung; archiviert wird sie unter dem
Schlüssel der Original-URL. Ungültige oder nicht öffentliche URLs werden nicht
über den Proxy erneut versucht.

Fehlgeschlagene Versuche werden mit ihrem vollständigen Fehler-Traceback
protokolliert. Der Build versucht zunächst, die übrigen Bilder
herunterzuladen, schlägt anschließend aber fehl, wenn Bilder nicht archiviert
werden konnten, statt defekte Links zu veröffentlichen. Archivierte Bilder
bleiben auch nach dem Entfernen eines Skripts erhalten. Der Workflow committet
neue Bilder in den Standardbranch und benötigt dafür Schreibrechte. Entferne
das Archiv nicht, wenn die Originalbilder verschwinden könnten. Bild-Hosts und
Weiterleitungen müssen zu öffentlichen IP-Adressen aufgelöst werden.
Offizielle Charakter-IDs werden vom externen Viewer aufgelöst.

## Erstellen und bereitstellen

Führe `python3 build.py` mit Python 3 aus. Wenn Skripte vorhanden sind, lädt der
Build den offiziellen Rollenkatalog herunter und speichert ihn in
`role-catalogue.json`. Bei einem Download-Fehler wird der zuletzt erfolgreich
heruntergeladene Katalog mit einer Warnung verwendet. Ohne verwendbaren Cache
schlägt der Build fehl. Der Rollenfilter verwendet daraus erzeugte Rollennamen;
unbekannte Rollen werden mit ihrer ID angezeigt. Der Build protokolliert
den Fortschritt einschließlich Skriptnamen sowie Hosts und Pfaden der Bilder
(ohne Query-Strings) und gibt bei Fehlern den vollständigen Traceback aus.
Skripte, Tag-Konfiguration und Rollennamen werden gemeinsam in `catalogue.json`
veröffentlicht und mit einer einzigen Anfrage geladen. Viewer-URLs sind nicht
im Katalog enthalten, sondern werden im Browser berechnet. Der Build bettet
`site/style.css` und `site/app.js` direkt in die HTML-Datei ein; separate
CSS- und JavaScript-Anfragen entfallen. Das Inline-JavaScript bleibt ein Modul
und wird erst nach dem Parsen des HTML ausgeführt. Cinzel und Source Sans 3
werden als variable Schriftdateien aus `site/fonts/` selbst gehostet und im
HTML vorgeladen. Die eingebetteten `@font-face`-Regeln verwenden
`font-display: swap`; Anfragen an Google Fonts entfallen. Der Build kopiert
die Schriftdateien und ihre SIL-Open-Font-Lizenzen nach `dist/fonts/`.
Das Uhrturm-Favicon aus `site/favicon.svg` wird ebenfalls in den Build kopiert.
Cinzel stammt aus [Google Fonts](https://github.com/google/fonts/tree/main/ofl/cinzel),
Source Sans 3 aus [Adobe Source Sans](https://github.com/adobe-fonts/source-sans/tree/release/WOFF2/VF).

Für eine lokale Vorschau führe
`python3 -m http.server 8000 --directory dist` aus und öffne
`http://localhost:8000/`.

Aktiviere in den Repository-Einstellungen Pages mit **GitHub Actions** als
Quelle. Führe nach dem Hinzufügen von Skripten im Actions-Tab **Build and
deploy Pages** aus. Der Workflow speichert neue Bilder und den heruntergeladenen
Rollenkatalog im Standardbranch auch dann, wenn der Build
fehlschlägt. Die Bereitstellung erfolgt nur nach einem erfolgreichen Build. Bei
einem erneuten Versuch werden bereits gespeicherte Bilder wiederverwendet und
fehlende Bilder erneut heruntergeladen. Der Branch-Schutz muss dem Workflow
erlauben, Änderungen am Archiv zu committen. Der Zugriff auf die Zwischenablage
erfordert HTTPS oder localhost.

Blood on the Clocktower ist eine Marke des Pandemonium Institute. Dies ist ein
inoffizielles Fanprojekt. Offizielle Charakterdaten stammen aus
[botc-release](https://github.com/ThePandemoniumInstitute/botc-release).


Missing scripts:
 * Gelb:
   - Bad Moon Trouble
   - Fishbucket
   - Mix it up
   - Monkeys in Trouble
   - This one time, at band camp
   - Trouble Talking
   - You can't hide
 * Rot:
   - Adel und Intrigen
   - All in Hadikhia
   - Are you killing me?
   - Cursed Banquet
   - Ei guude, wie?!
   - High Risk! High Reward!
   - Legionette Brewing
   - New Roshambeau
   - Suspicios Deaths
   - Talking Titles
 * Homebrew:
   - Bleeding of the Warband
   - Catastrophe Brewing
   - Coupled Up
   - Deliver Us from Evil
   - Glockenturm 1 Birthday
   - Lord of the Rings
   - Sects & Violets Extreme
   - Survived the Eastern Wilds
   - When you wish upon a Star - Disney BotC
 * Bootlegger (Veränderte Regeln):
   - A Tribute to the Community on the Clocktower
   - Double Trouble Brewing
   - Nothing but darkness
   - Uncertainty Principle (Quantum Clocktower)
   - Snake++
   - Who is the right one
 * Playtest:
   - Fair to be unfair
   - Fractured Identities
   - His Majesty the Liar V2.3
   - Hütchenspiele
   - No Trust in Town
   - Pubquiz
   - The Burrowers V3

Killing my Darlings ist unter rot und gelb?