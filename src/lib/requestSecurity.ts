/**
 * HTTP request security helpers: Origin/Referer validation and bounded body reading.
 */

const DEFAULT_ALLOWED_ORIGINS = [
  'https://pablomgdev.xyz',
  'https://www.pablomgdev.xyz',
  'https://pablomgdev.me',
  'https://www.pablomgdev.me',
] as const

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

export interface OriginCheckOptions {
  allowedOrigins?: readonly string[]
  envAllowedOrigins?: string | undefined
  allowLocalhost?: boolean
}

function parseUrlOrigin(rawValue: string | null): URL | null {
  if (!rawValue) {
    return null
  }

  try {
    return new URL(rawValue.trim())
  } catch {
    return null
  }
}

function parseEnvAllowedOrigins(rawEnv: string | undefined): string[] {
  if (!rawEnv) {
    return []
  }

  return rawEnv
    .split(',')
    .map(entry => parseUrlOrigin(entry)?.origin ?? null)
    .filter((origin): origin is string => origin !== null)
}

function isLocalhostOrigin(url: URL): boolean {
  return (
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    LOCALHOST_HOSTNAMES.has(url.hostname.toLowerCase())
  )
}

/**
 * Validates that the request originates from an allowed site origin
 * using the `Origin` header (or `Referer` as fallback).
 */
export function isAllowedOrigin(request: Request, options: OriginCheckOptions = {}): boolean {
  const baseOrigins = options.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS
  const extraOrigins = parseEnvAllowedOrigins(
    options.envAllowedOrigins ?? process.env.ALLOWED_ORIGINS
  )
  const allowedOrigins = new Set<string>([...baseOrigins, ...extraOrigins])
  const allowLocalhost = options.allowLocalhost ?? false

  const originHeader = request.headers.get('origin')
  const refererHeader = request.headers.get('referer')

  const parsed = parseUrlOrigin(originHeader) ?? parseUrlOrigin(refererHeader)
  if (!parsed) {
    return false
  }

  if (allowedOrigins.has(parsed.origin)) {
    return true
  }

  if (allowLocalhost && isLocalhostOrigin(parsed)) {
    return true
  }

  return false
}

export type ReadBodyResult =
  { ok: true; text: string; byteLength: number } | { ok: false; status: 413; error: string }

/**
 * Reads a request body up to `maxBytes` UTF-8 bytes, aborting early if exceeded.
 */
export async function readRequestTextWithLimit(
  request: Request,
  maxBytes: number
): Promise<ReadBodyResult> {
  const contentLengthHeader = request.headers.get('content-length')
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader)
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return { ok: false, status: 413, error: 'El contenido supera el límite permitido.' }
    }
  }

  if (!request.body) {
    return { ok: true, text: '', byteLength: 0 }
  }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      const value = next.value
      if (!value) {
        continue
      }
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel()
        return { ok: false, status: 413, error: 'El contenido supera el límite permitido.' }
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const combined = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  const text = new TextDecoder('utf-8', { fatal: false }).decode(combined)
  return { ok: true, text, byteLength: totalBytes }
}
