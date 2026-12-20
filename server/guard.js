// Limits for the routes that call Fireworks Nexus, so one visitor can't use up the shared quota or the
// owner's credits: a per-visitor rate (per minute and per day) and an overall daily cap.
// Behind Cloudflare Tunnel the visitor's address arrives in the CF-Connecting-IP header.

const AI_ROUTES = new Set(['/api/plan', '/api/life/foryou', '/api/life/week', '/api/life/guide', '/api/life/club/draft']);

export function guardPlugin(env) {
  const PER_MIN = Number(env.AI_PER_MIN || 10);
  const PER_DAY = Number(env.AI_PER_DAY || 150);
  const ALL_DAY = Number(env.AI_ALL_DAY || 3000);
  const visitors = new Map(); // ip -> { minute: [times], day, count }
  let day = '', total = 0;

  const handler = (req, res, next) => {
    const path = req.url.split('?')[0];
    if (req.method !== 'POST' || !AI_ROUTES.has(path)) return next();
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) { day = today; total = 0; visitors.clear(); }
    const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown');
    const v = visitors.get(ip) || { minute: [], count: 0 };
    const now = Date.now();
    v.minute = v.minute.filter((t) => now - t < 60_000);
    let error = null;
    if (total >= ALL_DAY) error = 'The AI helper has reached today’s limit for everyone. The map still works; please try again tomorrow.';
    else if (v.count >= PER_DAY) error = 'You’ve reached today’s limit for AI questions. The map and lists still work.';
    else if (v.minute.length >= PER_MIN) error = 'That’s a lot of questions at once. Please wait a minute and try again.';
    if (error) {
      res.statusCode = 429;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Retry-After', '60');
      return res.end(JSON.stringify({ error }));
    }
    v.minute.push(now);
    v.count++;
    total++;
    visitors.set(ip, v);
    next();
  };
  return {
    name: 'ai-guard',
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}
