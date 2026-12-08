import { Resend } from 'resend'
import {
  buildInboundNotificationEmail,
  isAllowedInboundRecipient,
} from '../src/lib/inboundEmail.js'
import { readRequestTextWithLimit } from '../src/lib/requestSecurity.js'

const MAX_INBOUND_WEBHOOK_BYTES = 64 * 1024

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
}

interface SvixHeaders {
  id: string
  timestamp: string
  signature: string
}

interface InboundEnv {
  apiKey: string
  webhookSecret: string
  toEmail: string
  fromEmail: string
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

function readEnv(value: string | undefined): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return null
  }
  return value.trim()
}

function getInboundEnv(): InboundEnv | null {
  const apiKey = readEnv(process.env.RESEND_API_KEY)
  const webhookSecret = readEnv(process.env.RESEND_WEBHOOK_SECRET)
  const toEmail = readEnv(process.env.CONTACT_TO_EMAIL)
  const fromEmail = readEnv(process.env.CONTACT_FROM_EMAIL)

  if (!apiKey || !webhookSecret || !toEmail || !fromEmail) {
    return null
  }

  return { apiKey, webhookSecret, toEmail, fromEmail }
}

function readSvixHeaders(headers: Headers): SvixHeaders | null {
  const id = readEnv(headers.get('svix-id') ?? undefined)
  const timestamp = readEnv(headers.get('svix-timestamp') ?? undefined)
  const signature = readEnv(headers.get('svix-signature') ?? undefined)

  if (!id || !timestamp || !signature) {
    return null
  }

  return { id, timestamp, signature }
}

function logSafeError(scope: string, error: unknown): void {
  if (error instanceof Error) {
    console.error(`[resend-inbound] ${scope}`, {
      name: error.name,
      message: error.message,
    })
    return
  }

  console.error(`[resend-inbound] ${scope}`)
}

export async function POST(request: Request): Promise<Response> {
  try {
    const env = getInboundEnv()
    if (!env) {
      console.error('[resend-inbound] Faltan variables de entorno requeridas')
      return jsonResponse({ ok: false, error: 'Servicio de recepción no configurado.' }, 503)
    }

    const svixHeaders = readSvixHeaders(request.headers)
    if (!svixHeaders) {
      return jsonResponse({ ok: false, error: 'Faltan cabeceras de firma.' }, 400)
    }

    // Se lee el cuerpo crudo con límite de tamaño para validar la firma Svix sin alteraciones.
    const bodyResult = await readRequestTextWithLimit(request, MAX_INBOUND_WEBHOOK_BYTES)
    if (!bodyResult.ok) {
      return jsonResponse({ ok: false, error: bodyResult.error }, bodyResult.status)
    }

    const resend = new Resend(env.apiKey)

    let event: ReturnType<Resend['webhooks']['verify']>
    try {
      event = resend.webhooks.verify({
        payload: bodyResult.text,
        headers: svixHeaders,
        webhookSecret: env.webhookSecret,
      })
    } catch (error: unknown) {
      logSafeError('Firma de webhook inválida', error)
      return jsonResponse({ ok: false, error: 'Firma de webhook inválida.' }, 400)
    }

    if (event.type !== 'email.received') {
      return jsonResponse({ ok: true, ignored: true }, 200)
    }

    // Los webhooks de Resend son globales para toda la cuenta: ignorar correos dirigidos a otros dominios.
    if (!isAllowedInboundRecipient(event.data, env.fromEmail)) {
      return jsonResponse({ ok: true, ignored: true, reason: 'recipient_mismatch' }, 200)
    }

    const { data: received, error: getError } = await resend.emails.receiving.get(
      event.data.email_id
    )

    if (getError || !received) {
      logSafeError('Error al obtener correo entrante', getError)
      return jsonResponse({ ok: false, error: 'No se pudo obtener el correo entrante.' }, 502)
    }

    // Nunca reenviar HTML externo crudo: enviar notificación limpia en texto plano.
    const notification = buildInboundNotificationEmail(
      {
        from: received.from || event.data.from,
        to: received.to.length > 0 ? received.to : event.data.to,
        subject: received.subject || event.data.subject,
        text: received.text,
      },
      { fromEmail: env.fromEmail, toEmail: env.toEmail }
    )

    const { data, error } = await resend.emails.send(notification)

    if (error) {
      logSafeError('Error al reenviar correo entrante', error)
      return jsonResponse({ ok: false, error: 'No se pudo reenviar el correo.' }, 502)
    }

    return jsonResponse({ ok: true, id: data?.id ?? null }, 200)
  } catch (error: unknown) {
    logSafeError('Error inesperado procesando webhook', error)
    return jsonResponse({ ok: false, error: 'Error interno procesando el webhook.' }, 500)
  }
}

export function GET(): Response {
  return jsonResponse({ ok: false, error: 'Método no permitido.' }, 405)
}

export function PUT(): Response {
  return jsonResponse({ ok: false, error: 'Método no permitido.' }, 405)
}

export function PATCH(): Response {
  return jsonResponse({ ok: false, error: 'Método no permitido.' }, 405)
}

export function DELETE(): Response {
  return jsonResponse({ ok: false, error: 'Método no permitido.' }, 405)
}
