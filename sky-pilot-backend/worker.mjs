// Sky Pilot ranking — Cloudflare Worker with a D1 binding named DB.
// Route: kindwerley.com/api/sky-pilot/scores (GET = top 10, POST = save a run).

const MAX_SCORE = 999950;        // The game shows 6 digits and every score step is a multiple of 50.
const MAX_POSTS = 5;             // Saved runs allowed per connection...
const WINDOW_SECONDS = 10 * 60;  // ...within this window.
const allowedOrigins = new Set(['https://kindwerley.com', 'https://www.kindwerley.com']);

const reply = (data, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
});

// Short-lived, non-reversible key for rate limiting. The salt changes every day,
// so the same connection cannot be linked across days and the IP is never stored.
async function limitKey(request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const bytes = new TextEncoder().encode(`sky-pilot|${day}|${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
}

function validName(name) {
  return typeof name === 'string' && name.trim().length > 0 && name.length <= 24 &&
    !/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/u.test(name);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/sky-pilot/scores') return reply({}, 404);
    if (!['GET', 'POST'].includes(request.method)) return reply({}, 405);
    try {
      const statements = [
        env.DB.prepare('CREATE TABLE IF NOT EXISTS sky_pilot_scores (run TEXT PRIMARY KEY, name TEXT NOT NULL, score INTEGER NOT NULL, created INTEGER DEFAULT (unixepoch()))'),
        env.DB.prepare('CREATE INDEX IF NOT EXISTS sky_pilot_order ON sky_pilot_scores(score DESC,created,run)')
      ];

      if (request.method === 'POST') {
        const origin = request.headers.get('Origin');
        if (origin !== url.origin || !allowedOrigins.has(origin)) return reply({}, 403);
        if (!request.headers.get('Content-Type')?.startsWith('application/json')) return reply({}, 415);
        const raw = await request.text();
        if (raw.length > 512) return reply({}, 413);
        let data;
        try { data = JSON.parse(raw); } catch { return reply({}, 400); }
        const { run, name, score } = data ?? {};
        if (typeof run !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(run) ||
          !validName(name) ||
          !Number.isSafeInteger(score) || score < 0 || score > MAX_SCORE || score % 50 !== 0) return reply({}, 400);

        // Rate limit: at most MAX_POSTS saved runs per connection every WINDOW_SECONDS.
        const key = await limitKey(request);
        await env.DB.batch([
          env.DB.prepare('CREATE TABLE IF NOT EXISTS sky_pilot_posts (key TEXT NOT NULL, at INTEGER NOT NULL)'),
          env.DB.prepare('CREATE INDEX IF NOT EXISTS sky_pilot_posts_key ON sky_pilot_posts(key, at)'),
          env.DB.prepare('DELETE FROM sky_pilot_posts WHERE at < unixepoch() - 86400')
        ]);
        const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM sky_pilot_posts WHERE key = ? AND at > unixepoch() - ?')
          .bind(key, WINDOW_SECONDS).first();
        if ((recent?.n ?? 0) >= MAX_POSTS) return reply({ error: 'Demasiados intentos. Probá más tarde.' }, 429);

        statements.push(
          env.DB.prepare('INSERT INTO sky_pilot_posts(key, at) VALUES(?, unixepoch())').bind(key),
          env.DB.prepare('INSERT INTO sky_pilot_scores(run,name,score) VALUES(?,?,?) ON CONFLICT(run) DO NOTHING').bind(run, name.trim(), score)
        );
      }

      statements.push(env.DB.prepare('SELECT name, score FROM sky_pilot_scores ORDER BY score DESC,created,run LIMIT 10'));
      const results = await env.DB.batch(statements);
      return reply({ scores: results.at(-1).results });
    } catch {
      return reply({ error: 'Ranking no disponible' }, 503);
    }
  }
};
