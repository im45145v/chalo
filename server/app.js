import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildRouter } from './routes.js';
import { ApiError } from './util.js';
import { ogSvg, injectMeta, eventMeta, hostMeta, communityMeta } from './seo.js';
import { securityHeaders, compression, requestLogger, writeRateLimiter, logLine, safePath } from './hardening.js';
import { resolveSession } from './session.js';
import { canView } from './lifecycle.js';
import { jsonGuard } from './jsonguard.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));

export function createApp(ctx, { distDir, log = false, logSink = console.log, rateLimit } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
  app.use(securityHeaders({ prod: ctx.isProd }));
  app.use(compression());
  app.use(requestLogger({ sink: logSink, enabled: log }));
  app.get('/healthz', (_req, res) => { ctx.get('SELECT 1 x'); res.set('Cache-Control', 'no-store').json({ ok: true, uptime_s: Math.round(process.uptime()), db: true }); });
  const staticUploads = express.static(ctx.uploadDir, { maxAge: '1h', immutable: false, index: false, dotfiles: 'ignore', fallthrough: true, etag: true,
    setHeaders: (res) => { res.set('Cache-Control', 'public, max-age=3600'); res.set('X-Content-Type-Options', 'nosniff'); res.set('Content-Security-Policy', "default-src 'none'"); res.set('Cross-Origin-Resource-Policy', 'cross-origin'); } });
  // hidden (moderated) album photos 404 immediately even though the file stays on disk for a possible restore
  const hiddenGuard = (req, res, next) => { const u = '/uploads/' + path.basename(req.path); if (ctx.get('SELECT 1 x FROM album_photos WHERE url=? AND hidden=1', u)) return res.status(404).set('Cache-Control', 'no-store').end(); next(); };
  const noFile = (_req, res) => res.status(404).set('Cache-Control', 'no-store').end();
  app.use('/uploads', hiddenGuard, staticUploads, noFile);
  app.use('/api/uploads', hiddenGuard, staticUploads, noFile);
  // resolve the session first so the rate limiter can bucket per user (valid token) or per IP (missing/invalid token)
  app.use((req, _res, next) => { try { if (req.path.startsWith('/api/')) req.user = resolveSession(ctx, req); } catch (e) { return next(e); } next(); });
  if (rateLimit !== false) app.use(writeRateLimiter(rateLimit || {}));
  app.use(express.json({ limit: '256kb' }));
  app.use('/api', jsonGuard(), buildRouter(ctx));
  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown endpoint' } }));
  const baseOf = (req) => ctx.baseUrl(req);
  const visibleEvent = (req) => {
    const ev = ctx.get('SELECT * FROM events WHERE slug=? OR id=?', req.params.slug, req.params.slug);
    return ev && canView(ctx, ev, null, req.query.t) ? ev : null; // anonymous crawlers: public events or a valid share token only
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
    app.get('/c/:slug', (req, res) => { const c = ctx.get('SELECT * FROM communities WHERE slug=?', req.params.slug); page(res, c ? communityMeta(ctx, c, baseOf(req)) : null); });
    app.get('/s/:token', (_req, res) => { res.set('X-Robots-Tag', 'noindex, nofollow').set('Referrer-Policy', 'no-referrer').set('Cache-Control', 'no-store'); page(res, null); });
    // hashed build assets never change: cache for a year; the html shell and service worker must always revalidate
    app.use(express.static(dist, { index: false, setHeaders: (res, file) => {
      if (/[\\/]assets[\\/]/.test(file)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
      else if (/\.html$|sw\.js$|manifest/.test(file)) res.set('Cache-Control', 'no-cache');
    } }));
    app.use((req, res, next) => (req.method === 'GET' ? page(res, null) : next()));
  }
  app.use((e, _req, res, _next) => {
    if (e instanceof ApiError) return res.status(e.status).json({ error: { code: e.code, message: e.message, ...(e.extra ? { details: e.extra } : {}) } });
    if (e.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Invalid JSON body' } });
    if (e.type === 'entity.too.large') return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Body too large' } });
    logLine(logSink, 'error', { msg: 'unhandled', path: safePath(_req.originalUrl || _req.url), error: String(e?.message || e), stack: String(e?.stack || '').split('\n').slice(0, 4).join(' | ') });
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
  });
  return app;
}
