// Pluggable LLM provider interface for smart-paste import. OFF by default: nothing is registered and LLM_PROVIDER is unset.
//   interface LlmProvider { name: string; parseAnnouncement({ text, nowIso, categories }): Promise<{ draft: object, confidence?: object }> }
// To enable: registerLlmProvider('myllm', impl) at boot and set LLM_PROVIDER=myllm. The route re-applies the no-guess + masking rules
// to whatever the provider returns (price and min seats are only accepted if the digits literally appear in the pasted text).
const registry = new Map();
export const registerLlmProvider = (name, impl) => { registry.set(String(name), impl); };
export const unregisterLlmProvider = (name) => { registry.delete(String(name)); };
export function getLlmProvider(env = process.env) {
  const n = env.LLM_PROVIDER;
  return n && registry.has(n) ? registry.get(n) : null;
}
