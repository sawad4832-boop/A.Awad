# Nordhafen VR

Eigenständiges Open-World-Spiel in der Ich-Perspektive für die Meta Quest 3, im Sitzen spielbar. Es läuft im Quest-Browser (WebXR), ohne Installation und ohne Build-Schritt.

## Starten

Den Ordner über HTTPS ausliefern und `index.html` im Quest-Browser öffnen, dann „VR starten". Lokal am PC: `python3 -m http.server` in diesem Ordner, dann mit Tastatur und Maus spielen.

## Steuerung (Quest)

| | Zu Fuß | Im Auto / Boot | Hubschrauber |
|---|---|---|---|
| Linker Stick | gehen (drücken: rennen) | lenken | fliegen |
| Rechter Stick | drehen (drücken: Farbe wechseln) | – (drücken: Handbremse) | drehen |
| Rechter Abzug | Gegenstand benutzen | Gas | steigen |
| Linker Abzug | – | Bremse / rückwärts | sinken |
| Grifftasten | greifen, werfen | Lenkrad greifen | – |
| A | benutzen, einsteigen | Handbremse, im Stand aussteigen | aussteigen (am Boden) |
| B | Handy | Handy | Handy |
| X | springen | Hupe | – |
| Y | Gegenstand wechseln | Radio | – |

## Aufbau

- `js/core.js` Renderer, Licht, Tageszeit, Materialien
- `js/world.js` Stadt, Gelände, Meer, Kollision
- `js/cars.js`, `js/carshape.js`, `js/veh.js` Verkehr, Fahrphysik, Karosserien, Cockpits
- `js/people.js` Passanten und Animationen
- `js/player.js` VR-Steuerung, Hände, Sitzkalibrierung, Tunnelblick-Schutz
- `js/fx.js` Farbe, Partikel, werfbare Gegenstände
- `js/ui.js` Anzeigen, Handy, Karte
- `js/game.js`, `js/story.js` Polizei, Spielstand, Aufträge, Freizeit
- `js/audio.js` Klänge und Radio, komplett live erzeugt

Mit `index.html#test` liegen die Spielobjekte zum Testen im globalen Bereich.

## Fremdmaterial

- [three.js](https://threejs.org) – MIT
- Texturen und Himmel von [Poly Haven](https://polyhaven.com) – CC0
- Menschen und Animationen: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) – MIT, stark verkleinert
- Handmodelle: [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles) – MIT
- Schriften Sora und Inter – SIL Open Font License 1.1 (<https://openfontlicense.org>)

Lizenztexte liegen in `lizenzen/`. Stadt, Figuren, Autos, Geschichte und Musik sind eigene Entwürfe.
