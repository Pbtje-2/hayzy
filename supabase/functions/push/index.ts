// Hayzy push: elk uur aangeroepen door pg_cron.
// 's Ochtends (op het gekozen uur): korte pollenverwachting voor de buurt.
// 's Avonds om 20:00: "Hoe voel je je vandaag?", alleen als je nog niet gemeld hebt.
// De server kent geen allergieprofiel; de persoonlijke score rekent de app zelf uit.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'https://pbtje-2.github.io/hayzy/', Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);

const POLLEN: [string, string, number[]][] = [
  ['grass_pollen', 'gras', [1, 10, 50, 150]], ['birch_pollen', 'berk', [1, 10, 100, 500]], ['alder_pollen', 'els', [1, 10, 100, 500]],
  ['mugwort_pollen', 'bijvoet', [1, 5, 20, 50]], ['ragweed_pollen', 'ambrosia', [1, 5, 20, 50]], ['olive_pollen', 'olijf', [1, 10, 100, 500]],
];
const word = (v: number, br: number[]) => v < br[0] ? 'geen' : v < br[1] ? 'laag' : v < br[2] ? 'matig' : v < br[3] ? 'hoog' : 'zeer hoog';

async function areaText(lat: number, lon: number): Promise<string> {
  try {
    const u = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&timezone=Europe%2FAmsterdam&forecast_days=1&hourly=${POLLEN.map((p) => p[0]).join(',')}`;
    const d = await (await fetch(u)).json();
    const parts = POLLEN.map(([k, name, br]) => ({ name, max: Math.max(...(d.hourly[k] as number[]).map((x) => x ?? 0)), br }))
      .filter((p) => p.max >= p.br[0]).sort((a, b) => b.max / b.br[2] - a.max / a.br[2]).slice(0, 2)
      .map((p) => `${p.name} ${word(p.max, p.br)}`);
    return parts.length ? `Vandaag in je buurt: ${parts.join(', ')}.` : 'Vandaag hangen er vrijwel geen pollen in je buurt.';
  } catch { return 'Je verwachting voor vandaag staat klaar.'; }
}

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) return new Response('nee', { status: 401 });
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hour12: false }).format(now));
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(now);
  const sent = { morning: 0, evening: 0, removed: 0 };

  const send = async (s: any, payload: object) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 }); return true; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) { await db.from('push_subs').delete().eq('user_id', s.user_id); sent.removed++; } return false; }
  };

  const { data: morning } = await db.from('push_subs').select('*').eq('morning_hour', hour);
  const texts = new Map<string, string>();
  for (const s of morning ?? []) {
    const key = `${s.cell_lat},${s.cell_lon}`;
    if (!texts.has(key)) texts.set(key, await areaText(s.cell_lat, s.cell_lon));
    if (await send(s, { title: 'Goedemorgen van Hayzy', body: texts.get(key) + ' Open Hayzy voor jouw persoonlijke score.', url: './#today' })) sent.morning++;
  }

  if (hour === 20) {
    const { data: evening } = await db.from('push_subs').select('*').eq('evening', true);
    const { data: done } = await db.from('reports').select('user_id').eq('day', today);
    const reported = new Set((done ?? []).map((r: any) => r.user_id));
    for (const s of evening ?? []) {
      if (reported.has(s.user_id)) continue;
      if (await send(s, { title: 'Hoe voel je je vandaag?', body: 'Eén tik, dan wordt jouw voorspelling morgen nog beter.', url: './#checkin' })) sent.evening++;
    }
  }
  return Response.json({ hour, ...sent });
});
