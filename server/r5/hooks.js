// Side-effect module: registers Round 5 publish/sweep hooks. Import it once from anything that publishes events or runs the sweeper.
import * as L from '../lifecycle.js';
import './requests.js';   // publish hook: notify +1 users
import './series.js';     // publish hook: holds, series state, run-again priority window
import { sweepSeries } from './series.js';
import { expireRequests } from './requests.js';

if (!L.sweepHooks.some((f) => f.r5)) {
  const fn = (ctx, out) => { out.series = sweepSeries(ctx); out.requests_expired = expireRequests(ctx); };
  fn.r5 = true;
  L.sweepHooks.push(fn);
}
