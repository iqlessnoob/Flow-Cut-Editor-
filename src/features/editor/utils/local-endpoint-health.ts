export type LocalEndpointStatus = 'checking' | 'connected' | 'offline'

/**
 * Probe a local AI engine HTTP endpoint (Kokoro 80MB or Transcriber.Ai 40MB)
 * to determine whether it is reachable (`connected`) or unreachable (`offline`).
 */
export async function checkLocalEndpointHealth(
  endpoint: string,
  timeoutMs = 2000,
): Promise<'connected' | 'offline'> {
  const trimmed = endpoint.trim()
  if (!trimmed) return 'offline'

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return 'offline'
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return 'offline'
  }

  const probeTargets = [`${url.origin}/health`, url.origin]

  for (const target of probeTargets) {
    const controller = new AbortController()
    const timer =
      typeof setTimeout === 'function' ? setTimeout(() => controller.abort(), timeoutMs) : null
    try {
      const response = await fetch(target, {
        method: 'GET',
        signal: controller.signal,
      })
      if (timer !== null) clearTimeout(timer)
      // Any HTTP status (< 500 or 404/405 from a running server) confirms the local server is up.
      if (response.status < 500) {
        return 'connected'
      }
    } catch {
      if (timer !== null) clearTimeout(timer)
      // Try an opaque no-cors ping on the final candidate in case the local server omits CORS on GET /
      if (target === probeTargets[probeTargets.length - 1]) {
        const noCorsController = new AbortController()
        const noCorsTimer =
          typeof setTimeout === 'function'
            ? setTimeout(() => noCorsController.abort(), timeoutMs)
            : null
        try {
          await fetch(target, {
            method: 'GET',
            mode: 'no-cors',
            signal: noCorsController.signal,
          })
          if (noCorsTimer !== null) clearTimeout(noCorsTimer)
          return 'connected'
        } catch {
          if (noCorsTimer !== null) clearTimeout(noCorsTimer)
        }
      }
    }
  }

  return 'offline'
}
