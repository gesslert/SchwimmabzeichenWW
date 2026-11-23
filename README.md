# Abzeichen-Abnahme (Wasserwacht)

Progressive Web App (PWA) zur Abnahme von Schwimm- und Rettungsschwimmabzeichen am Beckenrand.
Läuft auf Android (und jedem anderen Smartphone) im Browser, lässt sich als App installieren und funktioniert offline.

## Unterstützte Abzeichen

Abgeleitet aus den Vorlagen in `Prüfungslisten/`:

| Abzeichen | Vorlage |
|---|---|
| DSA Bronze / Seepferdchen | BRK Prüfungs- und Gebührenkarte |
| DSA Silber, DSA Gold | BRK Prüfungs- und Gebührenkarte |
| DRSA Bronze, Silber, Gold | DRK WW Prüfungs- und Gebührenliste |
| DRK-Schnorchelabzeichen | DRK WW Prüfungs- und Gebührenliste |

Die Prüfungsinhalte stehen in [app/js/badges.js](app/js/badges.js) – bei neuen Prüfungsordnungen dort anpassen.

### PDF-Export auf den Original-Vordrucken

- Die Vordrucke liegen als Kopie in `app/forms/<abzeichen>.pdf`.
- Die Lage jeder Zelle (Zeilen, Spalten, Kopffelder) ist in [app/js/forms.js](app/js/forms.js) vermessen:
  bei den DRK-Listen aus deren Formularfeldern, bei den BRK-Karten aus den Tabellenlinien.
- [app/js/pdfexport.js](app/js/pdfexport.js) schreibt die Einträge mit [pdf-lib](https://pdf-lib.js.org/) direkt in die Zellen.
  Die leeren Formularfelder der DRK-Listen werden entfernt (einige sind dort doppelt vergeben);
  bei einseitigen Listen bleiben Signaturfeld und Dienstsiegel für die digitale Unterschrift erhalten.
- **Neuer Vordruck mit anderem Layout?** Dann muss die PDF in `app/forms/` ersetzt und `forms.js` neu vermessen werden.

## Funktionen

- Prüfungen/Lehrgänge anlegen (Ort, Datum, Nummer, Lehrgangsleitung)
- Prüflinge einzeln oder als Liste einfügen, Geburtsdatum mit Mindestalter-Warnung
- Abhaken **pro Prüfling** oder **pro Disziplin** (alle Prüflinge nacheinander) – mit Datum und Prüfername
- Stoppuhr mit gemeinsamem Start und „Ziel“-Taste pro Prüfling; Zeit ≤ Vorgabe wird automatisch abgehakt
- PDF-Export auf den **Original-Vordrucken** (15 Prüflinge pro Liste; bei mehr Prüflingen werden automatisch mehrere eigenständige Listen als separate PDFs erstellt), herunterladen oder teilen
- Daten bleiben nur auf dem Gerät; Sicherung/Übertragung per JSON-Export/-Import

## Lokal testen (PC)

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Dann http://localhost:8080 öffnen.

## Auf dem Handy nutzen

Für Installation und Offline-Betrieb muss die App über **HTTPS** erreichbar sein. Den Ordner `app/` dazu
auf einen beliebigen statischen Webspace legen, z.B. GitHub Pages, Netlify oder den Webspace der Ortsgruppe.
Anschließend die Adresse in Chrome auf Android öffnen → Menü ⋮ → „App installieren“.

Nach Änderungen an Dateien holen sich installierte Apps die neue Version automatisch, sobald sie online geöffnet werden.
Wer neue Dateien hinzufügt, trägt sie in `ASSETS` in [app/sw.js](app/sw.js) ein und erhöht `VERSION`.
