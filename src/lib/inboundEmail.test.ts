import { describe, expect, it } from 'vitest'
import {
  buildInboundNotificationEmail,
  extractEmailAddress,
  isAllowedInboundRecipient,
} from './inboundEmail'

describe('extractEmailAddress', () => {
  it('extracts and normalizes plain and display-name addresses', () => {
    expect(extractEmailAddress('contacto@pablomgdev.xyz')).toBe('contacto@pablomgdev.xyz')
    expect(extractEmailAddress('Pablo MG Dev <Contacto@PabloMGDev.xyz>')).toBe(
      'contacto@pablomgdev.xyz'
    )
    expect(extractEmailAddress('invalid-email')).toBeNull()
  })
})

describe('isAllowedInboundRecipient', () => {
  const configuredFrom = 'Pablo MG Dev <contacto@pablomgdev.xyz>'

  it('accepts emails addressed to the project inbox in `to` or `received_for`', () => {
    expect(isAllowedInboundRecipient({ to: ['contacto@pablomgdev.xyz'] }, configuredFrom)).toBe(
      true
    )

    expect(
      isAllowedInboundRecipient(
        {
          to: ['alias@other.example'],
          received_for: ['Contacto@pablomgdev.xyz'],
        },
        configuredFrom
      )
    ).toBe(true)
  })

  it('ignores emails addressed to other domains in the same Resend account', () => {
    expect(
      isAllowedInboundRecipient(
        {
          to: ['contacto@nu-spacio.com'],
          received_for: ['contacto@nu-spacio.com'],
        },
        configuredFrom
      )
    ).toBe(false)
  })
})

describe('buildInboundNotificationEmail', () => {
  const config = {
    fromEmail: 'Pablo MG Dev <contacto@pablomgdev.xyz>',
    toEmail: 'pablomg.developer@gmail.com',
  }

  it('builds a plain-text-only notification with no HTML field', () => {
    const email = buildInboundNotificationEmail(
      {
        from: 'cliente@example.com',
        to: ['contacto@pablomgdev.xyz'],
        subject: 'Consulta por web',
        text: 'Hola Pablo, quiero consultar por un sitio.',
      },
      config
    )

    expect(email.from).toBe(config.fromEmail)
    expect(email.to).toEqual([config.toEmail])
    expect(email.subject).toBe('[Inbound] Consulta por web')
    expect(email.text).toContain('De: cliente@example.com')
    expect(email.text).toContain('Para: contacto@pablomgdev.xyz')
    expect(email.text).toContain('Asunto: Consulta por web')
    expect(email.text).toContain('Hola Pablo, quiero consultar por un sitio.')
    expect('html' in email).toBe(false)
  })

  it('handles missing plain text and truncates oversized bodies safely', () => {
    const noText = buildInboundNotificationEmail(
      {
        from: 'sender@example.com',
        to: ['contacto@pablomgdev.xyz'],
        subject: 'Solo HTML',
        text: null,
      },
      config
    )
    expect(noText.text).toContain('HTML externo omitido por seguridad')

    const longBody = buildInboundNotificationEmail(
      {
        from: 'sender@example.com',
        to: ['contacto@pablomgdev.xyz'],
        subject: 'Largo',
        text: 'x'.repeat(5000),
      },
      config
    )
    expect(longBody.text).toContain('[Mensaje truncado por seguridad]')
    expect(longBody.text.length).toBeLessThan(4300)
  })
})
