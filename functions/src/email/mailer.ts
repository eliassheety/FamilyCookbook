// Gmail SMTP via nodemailer. Missing secrets → log + skip (never throw).
import nodemailer, { type Transporter } from 'nodemailer';
import { logger } from 'firebase-functions';
import { GMAIL_APP_PASSWORD, GMAIL_USER } from '../lib/config';
import { renderMail, type MailData } from './templates';
import type { Recipient } from '../lib/people';

let transport: Transporter | null = null;
let fromAddr = '';

function getTransport(): Transporter | null {
  if (transport) return transport;
  let user = '';
  let pass = '';
  try {
    user = GMAIL_USER.value();
    pass = GMAIL_APP_PASSWORD.value();
  } catch {
    /* secret not bound to this function */
  }
  // The deploy workflow stores the placeholder "unset" until real values are added.
  if (!user || !pass || user === 'unset' || pass === 'unset') return null;
  fromAddr = user;
  transport = nodemailer.createTransport({ service: 'gmail', auth: { user, pass } });
  return transport;
}

export interface Attachment {
  filename: string;
  content: Buffer;
  contentType: string;
  cid: string;
}

export async function sendMail(to: Recipient, data: MailData, attachments: Attachment[] = []): Promise<boolean> {
  const t = getTransport();
  if (!t) {
    logger.warn('Email skipped: GMAIL_USER / GMAIL_APP_PASSWORD not configured', { kind: data.kind });
    return false;
  }
  const m = renderMail(to.lang, data);
  try {
    await t.sendMail({
      from: { name: 'Familienkochbuch', address: fromAddr },
      to: to.email,
      subject: m.subject,
      text: m.text,
      html: m.html,
      attachments,
    });
    return true;
  } catch (e) {
    logger.error('Email send failed', { kind: data.kind, error: String(e) });
    return false;
  }
}

export async function sendMany(to: Recipient[], data: MailData | ((r: Recipient) => MailData)): Promise<void> {
  await Promise.all(to.map((r) => sendMail(r, typeof data === 'function' ? data(r) : data)));
}
