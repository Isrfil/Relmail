import PostalMime from 'postal-mime';

export interface Env {
  DB: D1Database;
  ALLOWED_DOMAINS: string;
  RETENTION_HOURS: string;
}

interface ForwardableEmailMessage {
  readonly from: string;
  readonly to: string;
  readonly headers: Headers;
  readonly raw: ReadableStream<Uint8Array>;
  setReject(reason: string): void;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

function sanitizeHtml(raw: string): string {
  return raw
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

export default {
  // 1. Triggered automatically by Cloudflare Email Routing Catch-All
  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    const parser = new PostalMime();
    const rawEmail = await new Response(message.raw).arrayBuffer();
    const parsed = await parser.parse(rawEmail);

    const recipient = message.to.trim().toLowerCase();
    const sender = parsed.from?.address?.trim() || message.from;
    const senderName = parsed.from?.name || sender;
    const subject = parsed.subject || '(No Subject)';
    const textBody = parsed.text || '';
    const htmlBody = parsed.html ? sanitizeHtml(parsed.html) : '';

    const now = Math.floor(Date.now() / 1000);
    const retentionHours = Math.max(1, Number(env.RETENTION_HOURS || '24'));
    const expiresAt = now + retentionHours * 3600;
    const id = crypto.randomUUID();

    await env.DB.prepare(
      `INSERT INTO emails (id, recipient, sender, sender_name, subject, text_body, html_body, received_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, recipient, sender, senderName, subject, textBody, htmlBody, now, expiresAt)
      .run();
  },

  // 2. REST API called by your Cloudflare Pages frontend
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'GET' && path === '/api/domains') {
      const domains = (env.ALLOWED_DOMAINS || '')
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);
      return jsonResponse({ domains });
    }

    if (request.method === 'GET' && path === '/api/messages') {
      const address = url.searchParams.get('address')?.trim().toLowerCase();
      if (!address || !address.includes('@')) {
        return jsonResponse({ error: 'Valid address query parameter required' }, 400);
      }
      const now = Math.floor(Date.now() / 1000);
      const { results } = await env.DB.prepare(
        `SELECT id, recipient, sender, sender_name, subject, substr(text_body, 1, 140) AS intro, received_at
         FROM emails
         WHERE recipient = ? AND expires_at > ?
         ORDER BY received_at DESC
         LIMIT 50`
      )
        .bind(address, now)
        .all();

      return jsonResponse({ messages: results });
    }

    if (request.method === 'GET' && path.startsWith('/api/messages/')) {
      const id = path.replace('/api/messages/', '').trim();
      const row = await env.DB.prepare(
        `SELECT id, recipient, sender, sender_name, subject, text_body, html_body, received_at
         FROM emails WHERE id = ?`
      )
        .bind(id)
        .first();

      if (!row) {
        return jsonResponse({ error: 'Message not found' }, 404);
      }
      return jsonResponse(row);
    }

    if (request.method === 'DELETE' && path.startsWith('/api/messages/')) {
      const id = path.replace('/api/messages/', '').trim();
      await env.DB.prepare('DELETE FROM emails WHERE id = ?').bind(id).run();
      return jsonResponse({ deleted: true, id });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },

  // 3. Cron trigger cleans up expired messages automatically
  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('DELETE FROM emails WHERE expires_at <= ?').bind(now).run();
  },
};
