/**
 * Align embedding/chat clients with ProxyAPI-style base URLs (same logic as app/api/chat).
 */
export function normalizeOpenAIBaseURL(baseURL) {
  const normalized = baseURL?.replace(/\/+$/, '');
  if (
    normalized &&
    normalized.includes('api.proxyapi.ru') &&
    normalized.endsWith('/v1') &&
    !normalized.endsWith('/openai/v1')
  ) {
    return normalized.replace(/\/v1$/, '/openai/v1');
  }
  return normalized;
}
