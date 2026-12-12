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
- **Mehrere Prüfer:innen gleichzeitig:** Prüfung per „📤 Senden“ (Messenger, Mail …) an die anderen schicken,
  jede:r hakt auf dem eigenen Handy ab und schickt zurück; „📥 Einspielen“ führt die Ergebnisse zusammen.
  Pro Prüfling und Disziplin gilt die neueste Änderung (Zeitstempel `at`), entfernte Prüflinge werden in `removed` gemerkt.
  Kein Server, kein Konto, offline nutzbar – die Daten verlassen die Handys nur über den gewählten Versandweg.
- Daten bleiben nur auf dem Gerät; Sicherung/Übertragung per JSON-Export/-Import (vorhandene Prüfungen werden dabei zusammengeführt)

## Lokal testen (PC)

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Dann http://localhost:8080 öffnen.

## Auf dem Handy nutzen

Für Installation und Offline-Betrieb muss die App über **HTTPS** erreichbar sein. Den Ordner `app/` dazu
auf einen beliebigen statischen Webspace legen, z.B. GitHub Pages, Netlify oder den Webspace der Ortsgruppe.
Anschließend die Adresse in Chrome auf Android öffnen → Menü ⋮ → „App installieren“.

**GitHub Pages:** Der Workflow [.github/workflows/pages.yml](.github/workflows/pages.yml) veröffentlicht `app/`
bei jedem Push auf `main`. Einmalig im Repo unter Settings → Pages → Source „GitHub Actions“ wählen.
Hinweis: `app/_headers` gilt nur für Netlify; GitHub Pages ignoriert die Datei (Schutz vor Suchmaschinen
dort nur über `robots.txt` und das `noindex`-Meta-Tag).

Nach Änderungen an Dateien holen sich installierte Apps die neue Version automatisch, sobald sie online geöffnet werden.
Wer neue Dateien hinzufügt, trägt sie in `ASSETS` in [app/sw.js](app/sw.js) ein und erhöht `VERSION`.

## Android-App (APK)

Alternativ zur Installation über den Browser gibt es eine eigenständige APK, die komplett offline läuft
(alle Dateien inkl. pdf-lib stecken in der APK). Fertige Datei: `dist/Abzeichen-Abnahme-<version>.apk`.

**Installieren:** APK aufs Handy kopieren (USB, Mail, Cloud), antippen und „Installation aus unbekannten Quellen“
für die verwendete App (z.B. Dateien/Chrome) erlauben.

In der App landen PDF-Downloads und Sicherungen im Ordner **Downloads**; „Teilen“ öffnet den Android-Teilen-Dialog.
Die Daten der Android-App sind getrennt von einer im Browser installierten Version – bei Bedarf per JSON-Export/-Import übertragen.

**Neu bauen** (Git Bash; benötigt JDK 17, Android build-tools 34 und `android.jar` der Plattform 34 – kein Gradle/Android Studio):

```bash
JAVA_HOME=/pfad/jdk-17 BUILD_TOOLS=/pfad/build-tools/34.0.0 ANDROID_JAR=/pfad/platforms/android-34/android.jar \
VERSION_CODE=2 VERSION_NAME=1.1 bash android/build.sh
```

- Bei jedem Update `VERSION_CODE` erhöhen, sonst lässt sich die neue APK nicht über die alte installieren.
- Der Signaturschlüssel liegt in `android/keystore/` (nicht im Git!). **Sicher aufbewahren** – ohne ihn
  können installierte Apps nicht mehr aktualisiert werden (nur Deinstallieren + Neuinstallieren, dabei gehen die Daten verloren).
- Aufbau: [android/src](android/src) (WebView-Hülle, lädt `app/` aus den Assets), [android/shim.js](android/shim.js)
  (leitet Download/Teilen der Web-App an Android weiter).
