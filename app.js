{
'use strict';

/* ---------- Bronnen ---------- */
const AQ_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const WX_URL = 'https://api.open-meteo.com/v1/forecast';
const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const STORE = 'hayzy.v1';

/* Pollen die CAMS (Copernicus) voorspelt. Grenzen in korrels/m³: laag, matig, hoog, zeer hoog. */
const POLLEN = [
  { k: 'grass', api: 'grass_pollen', name: 'Gras', br: [1, 10, 50, 150] },
  { k: 'birch', api: 'birch_pollen', name: 'Berk', br: [1, 10, 100, 500] },
  { k: 'alder', api: 'alder_pollen', name: 'Els', br: [1, 10, 100, 500] },
  { k: 'mugwort', api: 'mugwort_pollen', name: 'Bijvoet', br: [1, 5, 20, 50] },
  { k: 'ragweed', api: 'ragweed_pollen', name: 'Ambrosia', br: [1, 5, 20, 50] },
  { k: 'olive', api: 'olive_pollen', name: 'Olijf', br: [1, 10, 100, 500] }
];
const OTHER = [{ k: 'mite', name: 'Huisstofmijt' }, { k: 'mold', name: 'Schimmels' }, { k: 'pets', name: 'Huisdieren' }];
const MEDS = ['Antihistaminepil', 'Neusspray', 'Oogdruppels', 'Puffer'];
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const CAL = [
  ['Hazelaar', null, [2,3,1,0,0,0,0,0,0,0,0,1]], ['Els', 'alder', [1,3,3,1,0,0,0,0,0,0,0,0]],
  ['Wilg, populier', null, [0,0,2,2,0,0,0,0,0,0,0,0]], ['Berk', 'birch', [0,0,1,3,2,0,0,0,0,0,0,0]],
  ['Es', null, [0,0,1,2,1,0,0,0,0,0,0,0]], ['Eik en beuk', null, [0,0,0,2,3,1,0,0,0,0,0,0]],
  ['Gras', 'grass', [0,0,0,0,2,3,3,2,1,0,0,0]], ['Weegbree', null, [0,0,0,0,1,2,2,2,1,0,0,0]],
  ['Brandnetel', null, [0,0,0,0,0,2,3,2,1,0,0,0]], ['Bijvoet', 'mugwort', [0,0,0,0,0,0,2,3,1,0,0,0]],
  ['Ambrosia', 'ragweed', [0,0,0,0,0,0,0,2,3,1,0,0]], ['Schimmels', 'mold', [0,0,0,0,1,2,3,3,3,2,1,0]],
  ['Huisstofmijt', 'mite', [1,1,1,1,1,1,1,1,2,3,3,2]]
];
const CALC = ['#F1F0EA', '#F3E3B5', '#E8A33D', '#C2410C'];

/* ---------- Opslag (alleen op dit apparaat) ---------- */
const blank = () => ({ profile: null, checkins: [], dismissed: {}, demo: false, check: null, share: null, push: null });
let S;
try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(STORE) || 'null') || {}); } catch (e) { S = blank(); }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* privé-modus */ } };

/* ---------- Hulpjes ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
const todayKey = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const word = (v) => v < 0.5 ? 'Geen' : v < 3 ? 'Laag' : v < 5.5 ? 'Matig' : v < 8 ? 'Hoog' : 'Zeer hoog';
const colorFor = (v) => v < 0.5 ? '#E3EFD9' : v < 3 ? '#F3E3B5' : v < 5.5 ? '#E8A33D' : v < 8 ? '#D9652B' : '#9E2A0B';

/* Korrels/m³ → 0–10, logaritmisch tussen de grenzen */
function level(v, br) {
  if (!v || v <= 0) return 0;
  const pts = [0, br[0], br[1], br[2], br[3]], sc = [0, 1, 3.5, 6.5, 9];
  for (let i = 1; i < pts.length; i++) {
    if (v <= pts[i]) { const a = Math.log1p(pts[i - 1]), b = Math.log1p(pts[i]); return sc[i - 1] + (sc[i] - sc[i - 1]) * (Math.log1p(v) - a) / (b - a); }
  }
  return Math.min(10, 9 + Math.log10(v / br[3]));
}

/* ---------- Persoonlijk model ---------- */
function priors() {
  const p = S.profile || {}; const sev = { licht: 0.7, matig: 1, heftig: 1.2 }[p.severity] || 1; const w = {};
  POLLEN.forEach((a) => { w[a.k] = p.unknown ? 0.5 : (p.allergens || []).includes(a.k) ? sev : 0.1; });
  return w;
}
/* Leert gevoeligheid uit meldingen: score ≈ basis + Σ w·niveau + Σ effect(medicatie), getrokken naar de vragenlijst */
function model() {
  const prior = priors(), w = { ...prior }, n = {}, e = {}, obs = S.checkins.filter((c) => c.lv);
  MEDS.forEach((m) => { e[m] = 0; });
  POLLEN.forEach((a) => { n[a.k] = obs.filter((c) => (c.lv[a.k] || 0) >= 2).length; });
  let b = 0; const lam = 15;
  for (let it = 0; it < 1500 && obs.length; it++) {
    const g = {}, ge = {}; let gb = 0;
    POLLEN.forEach((a) => { g[a.k] = 2 * lam * (w[a.k] - prior[a.k]); });
    MEDS.forEach((m) => { ge[m] = 2 * e[m]; });
    obs.forEach((c) => {
      const pred = b + POLLEN.reduce((s, a) => s + w[a.k] * (c.lv[a.k] || 0), 0) + (c.meds || []).reduce((s, m) => s + (e[m] || 0), 0), r = c.s - pred;
      POLLEN.forEach((a) => { g[a.k] -= 2 * r * (c.lv[a.k] || 0); }); gb -= 2 * r;
      (c.meds || []).forEach((m) => { if (m in ge) ge[m] -= 2 * r; });
    });
    POLLEN.forEach((a) => { w[a.k] = clamp(w[a.k] - 0.0006 * g[a.k], 0, 1.4); });
    MEDS.forEach((m) => { e[m] = clamp(e[m] - 0.003 * ge[m], -5, 0); });
    b = clamp(b - 0.002 * (gb + 4 * b), 0, 4);
  }
  return { w, n, b, prior, e };
}
const personal = (lv, w) => clamp(POLLEN.reduce((s, a) => s + w[a.k] * (lv[a.k] || 0), 0), 0, 10);
const sensWord = (w) => w >= 0.8 ? 'Sterk' : w >= 0.45 ? 'Matig' : w >= 0.2 ? 'Licht' : 'Nauwelijks';

/* ---------- Data ophalen ---------- */
const cache = new Map();
async function getJSON(url) {
  const hit = cache.get(url); if (hit && Date.now() - hit.t < 30 * 60e3) return hit.d;
  const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status);
  const d = await r.json(); cache.set(url, { t: Date.now(), d }); return d;
}
async function forecast(lat, lon) {
  const q = 'latitude=' + lat + '&longitude=' + lon + '&timezone=auto&forecast_days=4';
  const [aq, wx] = await Promise.all([
    getJSON(AQ_URL + '?' + q + '&hourly=' + POLLEN.map((a) => a.api).join(',') + ',european_aqi,ozone,nitrogen_dioxide,pm2_5'),
    getJSON(WX_URL + '?' + q + '&hourly=weather_code,cape,precipitation,temperature_2m,wind_speed_10m')
  ]);
  const off = aq.utc_offset_seconds || 0, nowKey = new Date(Date.now() + off * 1000).toISOString().slice(0, 13);
  const T = aq.hourly.time; let now = T.findIndex((t) => t.slice(0, 13) === nowKey); if (now < 0) now = 0;
  const hours = T.map((t, i) => {
    const raw = {}, lv = {}; POLLEN.forEach((a) => { raw[a.k] = aq.hourly[a.api][i]; lv[a.k] = level(raw[a.k], a.br); });
    const wi = wx.hourly.time.indexOf(t);
    return { t, raw, lv, aqi: aq.hourly.european_aqi[i], o3: aq.hourly.ozone[i], no2: aq.hourly.nitrogen_dioxide[i], pm: aq.hourly.pm2_5[i],
      code: wi >= 0 ? wx.hourly.weather_code[wi] : null, cape: wi >= 0 ? wx.hourly.cape[wi] : 0, rain: wi >= 0 ? wx.hourly.precipitation[wi] : 0, temp: wi >= 0 ? wx.hourly.temperature_2m[wi] : null };
  });
  return { hours, now, fetched: new Date() };
}
const dayMax = (hours, day) => { const lv = {}; hours.filter((h) => h.t.slice(0, 10) === day).forEach((h) => POLLEN.forEach((a) => { lv[a.k] = Math.max(lv[a.k] || 0, h.lv[a.k]); })); return lv; };

/* ---------- Router ---------- */
let F = null, loadErr = null, view = 'today', map = null;
const views = { today: viewToday, map: viewMap, calendar: viewCalendar, me: viewMe, check: viewCheck, checkin: () => { view = 'today'; history.replaceState(null, '', '#today'); viewToday(); openCheckin(); } };
function go(v) {
  if (!S.profile) { renderOnboarding(0); return; }
  view = views[v] ? v : 'today';
  if (location.hash.slice(1) !== view) history.replaceState(null, '', '#' + view);
  $('#nav').hidden = false;
  document.querySelectorAll('#nav [data-go]').forEach((b) => b.classList.toggle('on', b.dataset.go === (view === 'check' ? 'me' : view)));
  if (map && view !== 'map') { map.remove(); map = null; }
  views[view](); window.scrollTo(0, 0);
}
async function load() {
  loadErr = null;
  try { F = await forecast(S.profile.place.lat, S.profile.place.lon); } catch (e) { loadErr = e; }
  if (view === 'today' || view === 'me') views[view]();
  maybeAskCheckin();
}

/* ---------- Vandaag ---------- */
function viewToday() {
  const el = $('#view'), p = S.profile;
  if (loadErr) { el.innerHTML = '<div class="pad" style="padding-top:60px"><h1>Even geen verbinding</h1><p class="sub">We konden de voorspelling niet ophalen. Controleer je internet en probeer het opnieuw.</p><button class="btn" id="retry">Opnieuw proberen</button></div>'; $('#retry').onclick = load; return; }
  if (!F) { el.innerHTML = '<p class="loading">Voorspelling ophalen voor ' + esc(p.place.name) + '…</p>'; return; }
  const M = model(), h = F.hours, now = h[F.now], today = now.t.slice(0, 10);
  const lvToday = dayMax(h, today), score = personal(lvToday, M.w);
  const dom = POLLEN.map((a) => ({ a, v: M.w[a.k] * lvToday[a.k] })).sort((x, y) => y.v - x.v)[0];
  const mineKeys = (p.allergens || []).filter((k) => POLLEN.some((a) => a.k === k));
  const next24 = h.slice(F.now, F.now + 24);
  const storm = next24.find((x) => x.code >= 95 || (x.cape > 800 && x.rain > 0.5));
  const aqiNow = now.aqi ?? 0, aqiWord = aqiNow <= 20 ? 'Goed' : aqiNow <= 40 ? 'Redelijk' : aqiNow <= 60 ? 'Matig' : aqiNow <= 80 ? 'Slecht' : 'Zeer slecht';
  const o3peak = next24.reduce((m, x) => (x.o3 > (m?.o3 ?? -1) ? x : m), null);
  const nothing = score < 0.5;
  const upcoming = nextSeason();
  const story = nothing
    ? 'Er hangen nu vrijwel geen pollen waar jij op reageert. ' + (upcoming ? upcoming + ' is de volgende om in de gaten te houden.' : '')
    : score < 3 ? 'Een rustige dag. Je merkt waarschijnlijk weinig van ' + dom.a.name.toLowerCase() + '.'
    : score < 5.5 ? 'Je merkt ' + dom.a.name.toLowerCase() + ' vandaag waarschijnlijk wel. Neem je medicatie op tijd.'
    : 'Een zware ' + dom.a.name.toLowerCase() + 'dag voor jou. Plan buiten liever in de ochtend of na regen.';
  const advice = [];
  if (score >= 5.5) advice.push('Ramen dicht in de middag, zonnebril op buiten, en douche en verschoon je kussen voor het slapen.');
  else if (score >= 3) advice.push('Neem je medicatie vóór je naar buiten gaat. Ventileer bij voorkeur vroeg in de ochtend.');
  if (storm && score >= 2) advice.push('Onweer rond ' + storm.t.slice(11, 16) + ': pollen kunnen in de bui openbreken.' + (p.asthma ? ' Houd je puffer bij de hand.' : ''));
  if (aqiNow > 60) advice.push('De lucht is vies. Sport liever niet hard buiten langs drukke wegen.');
  if (!advice.length) advice.push(nothing ? 'Mooi moment om je huis aan te pakken: was beddengoed op 60 °C en houd de luchtvochtigheid onder 50%.' : 'Geen bijzonderheden. Fijne dag!');
  const days = [0, 1, 2].map((i) => { const d = new Date(today + 'T12:00'); d.setDate(d.getDate() + i); const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); return { l: i === 0 ? 'Vandaag' : i === 1 ? 'Morgen' : 'Overmorgen', v: personal(dayMax(h, k), M.w) }; });
  const maxH = Math.max(3, ...next24.map((x) => personal(x.lv, M.w)));
  const tiles = (mineKeys.length ? POLLEN.filter((a) => mineKeys.includes(a.k)) : POLLEN.slice(0, 2)).concat(POLLEN.filter((a) => !mineKeys.includes(a.k) && lvToday[a.k] >= 2)).slice(0, 4);
  const doneToday = S.checkins.some((c) => c.d === todayKey());
  el.innerHTML = `
  <section class="hero">
    <svg class="grass" viewBox="0 0 210 190" aria-hidden="true">${[20, 45, 70, 95, 120, 145, 170, 190].map((x, i) => `<path style="animation-delay:-${i * 0.6}s" d="M${x} 190 Q${x + (i % 2 ? 14 : -10)} ${110 - i * 6} ${x + (i % 2 ? 4 : 18)} ${40 + (i % 3) * 18}"/>`).join('')}</svg>
    <div class="shine"></div>
    <div class="place"><span>${esc(p.place.name)} · ${new Date().toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}</span><span>Hayzy</span></div>
    <div class="sub" style="color:#A9C3B4;position:relative">Jouw hooikoorts vandaag</div>
    <div class="big"><span class="num" id="num">${fmt1(score)}</span><span class="word">${word(score)}</span></div>
    <div class="segs">${Array.from({ length: 10 }, (_, i) => `<span class="${i < Math.round(score) ? 'on' + (i >= 5 ? ' warm' : '') : ''}"></span>`).join('')}</div>
    <p class="story" style="margin:0">${esc(story)}</p>
    <div class="row" style="flex-wrap:wrap;position:relative">${nothing ? '' : `<span class="chip">Vandaag draait om ${esc(dom.a.name.toLowerCase())}</span>`}<span class="chip">${S.checkins.length} ${S.checkins.length === 1 ? 'melding' : 'meldingen'} van jou</span></div>
  </section>
  <div class="pad">
    ${doneToday ? '' : '<button class="card press" data-checkin style="border:0;text-align:left;flex-direction:row;align-items:center;background:var(--leaf)"><div style="flex:1"><h2>Hoe voel je je vandaag?</h2><div class="sub">Eén tik maakt je voorspelling persoonlijker.</div></div><span class="btn" style="min-height:44px;display:flex;align-items:center">Melden</span></button>'}
    ${S.check ? '' : '<button class="card press rise" data-go="check" style="border:0;text-align:left;flex-direction:row;align-items:center"><div style="flex:1"><h2>Hoe allergie-proof leef jij?</h2><div class="sub">Doe de allergie-check: 12 vragen over je huis en gewoontes, met persoonlijke tips.</div></div><span style="font-size:20px;color:var(--forest)">›</span></button>'}
    <section class="card rise"><h2>Advies</h2>${advice.map((a) => `<div class="sub" style="color:var(--ink);font-size:14px">${esc(a)}</div>`).join('')}</section>
    <section class="card rise"><div class="between"><h2>Komende 24 uur</h2><span class="small">voor jou</span></div>
      <div class="hours">${next24.map((x, i) => `<div class="${i === 0 ? 'now' : ''}" style="height:${(personal(x.lv, M.w) / maxH) * 100}%" title="${esc(x.t.slice(11, 16))}"></div>`).join('')}</div>
      <div class="axis"><span>nu</span><span>${esc(next24[8]?.t.slice(11, 16) || '')}</span><span>${esc(next24[16]?.t.slice(11, 16) || '')}</span><span>${esc(next24[23]?.t.slice(11, 16) || '')}</span></div></section>
    <div class="tiles rise">${tiles.map((a) => `<div class="tile ${mineKeys.includes(a.k) ? 'mine' : ''}"><span class="k">${esc(a.name)}${mineKeys.includes(a.k) ? ' · jouw allergie' : ''}</span><span class="v">${word(lvToday[a.k])}</span><span class="small">max ${Math.round(Math.max(...h.filter((x) => x.t.startsWith(today)).map((x) => x.raw[a.k] || 0)))} korrels/m³</span></div>`).join('')}
      <div class="tile"><span class="k">Luchtkwaliteit</span><span class="v">${aqiWord}</span><span class="small">Europese index ${Math.round(aqiNow)}${o3peak ? ' · ozon piekt ' + esc(o3peak.t.slice(11, 16)) : ''}</span></div>
      ${storm ? `<div class="tile warn"><span class="k">Onweer ${esc(storm.t.slice(11, 16))}</span><span class="v">Let op</span><span class="small" style="color:#7A3410">Kans op onweersastma bij veel pollen</span></div>` : ''}
    </div>
    <section class="card rise"><h2>Komende dagen</h2><div class="days">${days.map((d) => `<div class="day"><span class="small">${d.l}</span><b>${fmt1(d.v)}</b><span class="small">${word(d.v)}</span></div>`).join('')}</div></section>
    <p class="small" style="text-align:center">Bijgewerkt ${F.fetched.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })} · Pollen en lucht: Copernicus CAMS via Open-Meteo · Weer: Open-Meteo<br>Hayzy geeft informatie, geen medisch advies.</p>
  </div>`;
}
function nextSeason() {
  const p = S.profile, m = new Date().getMonth(), mine = CAL.filter((c) => c[1] && ((p.allergens || []).includes(c[1])));
  for (let i = 1; i <= 12; i++) { const mm = (m + i) % 12; const hit = mine.find((c) => c[2][mm] >= 2); if (hit) return hit[0] + ' (vanaf ' + MONTHS[mm] + ')'; }
  return '';
}

/* ---------- Check-in ---------- */
function openCheckin() {
  const existing = S.checkins.find((c) => c.d === todayKey());
  let s = existing ? existing.s : null, meds = new Set(existing ? existing.meds : []);
  const Q = [[0, 'Niks', '#E3EFD9', '#2F5A3E'], [3, 'Licht', '#EEF3D6', '#4F5B1E'], [5, 'Matig', '#F5EBCB', '#6E5110'], [7, 'Flink', '#FBE2D2', '#9A3E12'], [9, 'Heftig', '#F6CFC4', '#7A1F12']];
  const draw = () => {
    sheet(`<div><div class="small">Dagelijkse check-in · 10 seconden</div><h1 style="font-size:24px;margin-top:4px">Hoe voel je je vandaag?</h1></div>
      <div class="quick">${Q.map(([v, l, bg, fg]) => `<button data-v="${v}" aria-pressed="${s === v}" style="background:${bg};color:${fg}"><b>${v}</b>${l}</button>`).join('')}</div>
      <div><div class="small" style="margin-bottom:8px">Wat heb je vandaag gebruikt? (optioneel)</div><div class="chips">${MEDS.map((m) => `<button data-m="${esc(m)}" aria-pressed="${meds.has(m)}">${esc(m)}</button>`).join('')}</div></div>
      <button class="btn" id="ciSave" ${s === null ? 'disabled' : ''}>Opslaan</button>
      <button class="btn ghost" id="ciLater">Niet nu</button>`);
    document.querySelectorAll('#sheet [data-v]').forEach((b) => b.onclick = () => { s = +b.dataset.v; draw(); });
    document.querySelectorAll('#sheet [data-m]').forEach((b) => b.onclick = () => { meds.has(b.dataset.m) ? meds.delete(b.dataset.m) : meds.add(b.dataset.m); draw(); });
    $('#ciLater').onclick = () => { S.dismissed[todayKey()] = true; save(); closeSheet(); };
    $('#ciSave').onclick = () => {
      const lv = F ? dayMax(F.hours, F.hours[F.now].t.slice(0, 10)) : null;
      S.checkins = S.checkins.filter((c) => c.d !== todayKey());
      S.checkins.push({ d: todayKey(), at: new Date().toISOString(), s, meds: [...meds], lv, place: S.profile.place.name });
      save();
      sheet(`<div class="row" style="padding:8px 0"><div style="width:52px;height:52px;border-radius:26px;background:var(--leaf);display:flex;align-items:center;justify-content:center;font-size:24px;flex:none">✓</div><div><h2 style="font-size:18px">Dank je, je gaf een ${s}</h2><div class="sub">Dit was melding ${S.checkins.length}. ${lv && Math.max(...Object.values(lv)) >= 2 ? 'Hayzy leert hiervan.' : 'Er hingen vandaag weinig pollen, dus je profiel verandert nog niet.'}</div></div></div><button class="btn" id="ciClose">Sluiten</button>`);
      $('#ciClose').onclick = () => { closeSheet(); if (cloudOn() && S.share === null) askShare(() => go(view)); else go(view); };
      shareReport(S.checkins[S.checkins.length - 1]);
    };
  };
  draw();
}
function maybeAskCheckin() {
  if (!S.profile || !S.profile.checkin || !F || view !== 'today') return;
  const k = todayKey(); if (S.checkins.some((c) => c.d === k) || S.dismissed[k]) return;
  setTimeout(() => { if ($('#sheet').hidden && view === 'today') openCheckin(); }, 700);
}
function sheet(html) { const w = $('#sheet'); w.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grip"></div>${html}</div>`; w.hidden = false; w.onclick = (e) => { if (e.target === w) closeSheet(); }; }
function closeSheet() { const w = $('#sheet'); w.hidden = true; w.innerHTML = ''; }


/* ---------- Server (Supabase): anoniem delen en pushmeldingen ---------- */
const CFG = window.HAYZY_CONFIG || {};
const cloudOn = () => !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
let sbP = null;
function cloud() {
  if (!cloudOn()) return Promise.resolve(null);
  if (!sbP) sbP = new Promise((res, rej) => {
    const go2 = () => { const c = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, storageKey: 'hayzy.auth' } }); res(c); };
    if (window.supabase) return go2();
    const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.js'; sc.onload = go2; sc.onerror = () => rej(new Error('lib')); document.head.appendChild(sc);
  }).then(async (c) => { const { data } = await c.auth.getSession(); if (!data.session) { const r = await c.auth.signInAnonymously(); if (r.error) throw r.error; } return c; }).catch((e) => { sbP = null; throw e; });
  return sbP;
}
const cell = (v) => Math.round(v * 20) / 20;
async function shareReport(c) {
  if (!S.share || !cloudOn() || c.demo) return;
  try { const sb = await cloud(); await sb.from('reports').upsert({ day: c.d, score: c.s, cell_lat: cell(S.profile.place.lat), cell_lon: cell(S.profile.place.lon) }, { onConflict: 'user_id,day' }); c.synced = true; save(); }
  catch (e) { /* later opnieuw */ }
}
async function syncPending() { for (const c of S.checkins.filter((x) => !x.synced && !x.demo)) await shareReport(c); }
function askShare(after) {
  sheet(`<h2 style="font-size:20px">Help je buurt mee?</h2>
    <div class="sub" style="color:var(--ink)">Deel je score anoniem. Dan zien jij en anderen op de kaart hoe mensen in de buurt zich vandaag voelen, en worden voorspellingen voor iedereen beter.</div>
    <div class="empty"><b style="color:var(--ink)">Wat we delen:</b> alleen de datum, je score (0 tot 10) en een vakje van ongeveer 5 km. Geen naam, geen e-mail en geen allergieën. Buurtcijfers tonen we pas als er minstens 3 mensen in een vakje meldden. Je kunt het altijd uitzetten en alles wissen onder Ik.</div>
    <button class="btn" id="shY">Ja, deel anoniem</button><button class="btn ghost" id="shN">Liever niet</button>`);
  $('#shY').onclick = () => { S.share = true; save(); closeSheet(); syncPending(); after && after(); };
  $('#shN').onclick = () => { S.share = false; save(); closeSheet(); after && after(); };
}
const urlB64 = (b) => { const p = '='.repeat((4 - b.length % 4) % 4), r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((ch) => ch.charCodeAt(0))); };
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
async function pushOn(hour, evening) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error(isIOS() && !standalone() ? 'ios' : 'unsupported');
  const perm = await Notification.requestPermission(); if (perm !== 'granted') throw new Error('denied');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(CFG.vapidPublicKey) });
  const j = sub.toJSON(), sb = await cloud();
  const r = await sb.from('push_subs').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, cell_lat: cell(S.profile.place.lat), cell_lon: cell(S.profile.place.lon), morning_hour: hour, evening, updated_at: new Date().toISOString() });
  if (r.error) throw r.error;
  S.push = { hour, evening }; save();
}
async function pushOff() {
  try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) { /* al uit */ }
  try { const sb = await cloud(); await sb.from('push_subs').delete().neq('endpoint', ''); } catch (e) { /* offline */ }
  S.push = null; save();
}

/* ---------- Ik ---------- */
function viewMe() {
  const el = $('#view'), p = S.profile, M = model();
  const keys = p.unknown ? POLLEN.map((a) => a.k) : POLLEN.filter((a) => (p.allergens || []).includes(a.k) || M.n[a.k] >= 3).map((a) => a.k);
  const rows = POLLEN.filter((a) => keys.includes(a.k)).map((a) => {
    const n = M.n[a.k], w = M.w[a.k], conf = n >= 8 ? 3 : n >= 3 ? 2 : n >= 1 ? 1 : 0;
    const src = n === 0 ? (p.unknown ? 'Nog onbekend · nog niet in de lucht geweest' : 'Alleen vragenlijst') : n < 8 ? 'Vragenlijst + ' + n + ' meldingen' : 'Geleerd uit ' + n + ' meldingen';
    const clash = n >= 6 && M.prior[a.k] >= 0.7 && w < 0.35 && !(S.dismissed['ask-' + a.k]);
    return `<div><div class="between"><b style="font-size:14px">${esc(a.name)}</b><span class="small" style="font-weight:600;color:var(--ink)">${sensWord(w)}</span></div>
      <div class="bar"><i style="width:${clamp(w / 1.4, 0, 1) * 100}%;background:${w >= 0.8 ? 'var(--hi)' : w >= 0.45 ? 'var(--mid)' : '#8DB3D9'}"></i></div>
      <div class="between" style="align-items:center"><span class="badge ${n >= 8 ? 'learned' : n ? 'part' : ''}">${src}</span><span class="conf">zekerheid ${[0, 1, 2].map((i) => `<span class="${i < conf ? 'on' : ''}"></span>`).join('')}</span></div>
      ${clash ? `<div class="ask"><span style="flex:1">Je gaf ${esc(a.name.toLowerCase())} op, maar op ${n} dagen met veel ${esc(a.name.toLowerCase())} had je weinig last. Klopt dat?</span><button data-ask="${a.k}">Klopt</button></div>` : ''}</div>`;
  }).join('');
  const sharp = keys.length ? Math.round(100 * keys.reduce((s, k) => s + Math.min(1, M.n[k] / 8), 0) / keys.length) : 0;
  const last = [...S.checkins].sort((a, b) => a.d.localeCompare(b.d)).slice(-30);
  const trend = last.length >= 3 ? `<div class="trend">${last.map((c) => `<div title="${esc(c.d)}"><i style="height:${c.s * 10}%"></i>${c.lv ? `<b style="bottom:${personal(c.lv, M.w) * 10}%"></b>` : ''}</div>`).join('')}</div>
      <div class="row small"><span class="row" style="gap:6px"><span style="width:10px;height:10px;border-radius:3px;background:var(--forest)"></span>Jouw score</span><span class="row" style="gap:6px"><span style="width:10px;height:10px;border-radius:5px;background:var(--mid)"></span>Verwacht door Hayzy</span></div>`
    : '<div class="empty">Nog te weinig meldingen. Na 3 meldingen zie je hier je verloop naast wat Hayzy verwachtte.</div>';
  const works = MEDS.map((m) => {
    const rel = S.checkins.filter((c) => c.lv && personal(c.lv, M.w) >= 2);
    const na = rel.filter((c) => (c.meds || []).includes(m)).length, nb = rel.length - na;
    return na >= 4 && nb >= 4 ? { m, d: M.e[m], na } : null;
  }).filter(Boolean).sort((x, y) => x.d - y.d);
  const placeLabel = p.unknown ? 'weet ik nog niet' : (p.allergens || []).map((k) => (POLLEN.concat(OTHER).find((a) => a.k === k) || {}).name).filter(Boolean).join(', ') || 'geen gekozen';
  el.innerHTML = `<div class="pad" style="padding-top:calc(env(safe-area-inset-top) + 28px)">
    <div><div class="sub">Gebaseerd op ${S.checkins.length} meldingen${S.demo ? ' (inclusief voorbeelddata)' : ''}</div><h1>Wat Hayzy over jou weet</h1></div>
    <button class="card dark press" data-go="check" style="border:0;text-align:left;flex-direction:row;align-items:center"><div style="width:48px;height:48px;border-radius:16px;background:var(--forest);color:var(--lime);display:flex;align-items:center;justify-content:center;flex:none;font-size:${S.check ? 18 : 22}px;font-weight:600">${S.check ? S.check.score : '?'}</div><div style="flex:1"><h2 style="color:#EAF5E1">Allergie-check</h2><div class="sub" style="color:#A9C3B4">${S.check ? 'Hoe allergie-proof leef je · bekijk je tips' : 'Hoe allergie-proof leef jij? 12 vragen, 2 minuten'}</div></div><span style="color:var(--lime);font-size:20px">›</span></button>
    <section class="card"><div class="between"><h2>Zo goed kennen we je</h2><b style="font-size:13px;color:var(--forest)">${sharp}% scherp</b></div>
      <div class="bar"><i style="width:${sharp}%;background:linear-gradient(90deg,var(--lime),var(--forest))"></i></div>
      <div class="small">Je begon met de vragenlijst. Elke melding op een dag mét pollen leert Hayzy meer over wat jij echt voelt. Per allergeen kan dat alleen als het in de lucht is.</div>
      <div class="list">${rows || '<div class="empty">Kies je allergieën in je profiel om te beginnen.</div>'}</div></section>
    <section class="card"><h2>Jouw verloop</h2>${trend}</section>
    <section class="card"><h2>Wat werkt voor jou</h2>${works.length ? works.map((x) => `<div class="between"><span style="font-size:14px">${esc(x.m)}</span><b style="color:${x.d < 0 ? '#2F5A3E' : 'var(--hi)'}">${x.d < 0 ? '−' : '+'}${fmt1(Math.abs(x.d))}</b></div>`).join('') + '<div class="small">Verschil in jouw score op dagen met vergelijkbare pollen. Een verband uit je eigen meldingen, geen medisch bewijs. Twijfel je over medicatie? Vraag je huisarts of apotheek.</div>' : '<div class="empty">Zichtbaar zodra je per middel minstens 4 pollendagen mét en 4 zonder hebt gemeld.</div>'}</section>
    ${cloudOn() ? `<section class="card"><h2>Meldingen en buurt</h2>
      <div class="row"><div style="flex:1"><b style="font-size:14px">Anoniem delen met je buurt</b><div class="small">Datum, score en een vakje van ~5 km. Niets anders.</div></div><button class="switch" id="shT" role="switch" aria-checked="${!!S.share}" aria-label="Anoniem delen"></button></div>
      <div class="row"><div style="flex:1"><b style="font-size:14px">Pushmeldingen</b><div class="small">${S.push ? 'Aan · ochtend ' + S.push.hour + ':00' + (S.push.evening ? ' en avondvraag 20:00' : '') : 'Ochtendverwachting en avondvraag "hoe voel je je?"'}</div></div><button class="switch" id="puT" role="switch" aria-checked="${!!S.push}" aria-label="Pushmeldingen"></button></div>
      <div class="small" id="puMsg">${isIOS() && !standalone() ? 'Op iPhone werken meldingen pas als je Hayzy op je beginscherm zet: deelknop → "Zet op beginscherm".' : ''}</div></section>` : ''}
    <section class="card"><div class="row"><div style="flex:1"><h2>Dagelijkse check-in</h2><div class="sub">"Hoe voel je je?" als je Hayzy opent</div></div><button class="switch" id="ciT" role="switch" aria-checked="${!!p.checkin}" aria-label="Dagelijkse check-in"></button></div></section>
    <section class="card"><h2>Mijn profiel</h2><div class="sub" style="color:var(--ink)">${esc(p.place.name)} · ${esc(placeLabel)} · ${esc(p.severity || 'matig')}${p.asthma ? ' · astma' : ''}</div><button class="link" id="edit">Profiel aanpassen →</button></section>
    <section class="card dark"><h2>Jouw data blijft van jou</h2>
      <div class="sub" style="color:#D4E6D9">✓ Alles staat alleen op dit apparaat. Er is geen account en geen server van Hayzy.<br>✓ Geen advertenties, geen tracking.<br>✓ Voor de voorspelling sturen we alleen je coördinaten naar Open-Meteo.</div>
      <div class="row"><button class="btn light" id="copy" style="flex:1;min-height:44px;font-size:13px">Kopieer mijn data</button><button class="btn light" id="wipe" style="flex:1;min-height:44px;font-size:13px">Alles wissen</button></div></section>
    <section class="card"><h2>Uitproberen</h2><div class="sub">In de winter zijn er bijna geen pollen, dus Hayzy kan nog niets leren. Laad 30 voorbeelddagen uit juni om het leren te zien werken.</div>
      <button class="btn light" id="demo">${S.demo ? 'Voorbeelddata verwijderen' : 'Voorbeelddata laden'}</button></section>
  </div>`;
  document.querySelectorAll('[data-ask]').forEach((b) => b.onclick = () => { S.dismissed['ask-' + b.dataset.ask] = true; const p2 = S.profile; p2.allergens = (p2.allergens || []).filter((k) => k !== b.dataset.ask); save(); viewMe(); });
  $('#ciT').onclick = () => { p.checkin = !p.checkin; save(); viewMe(); };
  if ($('#shT')) $('#shT').onclick = async () => { if (S.share) { S.share = false; save(); viewMe(); } else { S.share = true; save(); viewMe(); syncPending(); } };
  if ($('#puT')) $('#puT').onclick = () => {
    if (S.push) { pushOff().then(viewMe); return; }
    let hour = 7, ev = true;
    const drawP = () => { sheet(`<h2 style="font-size:20px">Pushmeldingen</h2><div class="sub">Hoe laat wil je je ochtendverwachting?</div>
      <div class="chips">${[6, 7, 8, 9].map((h) => `<button data-h="${h}" aria-pressed="${hour === h}">${h}:00</button>`).join('')}</div>
      <label class="row" style="font-size:14px"><input type="checkbox" id="pEv" ${ev ? 'checked' : ''} style="width:22px;height:22px;accent-color:#1E4D3A"> Om 20:00 vragen hoe ik me voelde (alleen als ik nog niet meldde)</label>
      <button class="btn" id="pGo">Meldingen aanzetten</button><div class="small" id="pMsg"></div><button class="btn ghost" id="pNo">Annuleren</button>`);
      document.querySelectorAll('[data-h]').forEach((b) => b.onclick = () => { hour = +b.dataset.h; drawP(); });
      $('#pEv').onchange = (e) => { ev = e.target.checked; };
      $('#pNo').onclick = closeSheet;
      $('#pGo').onclick = async () => { $('#pMsg').textContent = 'Toestemming vragen…'; try { await pushOn(hour, ev); closeSheet(); viewMe(); } catch (e) { $('#pMsg').textContent = e.message === 'ios' ? 'Zet Hayzy eerst op je beginscherm (deelknop → "Zet op beginscherm") en open hem van daaruit.' : e.message === 'denied' ? 'Je telefoon staat meldingen voor Hayzy niet toe. Zet dit aan in je instellingen.' : 'Aanzetten lukte niet. Probeer het later opnieuw.'; } };
    };
    drawP();
  };
  $('#edit').onclick = () => renderOnboarding(1);
  $('#copy').onclick = async (e) => { try { await navigator.clipboard.writeText(JSON.stringify(S, null, 2)); e.target.textContent = 'Gekopieerd'; } catch (err) { e.target.textContent = 'Kopiëren lukte niet'; } };
  $('#wipe').onclick = () => { sheet(`<h2 style="font-size:20px">Alles wissen?</h2><div class="sub">Je profiel en alle ${S.checkins.length} meldingen worden van dit apparaat verwijderd${cloudOn() ? ', en je gedeelde meldingen van de server' : ''}. Dit kan niet ongedaan worden.</div><button class="btn" id="wYes" style="background:var(--hi);color:#fff">Ja, alles wissen</button><button class="btn ghost" id="wNo">Annuleren</button>`); $('#wNo').onclick = closeSheet; $('#wYes').onclick = async () => { if (cloudOn() && (S.share || S.push)) { try { await pushOff(); const sb = await cloud(); await sb.rpc('delete_me'); await sb.auth.signOut(); } catch (e) { /* offline */ } } S = blank(); save(); closeSheet(); go('today'); }; };
  $('#demo').onclick = () => { S.demo ? (S.checkins = S.checkins.filter((c) => !c.demo), S.demo = false) : addDemo(); save(); viewMe(); };
}
function addDemo() {
  const y = new Date().getFullYear() - (new Date().getMonth() < 6 ? 1 : 0);
  for (let i = 0; i < 30; i++) {
    const d = y + '-06-' + String(i + 1).padStart(2, '0'); if (S.checkins.some((c) => c.d === d)) continue;
    const g = clamp(3 + 5 * Math.abs(Math.sin(i * 0.7)) + (i % 5 === 0 ? -3 : 0), 0, 10), lv = { grass: g, birch: i < 6 ? 3 - i * 0.5 : 0, alder: 0, mugwort: i > 24 ? 2 : 0, ragweed: 0, olive: 0 };
    const meds = i % 2 ? ['Neusspray'] : [];
    const s = Math.round(clamp(0.9 * g + 0.1 * lv.birch + (meds.length ? -2 : 0) + ((i * 37) % 7 - 3) * 0.3, 0, 10));
    S.checkins.push({ d, at: d + 'T09:00', s, meds, lv, demo: true, place: 'voorbeeld' });
  }
  S.demo = true;
}


/* ---------- Allergie-check: hoe allergie-proof leef je? ---------- */
const STD = [['Altijd', 10], ['Soms', 5], ['Nooit', 0]];
const CHECK = [
  { cat: 'Slaapkamer', text: 'Was je je beddengoed elke week op 60 °C?', why: 'Pas vanaf 60 °C gaat huisstofmijt dood. Op 40 °C overleeft het grootste deel.', opts: STD, tip: 'Was beddengoed wekelijks op 60 °C.' },
  { cat: 'Slaapkamer', text: 'Zitten je matras en kussen in mijtwerende hoezen?', why: 'Speciale hoezen houden mijt en hun uitwerpselen tegen, vooral nuttig bij huisstofmijtallergie.', opts: [['Ja', 10], ['Alleen matras', 5], ['Nee', 0]], tip: 'Gebruik mijtwerende hoezen om matras en kussen.' },
  { cat: 'Slaapkamer', text: 'Blijven huisdieren uit je slaapkamer?', why: 'Huisdieren dragen pollen mee naar binnen en verspreiden zelf allergenen.', opts: [['Ja', 10], ['Geen huisdieren', 10], ['Nee', 0]], tip: 'Houd huisdieren uit je slaapkamer.' },
  { cat: 'Lucht & vocht', text: 'Is de luchtvochtigheid in huis meestal tussen 40 en 60%?', why: 'Boven de 60% groeien schimmel en huisstofmijt veel sneller.', opts: [['Ja, ik meet het', 10], ['Weet ik niet', 3], ['Nee, vaak hoger', 0]], tip: 'Koop een hygrometer (vanaf ca. €10) en houd de luchtvochtigheid tussen 40 en 60%.' },
  { cat: 'Lucht & vocht', text: 'Ventileer je dagelijks, en zet je de ramen dicht tijdens de pollenpiek?', why: 'Ventileren tegen vocht, maar slim getimed: in het seizoen vroeg in de ochtend of laat op de avond. Hayzy laat op Vandaag zien wanneer de piek is.', opts: STD, tip: 'Lucht ’s avonds laat en houd ramen dicht tijdens de pollenpiek.' },
  { cat: 'Lucht & vocht', text: 'Zie je ergens schimmel of vochtplekken in huis?', why: 'Schimmelsporen zijn zelf een allergeen en verergeren klachten.', opts: [['Nee', 10], ['Een klein plekje', 4], ['Ja', 0]], tip: 'Pak schimmel en vochtplekken aan, bij twijfel met een specialist.' },
  { cat: 'Schoonmaak', text: 'Stofzuig je met een HEPA-filter?', why: 'Een gewone stofzuiger blaast fijn stof en pollen deels terug de kamer in.', opts: [['Ja', 10], ['Weet ik niet', 3], ['Nee', 0]], tip: 'Stofzuig met een HEPA-filter en neem daarna vochtig af.' },
  { cat: 'Gewoontes', text: 'Douche je en was je je haar na een dag buiten in het pollenseizoen?', why: 'Pollen in je haar belanden anders de hele nacht op je kussen.', opts: STD, tip: 'Douche en was je haar ’s avonds in het pollenseizoen.' },
  { cat: 'Gewoontes', text: 'Droog je je was binnen tijdens het pollenseizoen?', why: 'Buiten gedroogde was vangt pollen als een net.', opts: STD, tip: 'Droog je was binnen zolang jouw pollen in de lucht zijn.' },
  { cat: 'Eten & drinken', text: 'Weet je welk eten bij jouw allergie kan kriebelen in je mond (kruisallergie)?', why: 'Wie op berk reageert, krijgt vaak jeuk van rauwe appel, hazelnoot of kers. Bij gras soms van tomaat of meloen. Verhit eten geeft meestal geen klachten.', opts: [['Ja, en ik let erop', 10], ['Ik heb er wel eens van gehoord', 5], ['Nee', 0]], tip: 'Let op kruisallergie: rauw fruit en noten kunnen in je seizoen jeuk geven. Geschild of verhit gaat vaak wel.' },
  { cat: 'Eten & drinken', text: 'Drink je minder alcohol op zware pollendagen?', why: 'Alcohol, vooral wijn en bier, kan een verstopte of lopende neus erger maken.', opts: [['Ja / ik drink niet', 10], ['Soms', 5], ['Nee', 0]], tip: 'Drink minder alcohol op dagen met veel pollen.' },
  { cat: 'Medicatie', text: 'Begin je op tijd met je medicatie, vóór je seizoen start?', why: 'Neusspray met corticosteroïden werkt pas goed na een paar dagen tot weken.', opts: [['Ja', 10], ['Pas als het begint', 4], ['Ik gebruik niets', 0]], tip: 'Start ongeveer 2 weken voor je seizoen met je medicatie, in overleg met je huisarts of apotheek.' }
];
function checkScore(ans) { return Math.round(CHECK.reduce((s, q, i) => s + (ans[i] ?? 0), 0) / (CHECK.length * 10) * 100); }
function viewCheck() {
  const el = $('#view'), prev = S.check;
  let i = 0; const ans = {};
  const intro = () => {
    el.innerHTML = `<div class="pad" style="padding-top:calc(env(safe-area-inset-top) + 28px)">
      <button class="link" data-go="me">← Terug</button>
      <section class="card dark" style="gap:10px"><span class="chip" style="align-self:flex-start">Allergie-check · 2 minuten</span><h1 style="color:#EAF5E1">Hoe allergie-proof leef jij?</h1>
        <div class="sub" style="color:#D4E6D9">${CHECK.length} vragen over je slaapkamer, lucht en vocht, schoonmaak, gewoontes, eten en drinken. Je krijgt een score en de tips die voor jou het meeste verschil maken.</div>
        <button class="btn" id="start" style="background:var(--lime);color:var(--ink)">${prev ? 'Opnieuw doen' : 'Start de check'}</button></section>
      ${prev ? result(prev, true) : ''}
      <p class="small">De tips komen uit algemene adviezen voor mensen met hooikoorts en huisstofmijtallergie. Geen medisch advies.</p></div>`;
    $('#start').onclick = () => { i = 0; ask(); };
  };
  const ask = () => {
    const q = CHECK[i];
    el.innerHTML = `<div class="ob" style="min-height:auto;padding-bottom:110px">
      <div class="dots">${CHECK.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="small">${esc(q.cat)} · vraag ${i + 1} van ${CHECK.length}</div>
      <h1 style="font-size:24px">${esc(q.text)}</h1>
      <div style="display:flex;flex-direction:column;gap:8px">${q.opts.map(([l, p], k) => `<button class="press" data-o="${k}" style="min-height:56px;border-radius:18px;border:1.5px solid ${ans[i] !== undefined && q.opts[k][1] === ans[i] && ans['l' + i] === k ? 'var(--ink)' : '#D6D3C8'};background:#fff;text-align:left;padding:0 18px;font-size:15px;font-weight:500">${esc(l)}</button>`).join('')}</div>
      <div class="empty"><b style="color:var(--ink)">Waarom?</b> ${esc(q.why)}</div>
      ${i > 0 ? '<button class="btn ghost" id="qb">Vorige vraag</button>' : '<button class="btn ghost" id="qb">Stoppen</button>'}</div>`;
    document.querySelectorAll('[data-o]').forEach((b) => b.onclick = () => { const k = +b.dataset.o; ans[i] = q.opts[k][1]; ans['l' + i] = k; if (i < CHECK.length - 1) { i++; ask(); } else finish(); });
    $('#qb').onclick = () => { if (i > 0) { i--; ask(); } else intro(); };
    window.scrollTo(0, 0);
  };
  const finish = () => {
    const pts = CHECK.map((_, k) => ans[k] ?? 0);
    S.check = { at: new Date().toISOString(), pts, labels: CHECK.map((q, k) => q.opts[ans['l' + k]] ? q.opts[ans['l' + k]][0] : ''), score: checkScore(pts), prev: prev ? prev.score : null };
    save();
    el.innerHTML = `<div class="pad" style="padding-top:calc(env(safe-area-inset-top) + 28px)"><button class="link" data-go="me">← Terug naar Ik</button>${result(S.check, false)}<button class="btn light" id="again">Check opnieuw doen</button></div>`;
    $('#again').onclick = () => { i = 0; ask(); };
    window.scrollTo(0, 0);
  };
  intro();
}
function result(c, compact) {
  const sc = c.score, w = sc >= 80 ? 'Top, je bent goed bezig' : sc >= 60 ? 'Al aardig op weg' : sc >= 40 ? 'Er valt nog veel te winnen' : 'Hier is veel winst te halen';
  const cats = [...new Set(CHECK.map((q) => q.cat))].map((cat) => { const idx = CHECK.map((q, k) => q.cat === cat ? k : -1).filter((k) => k >= 0); return { cat, pct: Math.round(idx.reduce((s, k) => s + (c.pts[k] || 0), 0) / (idx.length * 10) * 100) }; });
  const tips = CHECK.map((q, k) => ({ q, lost: 10 - (c.pts[k] || 0) })).filter((x) => x.lost > 0).sort((a, b) => b.lost - a.lost);
  const good = CHECK.filter((q, k) => (c.pts[k] || 0) >= 10);
  const date = new Date(c.at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' });
  return `<section class="card"><div class="between"><h2>${compact ? 'Je laatste check · ' + esc(date) : 'Jouw score'}</h2>${c.prev != null && !compact ? `<span class="small">${c.score >= c.prev ? '+' : ''}${c.score - c.prev} t.o.v. vorige keer</span>` : ''}</div>
    <div class="row" style="align-items:baseline"><span style="font-size:64px;font-weight:300;line-height:1">${sc}</span><span class="small">/ 100</span></div>
    <div class="bar"><i style="width:${sc}%;background:linear-gradient(90deg,var(--lime),var(--forest))"></i></div>
    <b style="font-size:15px">${w}</b>
    <div class="list">${cats.map((x) => `<div><div class="between small"><span style="color:var(--ink);font-weight:600">${esc(x.cat)}</span><span>${x.pct}%</span></div><div class="bar"><i style="width:${x.pct}%;background:${x.pct >= 80 ? '#7FB24A' : x.pct >= 50 ? 'var(--mid)' : 'var(--hi)'}"></i></div></div>`).join('')}</div></section>
    ${tips.length ? `<section class="card"><h2>${compact ? 'Nog te doen' : 'Hier win je het meest'}</h2>${tips.slice(0, compact ? 3 : 6).map((t, n) => `<div class="row" style="align-items:flex-start"><span style="width:26px;height:26px;border-radius:13px;background:var(--leaf);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex:none">${n + 1}</span><div><div style="font-size:14px;font-weight:600">${esc(t.q.tip)}</div><div class="small">${esc(t.q.why)}</div></div></div>`).join('')}</section>` : ''}
    ${good.length && !compact ? `<section class="card"><h2>Dit doe je al goed</h2>${good.map((q) => `<div class="small" style="color:var(--ink)">✓ ${esc(q.tip)}</div>`).join('')}</section>` : ''}`;
}

/* ---------- Kalender ---------- */
function viewCalendar() {
  const p = S.profile, m = new Date().getMonth(), mine = CAL.filter((c) => c[1] && (p.allergens || []).includes(c[1])), rest = CAL.filter((c) => !mine.includes(c));
  const row = (c) => `<span class="n">${esc(c[0])}</span>${c[2].map((v) => `<span class="c" style="background:${CALC[v]}"></span>`).join('')}`;
  const nxt = nextSeason();
  $('#view').innerHTML = `<div class="pad" style="padding-top:calc(env(safe-area-inset-top) + 28px)">
    <div><div class="sub">Gemiddelden voor Nederland</div><h1>Allergiekalender</h1></div>
    <section class="card dark"><div class="small" style="color:#A9C3B4">Wat komt eraan voor jou</div><h2 style="font-size:20px">${esc(nxt || 'Kies je allergieën in je profiel')}</h2></section>
    <section class="card" style="padding:14px 12px 10px"><div class="calwrap" id="calwrap">
      <div class="cal" style="padding:0 4px"><span></span>${MONTHS.map((l, i) => `<span class="m ${i === m ? 'now' : ''}">${l[0].toUpperCase()}</span>`).join('')}</div>
      ${mine.length ? `<div class="small" style="font-weight:600;color:#2F5A3E;margin:8px 4px 2px">Jouw allergieën</div>${mine.map((c) => `<div class="cal mineblock">${row(c)}</div>`).join('')}` : ''}
      <div class="small" style="font-weight:600;margin:10px 4px 2px">${mine.length ? 'Overige' : 'Alle allergenen'}</div>
      ${rest.map((c) => `<div class="cal" style="padding:0 4px">${row(c)}</div>`).join('')}
      <div class="calnow" id="calnow"></div></div>
      <div class="legend" style="padding-top:10px"><span><i style="background:${CALC[1]}"></i>Laag</span><span><i style="background:${CALC[2]}"></i>Matig</span><span><i style="background:${CALC[3]}"></i>Piek</span><span><i style="border:1.5px dashed rgba(15,42,32,.45)"></i>Nu</span></div></section>
    <p class="small">Het echte begin verschilt per jaar met het weer. Op Vandaag zie je de actuele verwachting.</p></div>`;
  const place = () => { const w = $('#calwrap'), cell = w && w.querySelectorAll('.m')[m]; if (!cell) return; const r = cell.getBoundingClientRect(), R = w.getBoundingClientRect(); const n = $('#calnow'); n.style.left = (r.left - R.left - 3) + 'px'; n.style.width = (r.width + 6) + 'px'; };
  place(); new ResizeObserver(place).observe($('#calwrap'));
}

/* ---------- Kaart ---------- */
let mapLayer = 'you', mapStep = 0, mapPlace = null, mapCells = null;
function viewMap() {
  const p = S.profile; mapPlace = mapPlace || p.place;
  const steps = [['Nu', 0], ['Vanavond', 'eve'], ['Morgen', 'tom'], ['Overmorgen', 'day2']];
  $('#view').innerHTML = `<div class="mapbox"><div id="map"></div>
    <div class="mapbar"><input class="field" id="mq" placeholder="Zoek een plaats, bijv. Terschelling" autocomplete="off" value="">
      <div class="results" id="mres"></div>
      <div class="chips">${[['you', 'Voor jou'], ['air', 'Luchtkwaliteit']].concat(cloudOn() ? [['crowd', 'Meldingen']] : []).map(([k, l]) => `<button data-l="${k}" aria-pressed="${mapLayer === k}">${l}</button>`).join('')}</div></div></div>
    <div class="pad" style="padding-top:14px">
      ${mapLayer === 'crowd' ? '<div class="small" style="font-weight:600;color:var(--ink)">Meldingen van vandaag</div>' : `<div class="chips">${steps.map(([l], i) => `<button data-s="${i}" aria-pressed="${mapStep === i}">${l}</button>`).join('')}</div>`}
      <div class="scale">${[0.2, 2, 4.5, 7, 9].map((v) => `<i style="background:${colorFor(v)}"></i>`).join('')}</div>
      <div class="between small"><span>Geen</span><span>Laag</span><span>Matig</span><span>Hoog</span><span>Zeer hoog</span></div>
      <div class="small" id="minfo">Voorspelling ophalen…</div></div>`;
  if (!window.L) { $('#minfo').textContent = 'De kaart kon niet laden. Controleer je internet.'; return; }
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView([mapPlace.lat, mapPlace.lon], 9);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 14, attribution: '© OpenStreetMap' }).addTo(map);
  L.circleMarker([p.place.lat, p.place.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#0F2A20', fillOpacity: 1 }).addTo(map).bindTooltip('Thuis');
  document.querySelectorAll('[data-l]').forEach((b) => b.onclick = () => { mapLayer = b.dataset.l; viewMap(); });
  document.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => { mapStep = +b.dataset.s; viewMap(); });
  let t; $('#mq').oninput = (e) => { clearTimeout(t); const q = e.target.value.trim(); if (q.length < 2) { $('#mres').innerHTML = ''; return; } t = setTimeout(() => searchPlaces(q, $('#mres'), (pl) => { mapPlace = pl; mapCells = null; viewMap(); }), 300); };
  if (mapLayer === 'crowd') drawCrowd(); else drawGrid();
}
async function drawCrowd() {
  const c = mapPlace;
  try {
    const sb = await cloud(); const { data, error } = await sb.rpc('reports_near', { lat: c.lat, lon: c.lon }); if (error) throw error;
    if (!map) return;
    (data || []).forEach((r) => L.circle([+r.cell_lat, +r.cell_lon], { radius: 2600, stroke: false, fillColor: colorFor(+r.avg_score), fillOpacity: 0.6 }).addTo(map).bindTooltip(r.n + ' meldingen · gemiddeld ' + String(r.avg_score).replace('.', ',')));
    const n = (data || []).reduce((s, r) => s + Number(r.n), 0);
    $('#minfo').textContent = n ? 'Vandaag ' + n + ' meldingen van mensen in de buurt. Een vakje verschijnt pas vanaf 3 melders.' : 'Nog geen buurtmeldingen vandaag. Een vakje verschijnt pas als er minstens 3 mensen in de buurt meldden.';
  } catch (e) { const i = $('#minfo'); if (i) i.textContent = 'Buurtmeldingen konden niet laden.'; }
}
async function drawGrid() {
  const c = mapPlace, N = 7, dLat = 0.2, dLon = 0.3, lats = [], lons = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { lats.push((c.lat + (i - 3) * dLat).toFixed(3)); lons.push((c.lon + (j - 3) * dLon).toFixed(3)); }
  try {
    if (!mapCells || mapCells.key !== c.lat + ',' + c.lon) {
      const d = await getJSON(AQ_URL + '?latitude=' + lats.join(',') + '&longitude=' + lons.join(',') + '&timezone=auto&forecast_days=3&hourly=' + POLLEN.map((a) => a.api).join(',') + ',european_aqi');
      mapCells = { key: c.lat + ',' + c.lon, list: Array.isArray(d) ? d : [d] };
    }
    if (!map) return;
    const M = model(), first = mapCells.list[0], off = first.utc_offset_seconds || 0;
    const base = new Date(Date.now() + off * 1000).toISOString().slice(0, 13), T = first.hourly.time;
    let idx = Math.max(0, T.findIndex((t) => t.slice(0, 13) === base));
    const day0 = T[idx].slice(0, 10), pick = (day, hh) => T.findIndex((t) => t === day + 'T' + hh);
    const days = [...new Set(T.map((t) => t.slice(0, 10)))];
    if (mapStep === 1) idx = Math.max(idx, pick(day0, '19:00')); else if (mapStep === 2 && days[1]) idx = pick(days[1], '13:00'); else if (mapStep === 3 && days[2]) idx = pick(days[2], '13:00');
    mapCells.list.forEach((cell, k) => {
      const lv = {}; POLLEN.forEach((a) => { lv[a.k] = level(cell.hourly[a.api][idx], a.br); });
      const v = mapLayer === 'air' ? clamp((cell.hourly.european_aqi[idx] || 0) / 10, 0, 10) : personal(lv, M.w);
      const la = +lats[k], lo = +lons[k];
      L.rectangle([[la - dLat / 2, lo - dLon / 2], [la + dLat / 2, lo + dLon / 2]], { stroke: false, fillColor: colorFor(v), fillOpacity: 0.42, interactive: false }).addTo(map);
    });
    const certainty = ['hoog', 'hoog', 'middel', 'laag'][mapStep];
    $('#minfo').textContent = (mapLayer === 'air' ? 'Luchtkwaliteit (Europese index)' : 'Verwachte hooikoorts voor jou') + ' · ' + T[idx].slice(8, 10) + '-' + T[idx].slice(5, 7) + ' ' + T[idx].slice(11, 16) + ' · zekerheid ' + certainty + '. Bron: Copernicus CAMS via Open-Meteo, raster ca. 20 km.' + (c !== S.profile.place ? ' Je kijkt naar ' + c.name + '.' : '');
  } catch (e) { const i = $('#minfo'); if (i) i.textContent = 'Kon de kaartdata niet ophalen. Probeer het later opnieuw.'; }
}

/* ---------- Plaats zoeken ---------- */
async function searchPlaces(q, box, onPick) {
  try {
    const d = await getJSON(GEO_URL + '?name=' + encodeURIComponent(q) + '&count=5&language=nl');
    const r = d.results || [];
    box.innerHTML = r.length ? r.map((x, i) => `<button data-i="${i}">${esc(x.name)} <small>${esc([x.admin1, x.country].filter(Boolean).join(', '))}</small></button>`).join('') : '<div class="small" style="padding:8px">Geen plaats gevonden.</div>';
    box.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => { const x = r[+b.dataset.i]; box.innerHTML = ''; onPick({ name: x.name, lat: +x.latitude.toFixed(3), lon: +x.longitude.toFixed(3) }); });
  } catch (e) { box.innerHTML = '<div class="small" style="padding:8px">Zoeken lukt nu niet.</div>'; }
}

/* ---------- Eerste gebruik ---------- */
function renderOnboarding(step) {
  $('#nav').hidden = true; if (map) { map.remove(); map = null; }
  const d = Object.assign({ place: null, allergens: [], unknown: false, tested: false, severity: 'matig', asthma: false, meds: [], checkin: true }, JSON.parse(JSON.stringify(S.profile || {})));
  let st = step;
  const el = $('#view');
  const dots = (i) => `<div class="dots">${[1, 2, 3, 4].map((n) => `<i class="${n <= i ? 'on' : ''}"></i>`).join('')}</div>`;
  const chipBtns = (list, sel, attr) => list.map(([k, l]) => `<button ${attr}="${k}" aria-pressed="${sel(k)}">${esc(l)}</button>`).join('');
  const nav = (ok, label = 'Volgende') => `<div class="grow"></div><button class="btn" id="next" ${ok ? '' : 'disabled'}>${label}</button>${st > 1 || S.profile ? '<button class="btn ghost" id="back">Terug</button>' : ''}`;
  const bind = () => { const n = $('#next'), b = $('#back'); if (b) b.onclick = () => { if (st <= 1 && S.profile) { go('me'); return; } st--; draw(); }; return n; };
  const draw = () => {
    if (st === 0) {
      el.innerHTML = `<div class="ob welcome"><svg class="grass" style="width:100%;height:60%;right:0;opacity:.4" viewBox="0 0 210 190" preserveAspectRatio="none" aria-hidden="true">${[10, 35, 60, 85, 110, 135, 160, 185, 205].map((x, i) => `<path style="animation-delay:-${i * 0.5}s" d="M${x} 190 Q${x + (i % 2 ? 12 : -8)} ${100 - i * 4} ${x + (i % 2 ? 4 : 14)} ${30 + (i % 3) * 20}"/>`).join('')}</svg>
        <div style="position:relative;display:flex;flex-direction:column;gap:14px"><span class="chip" style="align-self:flex-start">Hayzy</span><h1 style="font-size:34px;font-weight:600">Weet elke ochtend hoe jíj je vandaag gaat voelen.</h1>
        <p class="sub" style="color:#A9C3B4;font-size:15px">Een voorspelling op basis van echte pollen- en luchtdata, die met elke melding beter bij jou past.</p>
        <p class="small" style="color:#A9C3B4">Geen account, geen reclame. Je gegevens blijven op dit apparaat.</p>
        <button class="btn" id="next" style="background:var(--lime);color:var(--ink)">Beginnen</button></div></div>`;
      $('#next').onclick = () => { st = 1; draw(); }; return;
    }
    if (st === 1) {
      el.innerHTML = `<div class="ob">${dots(1)}<h1>Waar woon je?</h1><p class="sub">Dan voorspellen we voor jouw buurt. Op reis kun je op de kaart een andere plek kiezen.</p>
        <input class="field" id="q" placeholder="Plaatsnaam" autocomplete="off" value="${esc(d.place ? d.place.name : '')}"><div class="results" id="res"></div>
        <button class="btn light" id="geo">Gebruik mijn huidige locatie</button><div class="small" id="gmsg"></div>
        ${d.place ? `<div class="chip" style="background:var(--leaf);color:var(--ink);align-self:flex-start">✓ ${esc(d.place.name)}</div>` : ''}${nav(!!d.place)}</div>`;
      let t; $('#q').oninput = (e) => { clearTimeout(t); const q = e.target.value.trim(); if (q.length < 2) return; t = setTimeout(() => searchPlaces(q, $('#res'), (pl) => { d.place = pl; draw(); }), 300); };
      $('#geo').onclick = () => { const m = $('#gmsg'); if (!navigator.geolocation) { m.textContent = 'Locatie is hier niet beschikbaar. Zoek je plaats op naam.'; return; } m.textContent = 'Locatie opvragen…'; navigator.geolocation.getCurrentPosition((pos) => { d.place = { name: 'Mijn locatie', lat: +pos.coords.latitude.toFixed(3), lon: +pos.coords.longitude.toFixed(3) }; draw(); }, () => { m.textContent = 'Geen toegang tot je locatie. Zoek je plaats op naam.'; }, { timeout: 10000 }); };
      const n = bind(); n.onclick = () => { st = 2; draw(); }; return;
    }
    if (st === 2) {
      el.innerHTML = `<div class="ob">${dots(2)}<h1>Waar ben je allergisch voor?</h1><p class="sub">Kies alles wat je weet. Twijfel je? Kies "Weet ik niet", dan leert Hayzy het van je meldingen.</p>
        <div class="chips">${chipBtns(POLLEN.map((a) => [a.k, a.name]).concat(OTHER.map((a) => [a.k, a.name])), (k) => d.allergens.includes(k), 'data-a')}<button data-unk aria-pressed="${d.unknown}">Weet ik niet</button></div>
        <label class="row" style="background:#fff;border-radius:16px;padding:14px 16px;font-size:14px"><input type="checkbox" id="tested" ${d.tested ? 'checked' : ''} style="width:22px;height:22px;accent-color:#1E4D3A"> Getest door een arts</label>
        <p class="small">Huisstofmijt, schimmels en huisdieren voorspellen we niet per dag, maar ze tellen mee in je kalender en tips.</p>${nav(d.unknown || d.allergens.length)}</div>`;
      document.querySelectorAll('[data-a]').forEach((b) => b.onclick = () => { const k = b.dataset.a; d.unknown = false; d.allergens = d.allergens.includes(k) ? d.allergens.filter((x) => x !== k) : d.allergens.concat(k); draw(); });
      $('[data-unk]').onclick = () => { d.unknown = !d.unknown; if (d.unknown) d.allergens = []; draw(); };
      $('#tested').onchange = (e) => { d.tested = e.target.checked; };
      const n = bind(); n.onclick = () => { st = 3; draw(); }; return;
    }
    if (st === 3) {
      el.innerHTML = `<div class="ob">${dots(3)}<h1>Hoeveel last heb je meestal?</h1>
        <div class="chips">${chipBtns([['licht', 'Licht'], ['matig', 'Matig'], ['heftig', 'Heftig']], (k) => d.severity === k, 'data-sv')}</div>
        <label class="row" style="background:#fff;border-radius:16px;padding:14px 16px;font-size:14px"><input type="checkbox" id="asth" ${d.asthma ? 'checked' : ''} style="width:22px;height:22px;accent-color:#1E4D3A"> Ik heb astma <span class="small">(extra waarschuwing bij onweer)</span></label>
        <h2>Wat gebruik je ertegen?</h2><div class="chips">${chipBtns(MEDS.map((m) => [m, m]), (k) => d.meds.includes(k), 'data-md')}</div>${nav(true)}</div>`;
      document.querySelectorAll('[data-sv]').forEach((b) => b.onclick = () => { d.severity = b.dataset.sv; draw(); });
      document.querySelectorAll('[data-md]').forEach((b) => b.onclick = () => { const k = b.dataset.md; d.meds = d.meds.includes(k) ? d.meds.filter((x) => x !== k) : d.meds.concat(k); draw(); });
      $('#asth').onchange = (e) => { d.asthma = e.target.checked; };
      const n = bind(); n.onclick = () => { st = 4; draw(); }; return;
    }
    el.innerHTML = `<div class="ob">${dots(4)}<h1>Zullen we je dagelijks vragen hoe het gaat?</h1>
      <p class="sub">Eén tik per dag. Daarmee wordt je voorspelling het snelst echt persoonlijk: Hayzy legt je score naast de pollen van die dag.</p>
      <div class="card"><div class="row"><div style="flex:1"><h2>Dagelijkse check-in</h2><div class="sub">Als je Hayzy opent</div></div><button class="switch" id="ci" role="switch" aria-checked="${d.checkin}" aria-label="Dagelijkse check-in"></button></div></div>
      <p class="small">Een melding op je telefoon op een vast tijdstip komt in de volgende versie, als Hayzy een echte app is.</p>${nav(true, 'Naar mijn voorspelling')}</div>`;
    $('#ci').onclick = () => { d.checkin = !d.checkin; draw(); };
    const n = bind(); n.onclick = () => { const moved = !S.profile || S.profile.place.lat !== d.place.lat || S.profile.place.lon !== d.place.lon; S.profile = d; save(); if (moved) { F = null; mapPlace = null; mapCells = null; } go('today'); if (moved || !F) load(); };
  };
  draw();
}

/* ---------- Start ---------- */
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); return; }
  if (e.target.closest('[data-checkin]')) openCheckin();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (S.profile && h !== view && views[h]) go(h); });
if (S.profile) { go(location.hash.slice(1) || 'today'); load(); if (S.share) syncPending(); } else renderOnboarding(0);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
