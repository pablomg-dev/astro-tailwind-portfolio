import { describe, expect, it } from 'vitest'
import { isAllowedOrigin, readRequestTextWithLimit } from './requestSecurity'

describe('isAllowedOrigin', () => {
  it('allows the production domains (.xyz and .me) and www subdomains via Origin header', () => {
    const origins = [
      'https://pablomgdev.xyz',
      'https://www.pablomgdev.xyz',
      'https://pablomgdev.me',
      'https://www.pablomgdev.me',
    ]

    for (const origin of origins) {
      const req = new Request('https://pablomgdev.xyz/api/contact', {
        method: 'POST',
        headers: { Origin: origin },
      })
      expect(isAllowedOrigin(req)).toBe(true)
    }
  })

  it('allows additional comma-separated origins from ALLOWED_ORIGINS', () => {
    const previewReq = new Request('https://pablomgdev.xyz/api/contact', {
      method: 'POST',
      headers: { Origin: 'https://preview.pablomgdev.xyz' },
    })

    expect(
      isAllowedOrigin(previewReq, {
        envAllowedOrigins:
          'https://preview.pablomgdev.xyz, invalid-url, https://staging.pablomgdev.me/',
      })
    ).toBe(true)
  })

  it('falls back to Referer when Origin is absent', () => {
    const req = new Request('https://pablomgdev.xyz/api/contact', {
      method: 'POST',
      headers: { Referer: 'https://pablomgdev.xyz/en/#contact' },
    })

    expect(isAllowedOrigin(req)).toBe(true)
  })

  it('rejects requests with no Origin or Referer, or from external origins', () => {
    const missingHeaders = new Request('https://pablomgdev.xyz/api/contact', { method: 'POST' })
    const externalOrigin = new Request('https://pablomgdev.xyz/api/contact', {
      method: 'POST',
      headers: { Origin: 'https://attacker.example' },
    })
    const invalidOrigin = new Request('https://pablomgdev.xyz/api/contact', {
      method: 'POST',
      headers: { Origin: 'not-a-url' },
    })

    expect(isAllowedOrigin(missingHeaders)).toBe(false)
    expect(isAllowedOrigin(externalOrigin)).toBe(false)
    expect(isAllowedOrigin(invalidOrigin)).toBe(false)
  })

  it('allows localhost only when allowLocalhost is true', () => {
    const localhostReq = new Request('http://localhost:4321/api/contact', {
      method: 'POST',
      headers: { Origin: 'http://localhost:4321' },
    })

    expect(isAllowedOrigin(localhostReq, { allowLocalhost: false })).toBe(false)
    expect(isAllowedOrigin(localhostReq, { allowLocalhost: true })).toBe(true)
  })
})

describe('readRequestTextWithLimit', () => {
  it('reads body text within the byte limit', async () => {
    const req = new Request('https://pablomgdev.xyz/api/contact', {
      method: 'POST',
      body: 'name=Ana&message=Hola',
    })

    const result = await readRequestTextWithLimit(req, 1024)
    expect(result).toEqual({
      ok: true,
      text: 'name=Ana&message=Hola',
      byteLength: 21,
    })
  })

  it('rejects requests whose Content-Length exceeds the limit', async () => {
    const req = new Request('https://pablomgdev.xyz/api/contact', {
      method: 'POST',
      headers: { 'Content-Length': '20000' },
      body: 'short',
    })

    const result = await readRequestTextWithLimit(req, 1024)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(413)
    }
  })

  it('rejects streamed bodies that exceed the limit without Content-Length', async () => {
    const oversized = 'a'.repeat(2048)
    const req = new Request('https://pablomgdev.xyz/api/contact', {
      method: 'POST',
      body: oversized,
    })

    const result = await readRequestTextWithLimit(req, 1024)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(413)
    }
  })
})
