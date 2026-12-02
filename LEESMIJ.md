# In Progress Radio – iPhone/Android app

Gebaseerd op je mobiele site V2.8 (inprogressradio.com/app-v2-test).
Gebruikt dezelfde stream en dezelfde feeds:
- now-playing.php  → Nu speelt + Recently played
- schedule-feed.php → Schema, "Straks" en DJ's
- podcast-feed.php → Podcasts (afspelen in de app)

Tabbladen: Live · Schema · Podcasts · DJ's · Meer
Het Live-scherm is 1-op-1 nagebouwd naar je radio-app speler (V9.5.1): DJ-foto bovenaan (met _cutout.png net als de site), LIVE NOW-pil, gele play-knop, witte showpil, tijdpil, "with DJ", Live-kaart, RECENTLY PLAYED en UP NEXT.
Achtergrondaudio + bediening op vergrendelscherm, automatisch opnieuw verbinden.

## Belangrijk
De app haalt de feeds uit de map `app-v2-test`. Verwijder of hernoem die map NIET,
anders werkt de app niet meer. Beter: kopieer de PHP-feeds naar een vaste map
(bijv. /app-api/) en pas `apiBase` aan in `config.ts`.

## Testen (Linux Mint)
```
npm install
npx expo start
```
Installeer Expo Go op je iPhone en scan de QR-code.

## Naar de App Store (geen Mac nodig, als je Apple-account actief is)
```
npm install -g eas-cli
eas login
eas build -p ios --profile production
eas submit -p ios
```
Daarna in App Store Connect: screenshots, beschrijving, privacybeleid-URL, "Submit for Review".

## Icoon
Vervang `assets/icon.png` (1024×1024, geen transparantie) en `assets/splash-icon.png`
door je logo (station-logo.jpg / icon-512.png uit app-v2-test).
