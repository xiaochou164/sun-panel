const ORIGIN = 'https://sun-panel.obsidian-universal-sync-staging.workers.dev'

function targetUrl(request: Request): URL {
  const incoming = new URL(request.url)
  return new URL(`${incoming.pathname}${incoming.search}`, ORIGIN)
}

export default {
  async fetch(request: Request): Promise<Response> {
    const incoming = new URL(request.url)
    const headers = new Headers(request.headers)
    headers.set('X-Forwarded-Host', incoming.host)
    headers.set('X-Forwarded-Proto', incoming.protocol.replace(':', ''))
    headers.set('Origin', ORIGIN)
    headers.delete('Host')

    const upstream = new Request(targetUrl(request), {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
    })
    return fetch(upstream, { cf: { cacheTtl: 0, cacheEverything: false } })
  },
}
