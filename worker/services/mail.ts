import type { Env } from '../env'

export interface MailMessage {
  to: string
  subject: string
  text: string
}

export interface MailProvider {
  send(message: MailMessage): Promise<void>
}

/**
 * Generic HTTP mail adapter. It keeps the Worker independent from a vendor:
 * configure an HTTPS endpoint that accepts {to, subject, text} and a secret.
 */
export class HttpMailProvider implements MailProvider {
  constructor(private readonly env: Env) {}

  async send(message: MailMessage) {
    if (!this.env.MAIL_PROVIDER_URL || !this.env.MAIL_PROVIDER_TOKEN)
      throw new Error('MAIL_PROVIDER_URL and MAIL_PROVIDER_TOKEN are required')
    const response = await fetch(this.env.MAIL_PROVIDER_URL, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${this.env.MAIL_PROVIDER_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    })
    if (!response.ok)
      throw new Error('mail provider rejected the message')
  }
}

export class FakeMailProvider implements MailProvider {
  readonly messages: MailMessage[] = []
  async send(message: MailMessage) { this.messages.push(message) }
}

export function createMailProvider(env: Env): MailProvider { return new HttpMailProvider(env) }
