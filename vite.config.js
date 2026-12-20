import { defineConfig, loadEnv } from 'vite';
import { unitransPlugin } from './server/unitrans.js';
import { plannerPlugin } from './server/nexus.js';
import { campusLifePlugin } from './server/campuslife.js';
import { guardPlugin } from './server/guard.js';

export default defineConfig(({ mode }) => {
  // FIREWORKS_API_KEY and SWIFTLY_API_KEY (both optional) come from .env or the shell; they stay on the server and are never sent to the browser.
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  // PUBLIC_HOST (e.g. aggiemap.vikhas.com) lets `vite preview` answer on that domain behind Cloudflare Tunnel.
  const hosts = env.PUBLIC_HOST ? env.PUBLIC_HOST.split(',') : [];
  return {
    plugins: [guardPlugin(env), unitransPlugin(env), plannerPlugin(env), campusLifePlugin(env)],
    preview: { allowedHosts: hosts },
  };
});
