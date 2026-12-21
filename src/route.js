// Is an endpoint the vendor's own API? Exact hosts only. Everything else is "other": relays, and also Azure /
// Bedrock / Vertex, which serve the same weights on another stack. Used by community submissions (only the one word
// leaves the machine, never the host) and by the hints of `ccfp baseline check` and the run history.
const OFFICIAL_HOSTS = new Set([
  'api.openai.com', 'api.anthropic.com', 'generativelanguage.googleapis.com', 'api.deepseek.com', 'api.x.ai',
  'dashscope.aliyuncs.com', 'dashscope-intl.aliyuncs.com', 'api.moonshot.cn', 'api.moonshot.ai', 'open.bigmodel.cn',
  'api.z.ai', 'api.minimax.io', 'api.minimaxi.com', 'api.mistral.ai'
]);

export function routeOf(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && OFFICIAL_HOSTS.has(u.hostname) ? 'official' : 'other';
  } catch {
    return 'other';
  }
}
