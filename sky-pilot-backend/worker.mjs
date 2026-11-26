const reply = (data, status = 200) => Response.json(data, {
  status, headers: {'Cache-Control':'no-store'}
});
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/sky-pilot/scores') return reply({},404);
    if (!['GET','POST'].includes(request.method)) return reply({},405);
    try {
      const statements = [
        env.DB.prepare('CREATE TABLE IF NOT EXISTS sky_pilot_scores (run TEXT PRIMARY KEY, name TEXT NOT NULL, score INTEGER NOT NULL, created INTEGER DEFAULT (unixepoch()))'),
        env.DB.prepare('CREATE INDEX IF NOT EXISTS sky_pilot_order ON sky_pilot_scores(score DESC,created,run)')
      ];
      if (request.method === 'POST') {
        if (request.headers.get('Origin') !== url.origin) return reply({},403);
        if (!request.headers.get('Content-Type')?.startsWith('application/json')) return reply({},415);
        const raw = await request.text();
        if (raw.length > 512) return reply({},413);
        let data;
        try { data=JSON.parse(raw); } catch { return reply({},400); }
        const {run,name,score}=data??{};
        if(typeof run!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(run)||
          typeof name!=='string'||!name.trim()||name.length>24||/[\u0000-\u001f\u007f]/u.test(name)||
          !Number.isSafeInteger(score)||score<0||score>2147483647) return reply({},400);
        statements.push(env.DB.prepare('INSERT INTO sky_pilot_scores(run,name,score) VALUES(?,?,?) ON CONFLICT(run) DO NOTHING').bind(run,name.trim(),score));
      }
      statements.push(env.DB.prepare('SELECT name, score FROM sky_pilot_scores ORDER BY score DESC,created,run LIMIT 10'));
      const results=await env.DB.batch(statements);
      return reply({scores:results.at(-1).results});
    } catch {return reply({error:'Ranking no disponible'},503);}
  }
};
