import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
function port() {
  try {
    const t = fs.readFileSync(path.resolve(here, '../server/READY'), 'utf8');
    const m = t.match(/localhost:(\d{2,5})/) || t.match(/port\D{0,5}(\d{2,5})/i) || t.match(/(\d{4,5})/);
    if (m) return m[1];
  } catch {}
  return process.env.API_PORT || '3000';
}
export default defineConfig({
  plugins: [react()],
  server: { host: true, port: 5173, proxy: { '/api': `http://localhost:${port()}` } },
  build: { outDir: 'dist', emptyOutDir: true },
});
