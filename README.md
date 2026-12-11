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
- Allergie-check: 12 vragen over huis en gewoontes, met een score en persoonlijke tips.
- Privacy: alles staat in de browser (localStorage). Delen met de server gebeurt alleen als jij daar toestemming voor geeft.

## Nog niet in de MVP
- Pushmeldingen en buurtmeldingen op de kaart: de code is klaar, maar werkt pas als de server is ingericht (zie hieronder).
- Reizen en hotels en de kamerscan. Die staan wel in het prototype.
- Echte pollentellingen van LUMC en Elkerliek. Daarvoor is een afspraak met die partijen nodig.

## Server (Supabase) – anoniem delen en pushmeldingen
De code staat klaar in `supabase/`. Zolang `config.js` leeg is, zie je in de app niets van de server.

**Wat de server bewaart:** een anoniem account-id, de datum, de score (0–10) en een vakje van ongeveer 5 km. Geen naam, geen e-mail, geen allergieprofiel.
- Buurtcijfers zijn alleen zichtbaar als er minstens 3 melders in een vakje zijn.
- Meldingen worden na 3 jaar automatisch gewist.
- "Alles wissen" in de app verwijdert ook alles op de server.

**Eenmalig instellen** (stap 1 doet de eigenaar zelf, de rest kan Claude doen):
1. Maak een account op supabase.com. Maak een project aan in de regio **EU (Frankfurt)** en log in op deze Mac:
   ```bash
   supabase login
   ```
2. Zet in het dashboard aan: Authentication → Sign In / Providers → **Allow anonymous sign-ins**.
3. Koppel het project en zet de database klaar:
   ```bash
   supabase link --project-ref <ref>
   ```
   ```bash
   supabase db push
   ```
4. Stuur de geheime sleutels naar de server en zet de pushfunctie online:
   ```bash
   supabase secrets set --env-file supabase/.env.local
   ```
   ```bash
   supabase functions deploy push
   ```
5. Zet in Vault (SQL Editor) de geheimen `hayzy_push_url` (`https://<ref>.supabase.co/functions/v1/push`) en `hayzy_cron_secret` (de CRON_SECRET uit `supabase/.env.local`).
6. Vul in `config.js` de `supabaseUrl` en de `anon public` key in, en push naar GitHub.

`supabase/.env.local` bevat de geheime pushsleutel. Dat bestand staat bewust niet in git.
