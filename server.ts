import express from 'express';
import type { Request, Response } from 'express';
import JSZip from 'jszip';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAIL_TM_BASE = 'https://api.mail.tm';
const GUERRILLA_BASE = 'https://api.guerrillamail.com/ajax.php';
const MAILDROP_GRAPHQL = 'https://api.maildrop.cc/graphql';
const TEMPMAIL_LOL_BASE = 'https://api.tempmail.lol/v2';

const GUERRILLA_DOMAINS = [
  'guerrillamailblock.com',
  'sharklasers.com',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'grr.la',
];

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const VALID_ID_RE = /^[a-zA-Z0-9_.:-]{1,120}$/;
const VALID_LOCAL_PART_RE = /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/;
const VALID_DOMAIN_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/;

type ServerProvider = 'mailtm' | 'guerrillamail' | 'maildrop' | 'tempmail_lol';

interface MailTmDomain {
  id: string;
  domain: string;
  isActive: boolean;
  isPrivate: boolean;
}

let cachedMailTmDomains: { list: string[]; fetchedAt: number } | null = null;

function extractMemberList<T>(data: unknown): T[] {
  if (Array.isArray(data)) {
    return data as T[];
  }
  if (data && typeof data === 'object' && 'hydra:member' in data) {
    const members = (data as { 'hydra:member'?: unknown })['hydra:member'];
    if (Array.isArray(members)) {
      return members as T[];
    }
  }
  return [];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseProvider(value: unknown): ServerProvider {
  if (
    value === 'guerrillamail' ||
    value === 'maildrop' ||
    value === 'tempmail_lol' ||
    value === 'mailtm'
  ) {
    return value;
  }
  return 'mailtm';
}

function getBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return null;
  }
  const token = auth.slice(7).trim();
  return token.length >= 2 && token.length < 2048 ? token : null;
}

function sanitizeEmailHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout(
  url: string,
  options: RequestInit = {}
): Promise<{ status: number; ok: boolean; data: unknown }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.headers ?? {}),
      },
    });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }
    return { status: res.status, ok: res.ok, data };
  } finally {
    clearTimeout(timeout);
  }
}

async function getMailTmDomains(): Promise<string[]> {
  if (cachedMailTmDomains && Date.now() - cachedMailTmDomains.fetchedAt < 300_000) {
    return cachedMailTmDomains.list;
  }
  const domainsRes = await fetchJsonWithTimeout(`${MAIL_TM_BASE}/domains?page=1`);
  if (!domainsRes.ok) {
    return [];
  }
  const list = extractMemberList<MailTmDomain>(domainsRes.data)
    .filter((d) => d.isActive && !d.isPrivate)
    .map((d) => d.domain);
  if (list.length > 0) {
    cachedMailTmDomains = { list, fetchedAt: Date.now() };
  }
  return list;
}

async function queryMaildropGraphql(
  query: string,
  variables: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: unknown }> {
  return fetchJsonWithTimeout(MAILDROP_GRAPHQL, {
    method: 'POST',
    body: JSON.stringify({ query, variables }),
  });
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/tempmail/providers', (_req: Request, res: Response) => {
    res.json({
      providers: {
        mailtm: { available: true },
        guerrillamail: { available: true },
        maildrop: { available: true },
        tempmail_lol: { available: Boolean(process.env.TEMPMAIL_LOL_API_KEY?.trim()) },
        cloudflare: { available: true },
      },
    });
  });

  app.get('/api/tempmail/domains', async (req: Request, res: Response) => {
    const provider = parseProvider(req.query.provider);
    try {
      if (provider === 'guerrillamail') {
        res.json({ domains: GUERRILLA_DOMAINS.map((d) => ({ id: d, domain: d })) });
        return;
      }
      if (provider === 'maildrop') {
        res.json({ domains: [{ id: 'maildrop.cc', domain: 'maildrop.cc' }] });
        return;
      }
      if (provider === 'tempmail_lol') {
        res.json({ domains: [] });
        return;
      }

      const list = await getMailTmDomains();
      res.json({ domains: list.map((d) => ({ id: d, domain: d })) });
    } catch {
      res.status(502).json({ error: 'Upstream mail service unavailable.' });
    }
  });

  app.post('/api/tempmail/inbox', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        provider?: unknown;
        prefix?: unknown;
        domain?: unknown;
      };
      const provider = parseProvider(body.provider);

      let customPrefix = '';
      if (typeof body.prefix === 'string' && body.prefix.trim().length > 0) {
        const candidate = body.prefix.trim().toLowerCase();
        if (!VALID_LOCAL_PART_RE.test(candidate)) {
          res.status(400).json({
            error:
              'Alias must be 3-32 characters using lowercase letters, numbers, dots, underscores, or hyphens.',
          });
          return;
        }
        customPrefix = candidate;
      }

      // 1. Guerrilla Mail
      if (provider === 'guerrillamail') {
        const initRes = await fetchJsonWithTimeout(`${GUERRILLA_BASE}?f=get_email_address&lang=en`);
        if (!initRes.ok) {
          res.status(502).json({ error: 'Could not reach Guerrilla Mail.' });
          return;
        }
        let gData = initRes.data as {
          email_addr?: string;
          sid_token?: string;
          email_timestamp?: number;
        };

        if (!gData.sid_token || !gData.email_addr) {
          res.status(502).json({ error: 'Invalid response from Guerrilla Mail.' });
          return;
        }

        if (customPrefix) {
          const setRes = await fetchJsonWithTimeout(
            `${GUERRILLA_BASE}?f=set_email_user&email_user=${encodeURIComponent(customPrefix)}&sid_token=${encodeURIComponent(gData.sid_token)}`
          );
          if (setRes.ok) {
            const setData = setRes.data as {
              email_addr?: string;
              sid_token?: string;
              email_timestamp?: number;
            };
            if (setData.email_addr) {
              gData = setData;
            }
          }
        }

        const local = (gData.email_addr ?? 'user').split('@')[0];
        const chosenDomain =
          typeof body.domain === 'string' && GUERRILLA_DOMAINS.includes(body.domain)
            ? body.domain
            : (gData.email_addr?.split('@')[1] ?? GUERRILLA_DOMAINS[0]);

        res.json({
          id: local,
          provider: 'guerrillamail',
          address: `${local}@${chosenDomain}`,
          token: gData.sid_token,
          createdAt: new Date().toISOString(),
          domains: GUERRILLA_DOMAINS,
        });
        return;
      }

      // 2. Maildrop (GraphQL)
      if (provider === 'maildrop') {
        const mailbox = customPrefix || `relay${crypto.randomBytes(4).toString('hex')}`;
        const pingRes = await queryMaildropGraphql(
          'query ($mailbox: String!) { inbox(mailbox: $mailbox) { id } }',
          { mailbox }
        );
        if (!pingRes.ok) {
          res.status(502).json({ error: 'Could not reach Maildrop GraphQL API.' });
          return;
        }
        res.json({
          id: mailbox,
          provider: 'maildrop',
          address: `${mailbox}@maildrop.cc`,
          token: mailbox,
          createdAt: new Date().toISOString(),
          domains: ['maildrop.cc'],
        });
        return;
      }

      // 3. TempMail.lol (Requires server-side TEMPMAIL_LOL_API_KEY)
      if (provider === 'tempmail_lol') {
        const apiKey = process.env.TEMPMAIL_LOL_API_KEY?.trim();
        if (!apiKey) {
          res.status(400).json({
            error: 'TEMPMAIL_LOL_API_KEY is not configured in server Secrets.',
          });
          return;
        }
        const lolRes = await fetchJsonWithTimeout(`${TEMPMAIL_LOL_BASE}/inbox/create`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(customPrefix ? { prefix: customPrefix } : {}),
        });
        if (!lolRes.ok) {
          const errObj = lolRes.data as { error?: string } | null;
          res.status(lolRes.status).json({
            error: errObj?.error || 'Failed to create TempMail.lol inbox.',
          });
          return;
        }
        const lolData = lolRes.data as { address?: string; token?: string };
        if (!lolData.address || !lolData.token) {
          res.status(502).json({ error: 'Invalid response from TempMail.lol.' });
          return;
        }
        res.json({
          id: lolData.address,
          provider: 'tempmail_lol',
          address: lolData.address,
          token: lolData.token,
          createdAt: new Date().toISOString(),
          domains: [lolData.address.split('@')[1] || 'tempmail.lol'],
        });
        return;
      }

      // 4. Mail.tm (Default)
      const availableDomains = await getMailTmDomains();
      if (availableDomains.length === 0) {
        res.status(503).json({ error: 'No active Mail.tm domains available right now.' });
        return;
      }

      let chosenDomain = availableDomains[0];
      if (typeof body.domain === 'string' && VALID_DOMAIN_RE.test(body.domain)) {
        if (availableDomains.includes(body.domain)) {
          chosenDomain = body.domain;
        }
      }

      const localPart = customPrefix || `relay${crypto.randomBytes(4).toString('hex')}`;
      const address = `${localPart}@${chosenDomain}`;
      const password = crypto.randomBytes(12).toString('hex');

      const createRes = await fetchJsonWithTimeout(`${MAIL_TM_BASE}/accounts`, {
        method: 'POST',
        body: JSON.stringify({ address, password }),
      });

      if (!createRes.ok) {
        const errData = createRes.data as { detail?: string; 'hydra:description'?: string } | null;
        const msg =
          errData?.['hydra:description'] ??
          errData?.detail ??
          'Could not create mailbox (alias may already exist or rate limit reached).';
        res.status(createRes.status === 422 ? 409 : createRes.status).json({ error: msg });
        return;
      }

      const account = createRes.data as { id: string; address: string; createdAt?: string };
      const canonicalAddress = account.address || address;

      await sleep(250);
      let tokenRes = await fetchJsonWithTimeout(`${MAIL_TM_BASE}/token`, {
        method: 'POST',
        body: JSON.stringify({ address: canonicalAddress, password }),
      });

      if (!tokenRes.ok && (tokenRes.status === 401 || tokenRes.status === 429)) {
        await sleep(600);
        tokenRes = await fetchJsonWithTimeout(`${MAIL_TM_BASE}/token`, {
          method: 'POST',
          body: JSON.stringify({ address: canonicalAddress, password }),
        });
      }

      if (!tokenRes.ok) {
        res.status(tokenRes.status).json({ error: 'Mailbox created, but token generation failed.' });
        return;
      }

      const tokenPayload = tokenRes.data as { token: string };

      res.json({
        id: account.id,
        provider: 'mailtm',
        address: canonicalAddress,
        createdAt: account.createdAt ?? new Date().toISOString(),
        token: tokenPayload.token,
        domains: availableDomains,
      });
    } catch {
      res.status(502).json({ error: 'Failed to connect to upstream mail service.' });
    }
  });

  app.get('/api/tempmail/messages', async (req: Request, res: Response) => {
    const token = getBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Missing mailbox authorization token.' });
      return;
    }
    const provider = parseProvider(req.query.provider);

    try {
      if (provider === 'guerrillamail') {
        const gRes = await fetchJsonWithTimeout(
          `${GUERRILLA_BASE}?f=get_email_list&offset=0&sid_token=${encodeURIComponent(token)}`
        );
        if (!gRes.ok) {
          res.status(gRes.status).json({ error: 'Failed to load Guerrilla Mail inbox.' });
          return;
        }
        const gPayload = gRes.data as {
          list?: Array<{
            mail_id: string | number;
            mail_from?: string;
            mail_subject?: string;
            mail_excerpt?: string;
            mail_timestamp?: number;
            mail_read?: number;
            size?: number;
          }>;
        };
        const messages = (gPayload.list ?? []).map((m) => ({
          id: String(m.mail_id),
          fromAddress: m.mail_from ?? 'unknown@sender',
          fromName: m.mail_from ?? 'Unknown Sender',
          subject: m.mail_subject || '(No Subject)',
          intro: (m.mail_excerpt ?? '').replace(/\s+/g, ' ').trim(),
          seen: Number(m.mail_read) === 1,
          size: Number(m.size) || 0,
          createdAt:
            m.mail_timestamp && Number(m.mail_timestamp) > 0
              ? new Date(Number(m.mail_timestamp) * 1000).toISOString()
              : new Date().toISOString(),
        }));
        res.json({ messages });
        return;
      }

      if (provider === 'maildrop') {
        const gqlRes = await queryMaildropGraphql(
          'query ($mailbox: String!) { inbox(mailbox: $mailbox) { id headerfrom subject date } }',
          { mailbox: token }
        );
        if (!gqlRes.ok) {
          res.status(502).json({ error: 'Failed to load Maildrop inbox.' });
          return;
        }
        const payload = gqlRes.data as {
          data?: {
            inbox?: Array<{ id: string; headerfrom?: string; subject?: string; date?: string }>;
          };
        };
        const messages = (payload.data?.inbox ?? []).map((m) => ({
          id: m.id,
          fromAddress: m.headerfrom || 'unknown@sender',
          fromName: m.headerfrom || 'Unknown Sender',
          subject: m.subject || '(No Subject)',
          intro: '',
          seen: false,
          size: 0,
          createdAt: m.date || new Date().toISOString(),
        }));
        res.json({ messages });
        return;
      }

      if (provider === 'tempmail_lol') {
        const apiKey = process.env.TEMPMAIL_LOL_API_KEY?.trim();
        if (!apiKey) {
          res.status(400).json({ error: 'TEMPMAIL_LOL_API_KEY is not configured.' });
          return;
        }
        const lolRes = await fetchJsonWithTimeout(
          `${TEMPMAIL_LOL_BASE}/inbox?token=${encodeURIComponent(token)}`,
          { headers: { Authorization: `Bearer ${apiKey}` } }
        );
        if (!lolRes.ok) {
          res.status(lolRes.status).json({ error: 'Failed to load TempMail.lol inbox.' });
          return;
        }
        const payload = lolRes.data as {
          emails?: Array<{
            from?: string;
            to?: string;
            subject?: string;
            body?: string;
            html?: string;
            date?: number;
          }>;
        };
        const messages = (payload.emails ?? []).map((m, idx) => ({
          id: `lol_${idx}_${m.date ?? 0}`,
          fromAddress: m.from || 'unknown@sender',
          fromName: m.from || 'Unknown Sender',
          subject: m.subject || '(No Subject)',
          intro: (m.body || '').slice(0, 140),
          seen: false,
          size: (m.body?.length ?? 0) + (m.html?.length ?? 0),
          createdAt: m.date ? new Date(m.date).toISOString() : new Date().toISOString(),
        }));
        res.json({ messages });
        return;
      }

      // Default: Mail.tm
      const result = await fetchJsonWithTimeout(`${MAIL_TM_BASE}/messages?page=1`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!result.ok) {
        res.status(result.status).json({ error: 'Failed to load messages.' });
        return;
      }
      type MailTmMessageSummary = {
        id: string;
        from: { address: string; name?: string };
        to: Array<{ address: string; name?: string }>;
        subject: string;
        intro?: string;
        seen: boolean;
        hasAttachments?: boolean;
        size?: number;
        createdAt: string;
      };
      const messages = extractMemberList<MailTmMessageSummary>(result.data).map((m) => ({
        id: m.id,
        fromAddress: m.from?.address ?? 'unknown@sender',
        fromName: m.from?.name || m.from?.address || 'Unknown Sender',
        subject: m.subject || '(No Subject)',
        intro: m.intro ?? '',
        seen: Boolean(m.seen),
        hasAttachments: Boolean(m.hasAttachments),
        size: m.size ?? 0,
        createdAt: m.createdAt,
      }));
      res.json({ messages });
    } catch {
      res.status(502).json({ error: 'Failed to fetch inbox messages.' });
    }
  });

  app.get('/api/tempmail/messages/:id', async (req: Request, res: Response) => {
    const token = getBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Missing mailbox authorization token.' });
      return;
    }
    const id = req.params.id;
    if (!id || !VALID_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }
    const provider = parseProvider(req.query.provider);

    try {
      if (provider === 'guerrillamail') {
        const gRes = await fetchJsonWithTimeout(
          `${GUERRILLA_BASE}?f=fetch_email&email_id=${encodeURIComponent(id)}&sid_token=${encodeURIComponent(token)}`
        );
        if (!gRes.ok) {
          res.status(gRes.status).json({ error: 'Message not found.' });
          return;
        }
        const m = gRes.data as {
          mail_id?: string | number;
          mail_from?: string;
          mail_recipient?: string;
          mail_subject?: string;
          mail_body?: string;
          content_type?: string;
          mail_timestamp?: number;
          size?: number;
        };
        const rawBody = m.mail_body ?? '';
        const looksHtml =
          m.content_type === 'html' || /<(?:html|body|div|p|table|a|br)\b/i.test(rawBody);
        const safeHtml = looksHtml ? sanitizeEmailHtml(rawBody) : '';
        const textBody = looksHtml ? stripHtmlToText(rawBody) : rawBody;

        res.json({
          id: String(m.mail_id ?? id),
          fromAddress: m.mail_from ?? 'unknown@sender',
          fromName: m.mail_from ?? 'Unknown Sender',
          toAddresses: m.mail_recipient ? [m.mail_recipient] : [],
          subject: m.mail_subject || '(No Subject)',
          textBody,
          htmlBody: safeHtml,
          createdAt:
            m.mail_timestamp && Number(m.mail_timestamp) > 0
              ? new Date(Number(m.mail_timestamp) * 1000).toISOString()
              : new Date().toISOString(),
          seen: true,
          size: Number(m.size) || rawBody.length,
        });
        return;
      }

      if (provider === 'maildrop') {
        const gqlRes = await queryMaildropGraphql(
          'query ($mailbox: String!, $id: String!) { message(mailbox: $mailbox, id: $id) { id headerfrom mailfrom rcptto subject date data html } }',
          { mailbox: token, id }
        );
        if (!gqlRes.ok) {
          res.status(502).json({ error: 'Failed to read Maildrop message.' });
          return;
        }
        const payload = gqlRes.data as {
          data?: {
            message?: {
              id: string;
              headerfrom?: string;
              mailfrom?: string;
              rcptto?: string;
              subject?: string;
              date?: string;
              data?: string;
              html?: string;
            } | null;
          };
        };
        const m = payload.data?.message;
        if (!m) {
          res.status(404).json({ error: 'Message not found.' });
          return;
        }
        const safeHtml = m.html ? sanitizeEmailHtml(m.html) : '';
        res.json({
          id: m.id,
          fromAddress: m.mailfrom || m.headerfrom || 'unknown@sender',
          fromName: m.headerfrom || m.mailfrom || 'Unknown Sender',
          toAddresses: m.rcptto ? [m.rcptto] : [],
          subject: m.subject || '(No Subject)',
          textBody: m.data || (safeHtml ? stripHtmlToText(safeHtml) : ''),
          htmlBody: safeHtml,
          createdAt: m.date || new Date().toISOString(),
          seen: true,
          size: (m.data?.length ?? 0) + (m.html?.length ?? 0),
        });
        return;
      }

      if (provider === 'tempmail_lol') {
        const apiKey = process.env.TEMPMAIL_LOL_API_KEY?.trim();
        if (!apiKey) {
          res.status(400).json({ error: 'TEMPMAIL_LOL_API_KEY is not configured.' });
          return;
        }
        const lolRes = await fetchJsonWithTimeout(
          `${TEMPMAIL_LOL_BASE}/inbox?token=${encodeURIComponent(token)}`,
          { headers: { Authorization: `Bearer ${apiKey}` } }
        );
        if (!lolRes.ok) {
          res.status(lolRes.status).json({ error: 'Message not found.' });
          return;
        }
        const payload = lolRes.data as {
          emails?: Array<{
            from?: string;
            to?: string;
            subject?: string;
            body?: string;
            html?: string;
            date?: number;
          }>;
        };
        const match = (payload.emails ?? []).find(
          (m, idx) => `lol_${idx}_${m.date ?? 0}` === id
        );
        if (!match) {
          res.status(404).json({ error: 'Message not found.' });
          return;
        }
        const safeHtml = match.html ? sanitizeEmailHtml(match.html) : '';
        res.json({
          id,
          fromAddress: match.from || 'unknown@sender',
          fromName: match.from || 'Unknown Sender',
          toAddresses: match.to ? [match.to] : [],
          subject: match.subject || '(No Subject)',
          textBody: match.body || '',
          htmlBody: safeHtml,
          createdAt: match.date ? new Date(match.date).toISOString() : new Date().toISOString(),
          seen: true,
          size: (match.body?.length ?? 0) + (match.html?.length ?? 0),
        });
        return;
      }

      // Default: Mail.tm
      const result = await fetchJsonWithTimeout(`${MAIL_TM_BASE}/messages/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!result.ok) {
        res.status(result.status).json({ error: 'Message not found or unavailable.' });
        return;
      }
      const m = result.data as {
        id: string;
        msgid?: string;
        from?: { address: string; name?: string };
        to?: Array<{ address: string; name?: string }>;
        subject?: string;
        text?: string;
        html?: string[];
        createdAt?: string;
        seen?: boolean;
        size?: number;
      };

      const rawHtml = Array.isArray(m.html) ? m.html.join('\n') : '';
      const safeHtml = rawHtml ? sanitizeEmailHtml(rawHtml) : '';

      res.json({
        id: m.id,
        messageIdHeader: m.msgid ?? m.id,
        fromAddress: m.from?.address ?? 'unknown@sender',
        fromName: m.from?.name || m.from?.address || 'Unknown Sender',
        toAddresses: (m.to ?? []).map((t) => t.address),
        subject: m.subject || '(No Subject)',
        textBody: m.text ?? '',
        htmlBody: safeHtml,
        createdAt: m.createdAt ?? new Date().toISOString(),
        seen: Boolean(m.seen),
        size: m.size ?? 0,
      });
    } catch {
      res.status(502).json({ error: 'Failed to read message.' });
    }
  });

  app.delete('/api/tempmail/messages/:id', async (req: Request, res: Response) => {
    const token = getBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Missing mailbox authorization token.' });
      return;
    }
    const id = req.params.id;
    if (!id || !VALID_ID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }
    const provider = parseProvider(req.query.provider);

    try {
      if (provider === 'guerrillamail') {
        await fetchJsonWithTimeout(
          `${GUERRILLA_BASE}?f=del_email&email_ids[]=${encodeURIComponent(id)}&sid_token=${encodeURIComponent(token)}`
        );
        res.json({ deleted: true, id });
        return;
      }

      if (provider === 'maildrop') {
        await queryMaildropGraphql(
          'mutation ($mailbox: String!, $id: String!) { delete(mailbox: $mailbox, id: $id) }',
          { mailbox: token, id }
        );
        res.json({ deleted: true, id });
        return;
      }

      if (provider === 'tempmail_lol') {
        res.json({ deleted: true, id });
        return;
      }

      const result = await fetchJsonWithTimeout(`${MAIL_TM_BASE}/messages/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!result.ok && result.status !== 204) {
        res.status(result.status).json({ error: 'Failed to delete message.' });
        return;
      }
      res.json({ deleted: true, id });
    } catch {
      res.status(502).json({ error: 'Failed to delete message.' });
    }
  });

  app.get('/api/export-zip', async (_req: Request, res: Response) => {
    try {
      const zip = new JSZip();
      const rootDir = path.resolve(__dirname);
      const ignoredDirs = new Set(['node_modules', 'dist', '.git', '.aistudio']);
      const ignoredFiles = new Set(['.env', '.env.local', '.DS_Store']);

      const addDirectoryToZip = (currentDir: string) => {
        const entries = fs.readdirSync(currentDir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.resolve(currentDir, entry.name);
          if (!fullPath.startsWith(rootDir + path.sep)) {
            continue;
          }
          if (entry.isDirectory()) {
            if (!ignoredDirs.has(entry.name)) {
              addDirectoryToZip(fullPath);
            }
          } else if (entry.isFile()) {
            if (ignoredFiles.has(entry.name) || entry.name.endsWith('.zip')) {
              continue;
            }
            const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
            const fileBuffer = fs.readFileSync(fullPath);
            zip.file(relPath, fileBuffer);
          }
        }
      };

      addDirectoryToZip(rootDir);
      const archive = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="relaymail-project.zip"');
      res.send(archive);
    } catch {
      res.status(500).json({ error: 'Failed to generate project ZIP archive.' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RelayMail server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
