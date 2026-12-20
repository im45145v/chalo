// Cheap size/shape caps for JSON bodies, applied BEFORE any route logic (and so before regex linting, masking, etc).
import { err } from './util.js';

export const LIMITS = { maxString: 10000, maxTotal: 40000, r5Total: 20000, maxDepth: 8, maxNodes: 2000, maxBodyBytes: 256 * 1024 };
const R5_PATHS = /^\/(host\/events\/(lint|import-text)|host\/series|host\/requests|host\/templates|requests|crews|events\/[^/]+\/(thanks|invite-friend|card)|album|me)(\/|$)/;

/** Walks a parsed JSON value iteratively; returns total characters of strings+keys. Throws 413/400 on violations. */
export function measureJson(v, { maxString = LIMITS.maxString, maxDepth = LIMITS.maxDepth, maxNodes = LIMITS.maxNodes, maxTotal = LIMITS.maxTotal } = {}) {
  let total = 0, nodes = 0;
  const stack = [[v, 1]];
  while (stack.length) {
    const [x, d] = stack.pop();
    if (++nodes > maxNodes) throw err(413, 'TOO_LARGE', 'Too many fields in the request');
    if (typeof x === 'string') { if (x.length > maxString) throw err(413, 'TOO_LARGE', `A text field is too long (max ${maxString} characters)`); total += x.length; }
    else if (x && typeof x === 'object') {
      if (d > maxDepth) throw err(400, 'VALIDATION', 'Request is nested too deeply');
      for (const [k, val] of Array.isArray(x) ? x.map((y, i) => [i, y]) : Object.entries(x)) { total += String(k).length; stack.push([val, d + 1]); }
    }
    if (total > maxTotal) throw err(413, 'TOO_LARGE', `Request text is too large (max ${maxTotal} characters in total)`);
  }
  return total;
}

export function jsonGuard() {
  return (req, _res, next) => {
    try {
      if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
      const p = req.path.startsWith('/api') ? req.path.slice(4) : req.path;
      if (/json/.test(req.headers['content-type'] || '') && Number(req.headers['content-length']) > LIMITS.maxBodyBytes) throw err(413, 'TOO_LARGE', 'Body too large');
      if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) measureJson(req.body, { maxTotal: R5_PATHS.test(p) ? LIMITS.r5Total : LIMITS.maxTotal });
      next();
    } catch (e) { next(e); }
  };
}
