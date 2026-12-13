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
immer Skriptname und Autor aus dem Ordnernamen verwendet. Nur die
Skriptübersicht verwendet `_meta.name` und `_meta.author` aus der ausgewählten
JSON-Datei. Fehlt einer dieser Werte oder ist er leer, wird jeweils der
entsprechende Wert aus dem Ordnernamen verwendet.

Standardmäßig wird die höchste numerische Version im Format `X`, `X.Y` oder
`X.Y.Z` ausgewählt. Die Bestandteile werden numerisch verglichen; fehlende
Bestandteile zählen als null. Andere Versionen bleiben auswählbar. Gibt es
keine numerische Version, wird der erste Dateiname in sortierter Reihenfolge
ausgewählt. In der Versionsauswahl stehen numerische Versionen in absteigender
Reihenfolge, gefolgt von den übrigen Versionsnamen in absteigender natürlicher
Sortierung. Manuelle Auswahlen werden im lokalen Speicher des Browsers für jede
Kombination aus Skriptname und Autor getrennt gespeichert.

Sowohl offizielle Charakter-IDs als auch vollständige benutzerdefinierte
Charakterobjekte werden unterstützt. Skriptnamen, Charakterdetails und andere
bereitgestellte Daten werden wie eingegeben angezeigt.

Skriptlinks verwenden den Skriptnamen und den Autor aus dem Ordnernamen ohne
Tags, zum Beispiel
`script.html?name=My%20Script&author=Author%20Name&version=1.1`. Alte Links
mit nur dem Namen oder einer ID werden umgewandelt, wenn sie genau ein Skript
identifizieren. Bei mehrdeutigen Links muss das Skript in der Bibliothek
ausgewählt werden. Alte Versionsauswahlen werden nur übernommen, wenn der
Skriptname eindeutig ist.

Ein Klick auf eine beliebige Stelle einer Skriptkarte öffnet die ausgewählte
Version. Die Versionsauswahl und die Schaltfläche zum Kopieren bleiben separat
bedienbar. Suche und Tag-/Rollenfilter stehen als Parameter `search`, `tag` und
`role` in der URL der Bibliothek. Geteilte Links stellen diese Einstellungen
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

Die Anzeigetexte werden in beiden Ansichten und im Tag-Filter verwendet.
Ordnernamen und Filterwerte bleiben unverändert. Nicht zugeordnete Tags behalten
ihren ursprünglichen Text und haben einen weißen Rahmen.

Externe `image`-URLs von Charakteren (einschließlich Arrays) sowie die
`_meta`-URLs `logo` und `background` werden in `image-archive/` heruntergeladen.
Das kopierte JSON verweist auf die bereitgestellten Kopien. Unterstützt werden
PNG, JPEG, GIF, WebP und SVG bis zu 10 MiB. SVG-Dateien werden unverändert und
ohne Inhaltsprüfung oder Bereinigung archiviert. Verwende nur SVGs aus
vertrauenswürdigen Quellen: Archivierte Dateien werden vom Ursprung der Website
ausgeliefert und können aktive Inhalte enthalten.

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
Automatisch für offizielle Charakter-IDs ermittelte Icons werden aus dem
offiziellen Repository geladen und sind nicht Teil des Archivs.

## Erstellen und bereitstellen

Führe `python3 build.py` mit Python 3 aus. Wenn Skripte vorhanden sind, lädt der
Build den offiziellen Rollenkatalog herunter und speichert ihn in
`role-catalogue.json`. Schlägt der Download fehl, wird der zuletzt erfolgreich
heruntergeladene Katalog verwendet und eine Warnung zum veralteten Cache
ausgegeben. Ohne verwendbaren Cache schlägt der Build fehl. Er protokolliert
den Fortschritt einschließlich Skriptnamen sowie Hosts und Pfaden der Bilder
(ohne Query-Strings) und gibt bei Fehlern den vollständigen Traceback aus.

Für eine lokale Vorschau führe
`python3 -m http.server 8000 --directory dist` aus und öffne
`http://localhost:8000/`. Setze `SITE_URL` beim Erstellen für einen anderen
Host auf die vollständige öffentliche Website-URL einschließlich
Repository-Pfad, aber ohne abschließenden Schrägstrich. Sie wird für Bild-URLs
im kopierten JSON verwendet.

Aktiviere in den Repository-Einstellungen Pages mit **GitHub Actions** als
Quelle. Führe nach dem Hinzufügen von Skripten im Actions-Tab **Build and
deploy Pages** aus. Der Workflow erstellt den Standardbranch und speichert neue
Bilder sowie den heruntergeladenen Rollenkatalog dort auch dann, wenn der Build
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
   - 