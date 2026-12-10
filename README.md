# Hayzy – MVP

Werkende web-app die je persoonlijke hooikoortsvoorspelling maakt uit echte, gratis data. Hij werkt ook op je telefoon.

## Starten
```bash
python3 -m http.server 8770 --directory /Users/pb/Documents/Claude/Hayzy
```
Open daarna http://localhost:8770.

## Databronnen (live, zonder sleutel)
| Wat | Bron |
|---|---|
| Pollen per uur, 4 dagen (gras, berk, els, bijvoet, ambrosia, olijf) | Copernicus CAMS via Open-Meteo Air Quality API |
| Luchtkwaliteit (Europese index, ozon, NO₂, fijnstof) | CAMS via Open-Meteo |
| Onweer, regen, temperatuur | Open-Meteo Forecast API |
| Plaats zoeken | Open-Meteo Geocoding API |
| Kaartondergrond | OpenStreetMap-tegels |

Let op:
- De gratis Open-Meteo-API is voor niet-commercieel gebruik. Gaat Hayzy geld verdienen, dan heb je een betaald abonnement nodig.
- Voor een app met veel gebruikers mag je de OSM-tegels niet rechtstreeks gebruiken. Stap dan over op MapTiler of Mapbox.

## Wat erin zit
- Eerste gebruik: woonplaats, allergieën ("weet ik niet" mag ook), hoeveel last je hebt, astma, medicatie en de dagelijkse check-in.
- Vandaag: je persoonlijke score, het advies, de komende 24 uur per uur, je allergenen, de luchtkwaliteit, een waarschuwing bij onweer en een vooruitblik op 3 dagen.
- Check-in: wordt gevraagd bij het openen. Hij slaat je score, je medicatie en de pollenniveaus van die dag op.
- Ik: hier leert Hayzy van je meldingen.
  - Gevoeligheid per allergeen (regressie, getrokken naar je antwoorden uit de vragenlijst), met de bron en hoe zeker het is.
  - De vraag "Klopt dat?" als je meldingen iets anders zeggen dan je vragenlijst.
  - Je verloop en wat voor jou werkt (het effect van je medicatie).
- Kalender: gemiddelden voor Nederland, met jouw allergieën bovenaan en de huidige maand gemarkeerd.
- Kaart: een raster van 7×7 met echte CAMS-data rond je woonplaats of een plek waar je naartoe reist. Lagen "Voor jou" en "Luchtkwaliteit", voor nu, vanavond, morgen en overmorgen.
- Privacy: alles staat alleen in de browser (localStorage). Er is geen server en geen account.

## Nog niet in de MVP
- Pushmeldingen op een vast tijdstip. Daarvoor is een app of een PWA met server nodig.
- Meldingen van andere gebruikers op de kaart. Daarvoor is een database nodig.
- Reizen en hotels, de kamerscan en de allergie-check. Die staan wel in het prototype.
- Echte pollentellingen van LUMC en Elkerliek. Daarvoor is een afspraak met die partijen nodig.
