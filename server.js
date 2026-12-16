import express from 'express';
import { Innertube, UniversalCache } from 'youtubei.js';
import { Readable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = process.env.PORT || 3000;
const ACCESS_KEY = process.env.ACCESS_KEY || ''; // set this so strangers can't use your server
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.disable('x-powered-by');

// ---------- optional password (HTTP basic auth, any username) ----------
app.use((req, res, next) => {
  if (!ACCESS_KEY) return next();
  const header = req.headers.authorization || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    const pass = Buffer.from(encoded, 'base64').toString().split(':').slice(1).join(':');
    if (pass === ACCESS_KEY) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Detour"');
  res.status(401).send('Password required');
});

// ---------- YouTube session ----------
let ytPromise;
function getYT() {
  if (!ytPromise) {
    ytPromise = Innertube.create({
      cache: new UniversalCache(false),
      generate_session_locally: true,
    }).catch((err) => {
      ytPromise = null; // retry next request
      throw err;
    });
  }
  return ytPromise;
}

const text = (x) => (x && (x.text ?? (typeof x === 'string' ? x : ''))) || '';
const isVideoId = (s) => /^[\w-]{11}$/.test(s);

// ---------- search ----------
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ results: [] });
  try {
    const yt = await getYT();
    const found = await yt.search(q, { type: 'video' });
    const results = (found.results || [])
      .filter((r) => r.type === 'Video' && r.id)
      .map((r) => ({
        id: r.id,
        title: text(r.title),
        channel: r.author?.name || '',
        views: text(r.short_view_count),
        published: text(r.published),
        duration: text(r.duration),
        thumb: `/thumb/${r.id}`,
      }));
    res.json({ results });
  } catch (err) {
    console.error('search failed:', err.message);
    res.status(502).json({ error: 'Search failed. YouTube may have changed something; try updating youtubei.js.' });
  }
});

// ---------- video details ----------
app.get('/api/video/:id', async (req, res) => {
  const { id } = req.params;
  if (!isVideoId(id)) return res.status(400).json({ error: 'Bad video id' });
  try {
    const yt = await getYT();
    const info = await yt.getBasicInfo(id);
    const b = info.basic_info;
    res.json({
      id,
      title: b.title,
      channel: b.author,
      views: b.view_count,
      description: b.short_description || '',
      duration: b.duration,
    });
  } catch (err) {
    console.error('info failed:', err.message);
    res.status(502).json({ error: 'Could not load this video.' });
  }
});

// ---------- stream proxy (supports seeking via Range) ----------
const urlCache = new Map(); // id -> { url, expires }

async function resolveStreamUrl(id) {
  const hit = urlCache.get(id);
  if (hit && hit.expires > Date.now()) return hit.url;

  const yt = await getYT();
  // Different clients return different formats; try a few until one gives a usable URL.
  const clients = ['IOS', 'ANDROID', 'WEB'];
  let lastErr;
  for (const client of clients) {
    try {
      const info = await yt.getBasicInfo(id, { client });
      const format = info.chooseFormat({ type: 'video+audio', quality: 'best' });
      const url = format.url || (await format.decipher(yt.session.player));
      if (url) {
        urlCache.set(id, { url, expires: Date.now() + 20 * 60 * 1000 });
        return url;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('No playable format');
}

app.get('/stream/:id', async (req, res) => {
  const { id } = req.params;
  if (!isVideoId(id)) return res.status(400).end();
  try {
    const url = await resolveStreamUrl(id);
    const headers = {
      'User-Agent': 'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)',
    };
    if (req.headers.range) headers.Range = req.headers.range;

    const upstream = await fetch(url, { headers });
    if (!upstream.ok && upstream.status !== 206) {
      urlCache.delete(id);
      return res.status(502).end();
    }
    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    const body = Readable.fromWeb(upstream.body);
    req.on('close', () => body.destroy());
    body.on('error', () => res.end());
    body.pipe(res);
  } catch (err) {
    console.error('stream failed:', err.message);
    res.status(502).end();
  }
});

// ---------- thumbnails (only ever fetches from i.ytimg.com) ----------
const thumbCache = new Map();
app.get('/thumb/:id', async (req, res) => {
  const { id } = req.params;
  if (!isVideoId(id)) return res.status(400).end();
  try {
    let entry = thumbCache.get(id);
    if (!entry) {
      const upstream = await fetch(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`);
      if (!upstream.ok) return res.status(404).end();
      entry = {
        type: upstream.headers.get('content-type') || 'image/jpeg',
        data: Buffer.from(await upstream.arrayBuffer()),
      };
      if (thumbCache.size > 500) thumbCache.delete(thumbCache.keys().next().value);
      thumbCache.set(id, entry);
    }
    res.set('Content-Type', entry.type);
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(entry.data);
  } catch {
    res.status(502).end();
  }
});

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`Detour running on http://localhost:${PORT}` + (ACCESS_KEY ? ' (password protected)' : ' (NO PASSWORD SET)'));
});
