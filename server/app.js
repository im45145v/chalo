import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildRouter } from './routes.js';
import { ApiError } from './util.js';
import { ogSvg, injectMeta, eventMeta, hostMeta } from './seo.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));

export function createApp(ctx, { distDir } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', buildRouter(ctx));
  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown endpoint' } }));
  const baseOf = (req) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  const visibleEvent = (req) => {
    const ev = ctx.get('SELECT * FROM events WHERE slug=? OR id=?', req.params.slug, req.params.slug);
    if (!ev || ev.status === 'draft') return null;
    if (ev.visibility === 'unlisted' && req.query.t !== ev.share_token) return null;
    return ev;
  };
  app.get('/og/:slug.svg', (req, res) => {
    const ev = req.params.slug === 'host' ? null : visibleEvent(req);
    res.set('Content-Type', 'image/svg+xml; charset=utf-8').set('Cache-Control', 'public, max-age=300').send(ogSvg(ev));
  });
  const dist = distDir || path.resolve(__dir, '../web/dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    const indexHtml = () => fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    const page = (res, meta) => res.set('Content-Type', 'text/html; charset=utf-8').send(meta ? injectMeta(indexHtml(), meta) : indexHtml());
    app.get('/e/:slug', (req, res) => { const ev = visibleEvent(req); page(res, ev ? eventMeta(ctx, ev, baseOf(req), ev.visibility === 'unlisted') : null); });
    app.get('/h/:handle', (req, res) => { const ho = ctx.get('SELECT * FROM hosts WHERE handle=?', req.params.handle); page(res, ho ? hostMeta(ctx, ho, baseOf(req)) : null); });
    app.use(express.static(dist, { index: false }));
    app.use((req, res, next) => (req.method === 'GET' ? page(res, null) : next()));
  }
  app.use((e, _req, res, _next) => {
    if (e instanceof ApiError) return res.status(e.status).json({ error: { code: e.code, message: e.message, ...(e.extra ? { details: e.extra } : {}) } });
    if (e.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Invalid JSON body' } });
    if (e.type === 'entity.too.large') return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Body too large' } });
    console.error(e);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
  });
  return app;
}
