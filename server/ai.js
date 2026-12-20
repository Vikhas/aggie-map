// Small helper for Fireworks Nexus (model "auto"), shared by the campus-life features.
// The key comes from FIREWORKS_API_KEY or `nexus key export` and never leaves the server.
import { execFile } from 'node:child_process';

let savedKey = null;
async function getKey(env) {
  if (env.FIREWORKS_API_KEY) return env.FIREWORKS_API_KEY;
  if (savedKey) return savedKey;
  savedKey = await new Promise((resolve) => {
    execFile('nexus', ['key', 'export'], { timeout: 5000 }, (err, stdout) => resolve(err ? null : stdout.trim() || null));
  });
  return savedKey;
}

let calls = [];
const MAX_PER_MIN = 40;

/** Chat completion. json=true asks for one JSON object back and parses it. Returns { content|json, model, ms }. */
export async function nexus(env, messages, { json = false, maxTokens = 700, temperature = 0.2, tools, timeout = 15000 } = {}) {
  calls = calls.filter((t) => Date.now() - t < 60_000);
  if (calls.length >= MAX_PER_MIN) throw new Error('too many AI requests this minute');
  calls.push(Date.now());
  const key = await getKey(env);
  if (!key) throw new Error('no Nexus key');
  const base = env.FIREWORKS_BASE_URL || 'https://api.fireworks.ai/inference/v1';
  const body = { model: env.NEXUS_MODEL || 'auto', max_tokens: maxTokens, temperature, messages };
  if (json) body.response_format = { type: 'json_object' };
  if (tools) body.tools = tools;
  const t0 = performance.now();
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST', signal: AbortSignal.timeout(timeout), body: JSON.stringify(body),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'User-Agent': 'aggie-map/0.1' },
  });
  if (!res.ok) {
    if (res.status === 401) savedKey = null;
    throw new Error(`Nexus answered ${res.status}`);
  }
  const data = await res.json();
  const msg = data.choices?.[0]?.message || {};
  const out = { message: msg, content: msg.content || '', model: data.model || 'unknown', ms: Math.round(performance.now() - t0) };
  if (json) {
    const c = out.content;
    out.json = JSON.parse(c.slice(c.indexOf('{'), c.lastIndexOf('}') + 1));
  }
  return out;
}
