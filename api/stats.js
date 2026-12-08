// Conquistas do Sala Club: visualizações e seguidores reais, somando as redes.
// A resposta fica no cache da Vercel por 24h, então os números atualizam uma vez por dia.
//
// Visualizações = YouTube (longos + shorts) + Instagram (reels e posts) + TikTok + plays dos sets do Sala no SoundCloud
// Seguidores    = YouTube (inscritos) + Instagram + TikTok   (o SoundCloud é a conta do Totsik, não do Sala)
//
// Variáveis de ambiente (Vercel → Settings → Environment Variables). Fonte sem variável fica de fora.
//   YT_API_KEY                              YouTube Data API v3
//   IG_USER_ID, IG_TOKEN                    Instagram Graph API (conta profissional @salaclub_, token de página que não expira)
//   TT_CLIENT_KEY, TT_CLIENT_SECRET, TT_REFRESH_TOKEN   TikTok Display API (refresh token vale 365 dias)
// Opcionais: YT_HANDLE (padrão @Sala_Club), GRAPH_VERSION (padrão v23.0)

const SC_SETS = require('./_sc-sets.json'); // gerado pelo build-sala.js

const T = 8000; // tempo máximo por chamada

async function get(url, opts = {}) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(T) });
  if (!r.ok) throw new Error(`${r.status} ${url.split('?')[0]}`);
  return opts.text ? r.text() : r.json();
}

async function youtube() {
  const key = process.env.YT_API_KEY; if (!key) return null;
  const handle = process.env.YT_HANDLE || '@Sala_Club';
  const j = await get(`https://www.googleapis.com/youtube/v3/channels?part=statistics&forHandle=${encodeURIComponent(handle)}&key=${key}`);
  const s = j.items && j.items[0] && j.items[0].statistics; if (!s) throw new Error('canal não encontrado');
  return { views: +s.viewCount, followers: +s.subscriberCount };
}

async function instagram() {
  const id = process.env.IG_USER_ID, tok = process.env.IG_TOKEN; if (!id || !tok) return null;
  const g = `https://graph.facebook.com/${process.env.GRAPH_VERSION || 'v23.0'}`;
  const user = await get(`${g}/${id}?fields=followers_count&access_token=${tok}`);
  let views = 0, url = `${g}/${id}/media?fields=id,insights.metric(views)&limit=50&access_token=${tok}`;
  for (let i = 0; url && i < 40; i++) {
    const p = await get(url);
    for (const m of p.data || []) {
      const v = m.insights && m.insights.data && m.insights.data[0];
      if (v) views += +(v.values ? v.values[0].value : v.total_value && v.total_value.value) || 0;
    }
    url = p.paging && p.paging.next;
  }
  return { views, followers: +user.followers_count };
}

async function tiktok() {
  const ck = process.env.TT_CLIENT_KEY, cs = process.env.TT_CLIENT_SECRET, rt = process.env.TT_REFRESH_TOKEN;
  if (!ck || !cs || !rt) return null;
  const tk = await get('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: ck, client_secret: cs, grant_type: 'refresh_token', refresh_token: rt }),
  });
  const auth = { Authorization: `Bearer ${tk.access_token}` };
  const u = await get('https://open.tiktokapis.com/v2/user/info/?fields=follower_count', { headers: auth });
  let views = 0, cursor, more = true;
  for (let i = 0; more && i < 40; i++) {
    const p = await get('https://open.tiktokapis.com/v2/video/list/?fields=id,view_count', {
      method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(cursor ? { max_count: 20, cursor } : { max_count: 20 }),
    });
    for (const v of p.data.videos || []) views += +v.view_count || 0;
    more = p.data.has_more; cursor = p.data.cursor;
  }
  return { views, followers: +u.data.user.follower_count };
}

// Plays de cada set na página pública do SoundCloud (soma só os sets do Sala).
async function soundcloud() {
  const plays = await Promise.all(SC_SETS.map(async slug => {
    const html = await get(`https://soundcloud.com/totsik/${slug}`, { text: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
    const m = html.match(/window\.__sc_hydration\s*=\s*(\[.*?\]);<\/script>/s);
    if (!m) throw new Error(`sem dados: ${slug}`);
    const sound = JSON.parse(m[1]).find(h => h.hydratable === 'sound');
    if (!sound || !sound.data.permalink_url.endsWith(`/${slug}`)) throw new Error(`set não achado: ${slug}`);
    return +sound.data.playback_count || 0;
  }));
  return { views: plays.reduce((a, b) => a + b, 0), followers: null };
}

async function stats() {
  const fontes = { youtube, instagram, tiktok, soundcloud };
  const nomes = Object.keys(fontes);
  const res = await Promise.allSettled(nomes.map(n => fontes[n]()));
  const out = { views: 0, followers: 0, fontes: {}, atualizado: new Date().toISOString() };
  res.forEach((r, i) => {
    const n = nomes[i];
    if (r.status === 'rejected') { out.fontes[n] = { erro: String(r.reason && r.reason.message || r.reason) }; return; }
    if (!r.value) { out.fontes[n] = { desligada: true }; return; }
    out.fontes[n] = r.value;
    out.views += r.value.views || 0;
    out.followers += r.value.followers || 0;
  });
  return out;
}

module.exports = async (req, res) => {
  const out = await stats();
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400, stale-while-revalidate=86400');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).send(JSON.stringify(out));
};
module.exports.stats = stats;
