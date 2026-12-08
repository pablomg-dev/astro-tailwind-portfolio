/**
 * Helpers for filtering and safely formatting Resend inbound email notifications.
 */

import { sanitizeMultiline, sanitizeText } from './contactForm.js'

const MAX_INBOUND_SUBJECT_LENGTH = 150
const MAX_INBOUND_BODY_LENGTH = 4000

export interface InboundRecipientEvent {
  to?: readonly string[]
  received_for?: readonly string[]
}

export interface InboundNotificationInput {
  from: string
  to: readonly string[]
  subject: string
  text: string | null
}

export interface InboundNotificationEmail {
  from: string
  to: string[]
  subject: string
  text: string
}

/**
 * Extracts a normalized lowercase email address from either `user@domain.com`
 * or `Display Name <user@domain.com>`.
 */
export function extractEmailAddress(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }

  const bracketMatch = /<([^<>]+)>/.exec(trimmed)
  const candidate = (bracketMatch ? bracketMatch[1] : trimmed)?.trim().toLowerCase() ?? ''

  if (!candidate || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) {
    return null
  }

  return candidate
}

/**
 * Returns true only if at least one recipient in `to` or `received_for`
 * matches the configured project email address.
 */
export function isAllowedInboundRecipient(
  eventData: InboundRecipientEvent,
  configuredFromEmail: string
): boolean {
  const expectedEmail = extractEmailAddress(configuredFromEmail)
  if (!expectedEmail) {
    return false
  }

  const candidates = [...(eventData.to ?? []), ...(eventData.received_for ?? [])]
  return candidates.some(recipient => extractEmailAddress(recipient) === expectedEmail)
}

/**
 * Builds a plain-text-only notification email for a received message,
 * stripping control characters and never forwarding raw external HTML.
 */
export function buildInboundNotificationEmail(
  inbound: InboundNotificationInput,
  config: { fromEmail: string; toEmail: string }
): InboundNotificationEmail {
  const safeFrom = sanitizeText(inbound.from) || 'Desconocido'
  const safeTo =
    inbound.to
      .map(addr => sanitizeText(addr))
      .filter(Boolean)
      .join(', ') || 'Desconocido'

  const rawSubject = sanitizeText(inbound.subject) || '(Sin asunto)'
  const safeSubject =
    rawSubject.length > MAX_INBOUND_SUBJECT_LENGTH
      ? `${rawSubject.slice(0, MAX_INBOUND_SUBJECT_LENGTH)}…`
      : rawSubject

  const cleanedBody = inbound.text ? sanitizeMultiline(inbound.text) : ''
  let safeBody: string
  if (!cleanedBody) {
    safeBody = '[Sin contenido en texto plano — HTML externo omitido por seguridad]'
  } else if (cleanedBody.length > MAX_INBOUND_BODY_LENGTH) {
    safeBody = `${cleanedBody.slice(0, MAX_INBOUND_BODY_LENGTH)}\n\n[Mensaje truncado por seguridad]`
  } else {
    safeBody = cleanedBody
  }

  const text = [
    'Nuevo correo recibido en tu casilla del portfolio.',
    '',
    `De: ${safeFrom}`,
    `Para: ${safeTo}`,
    `Asunto: ${safeSubject}`,
    '',
    'Contenido (solo texto plano):',
    '---',
    safeBody,
  ].join('\n')

  return {
    from: config.fromEmail,
    to: [config.toEmail],
    subject: `[Inbound] ${safeSubject}`,
    text,
  }
}
