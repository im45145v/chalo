// OTP service. Fails closed in production: no silent 123456.
import crypto from 'node:crypto';
import { maskPhone } from './util.js';

export const isProd = (env = process.env) => env.NODE_ENV === 'production';

/** Pick an OTP mode from env. `static` = one fixed code; `provider` = random per-send code via a registered provider; `disabled` = refuse. */
export function resolveOtp(env = process.env) {
  const prod = isProd(env);
  if (env.OTP_PROVIDER) {
    if (env.OTP_PROVIDER === 'console') return { mode: 'provider', provider: 'console', warnings: prod ? ['OTP_PROVIDER=console prints codes to stdout: pilot use only, plug in a real SMS/WhatsApp provider before launch.'] : [] };
    return { mode: 'disabled', provider: env.OTP_PROVIDER, warnings: [`OTP_PROVIDER=${env.OTP_PROVIDER} has no adapter in this build. OTP login is DISABLED until one is registered.`] };
  }
  if (env.OTP_CODE) return { mode: 'static', code: env.OTP_CODE, warnings: prod ? ['OTP_CODE is a single shared code: anyone who knows it can log in as anyone. Demo/pilot only.'] : [] };
  if (prod) return { mode: 'disabled', provider: null, warnings: ['OTP login is DISABLED: set OTP_PROVIDER (e.g. console) or OTP_CODE. Chalo will not fall back to 123456 in production.'] };
  return { mode: 'static', code: '123456', warnings: [] };
}

export function createOtpService(env = process.env, log = console.log) {
  const cfg = resolveOtp(env), codes = new Map();
  return {
    ...cfg,
    enabled: cfg.mode !== 'disabled',
    staticCode: cfg.mode === 'static' ? cfg.code : null,
    send(phone) {
      if (cfg.mode !== 'provider') return;
      const code = String(crypto.randomInt(100000, 1000000));
      codes.set(phone, { code, exp: Date.now() + 5 * 60000 });
      log(`[otp:console] code for ${maskPhone(phone)} is ${code} (valid 5 min)`);
    },
    verify(phone, otp) {
      if (cfg.mode === 'static') return String(otp) === cfg.code;
      if (cfg.mode !== 'provider') return false;
      const c = codes.get(phone);
      if (!c || c.exp < Date.now() || String(otp) !== c.code) return false;
      codes.delete(phone);
      return true;
    },
  };
}
