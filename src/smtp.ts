import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { auditEmailHtml } from './rules.js';
import type { CapturedEmail } from './types.js';

export interface ParsedMimeEmail {
  subject: string;
  headers: Record<string, string>;
  html: string;
  text: string;
}

function splitHeadersAndBody(rawSection: string): { headersBlock: string; body: string } {
  const crlfIdx = rawSection.indexOf('\r\n\r\n');
  const lfIdx = rawSection.indexOf('\n\n');
  if (crlfIdx !== -1 && (lfIdx === -1 || crlfIdx < lfIdx)) {
    return {
      headersBlock: rawSection.slice(0, crlfIdx),
      body: rawSection.slice(crlfIdx + 4),
    };
  }
  if (lfIdx !== -1) {
    return {
      headersBlock: rawSection.slice(0, lfIdx),
      body: rawSection.slice(lfIdx + 2),
    };
  }
  return { headersBlock: '', body: rawSection };
}

function parseHeaders(block: string): Record<string, string> {
  const unfolded = block.replace(/\r?\n[ \t]+/g, ' ');
  const headers: Record<string, string> = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon <= 0) {
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    headers[key] = val;
  }
  return headers;
}

function decodeQuotedPrintable(input: string): string {
  return input
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
}

function decodeBody(body: string, transferEncoding: string | undefined): string {
  const enc = (transferEncoding ?? '').toLowerCase().trim();
  if (enc === 'base64') {
    return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
  }
  if (enc === 'quoted-printable') {
    return decodeQuotedPrintable(body);
  }
  return body;
}

/**
 * Parses a raw RFC 5322 / MIME email payload into headers, HTML, and plain-text parts.
 */
export function parseRawEmail(raw: string): ParsedMimeEmail {
  const { headersBlock, body } = splitHeadersAndBody(raw);
  const headers = parseHeaders(headersBlock);
  const subject = headers['subject'] ?? '(no subject)';
  const contentType = headers['content-type'] ?? 'text/plain';

  const boundaryMatch = /boundary\s*=\s*"?([^";\s]+)"?/i.exec(contentType);
  if (!boundaryMatch?.[1]) {
    const decoded = decodeBody(body, headers['content-transfer-encoding']);
    const isHtml = /text\/html/i.test(contentType);
    return {
      subject,
      headers,
      html: isHtml ? decoded : '',
      text: isHtml ? '' : decoded,
    };
  }

  let html = '';
  let text = '';
  const parts = body.split(`--${boundaryMatch[1]}`);
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === '--') {
      continue;
    }
    const parsedPart = parseRawEmail(part.replace(/^\r?\n/, ''));
    if (!html && parsedPart.html) {
      html = parsedPart.html;
    }
    if (!text && parsedPart.text) {
      text = parsedPart.text;
    }
  }

  return { subject, headers, html, text };
}

export interface SmtpSinkOptions {
  port: number;
  host?: string;
  inboxDir: string;
  onCapture?: (email: CapturedEmail) => void;
}

export interface SmtpSinkHandle {
  port: number;
  host: string;
  close: () => Promise<void>;
}

/**
 * Starts a local zero-dependency SMTP server that captures outgoing dev/test emails
 * and runs email QA checks on every received message.
 */
export function startSmtpSink(options: SmtpSinkOptions): Promise<SmtpSinkHandle> {
  const host = options.host ?? '127.0.0.1';
  fs.mkdirSync(options.inboxDir, { recursive: true });

  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let mailFrom = '';
    let rcptTo: string[] = [];
    let dataLines: string[] = [];
    let awaitingAuthSecret = false;

    const send = (line: string): void => {
      socket.write(`${line}\r\n`);
    };

    send('220 mailqa.local ESMTP Service Ready');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');

      while (true) {
        const lineEnd = buffer.indexOf('\n');
        if (lineEnd === -1) {
          break;
        }
        const rawLine = buffer.slice(0, lineEnd).replace(/\r$/, '');
        buffer = buffer.slice(lineEnd + 1);

        if (inData) {
          if (rawLine === '.') {
            inData = false;
            const rawEmail = dataLines.join('\r\n');
            dataLines = [];
            const captured = persistCapturedEmail(
              options.inboxDir,
              mailFrom,
              rcptTo,
              rawEmail,
            );
            options.onCapture?.(captured);
            send(`250 2.0.0 OK queued as ${captured.id}`);
          } else {
            dataLines.push(rawLine.startsWith('..') ? rawLine.slice(1) : rawLine);
          }
          continue;
        }

        if (awaitingAuthSecret) {
          awaitingAuthSecret = false;
          send('235 2.7.0 Authentication successful');
          continue;
        }

        const upper = rawLine.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          if (upper.startsWith('EHLO')) {
            send('250-mailqa.local');
            send('250 AUTH PLAIN LOGIN');
          } else {
            send('250 mailqa.local');
          }
        } else if (upper.startsWith('AUTH PLAIN ')) {
          send('235 2.7.0 Authentication successful');
        } else if (upper.startsWith('AUTH LOGIN')) {
          awaitingAuthSecret = true;
          send('334 VXNlcm5hbWU6');
        } else if (upper.startsWith('MAIL FROM:')) {
          mailFrom = rawLine.slice(10).trim().replace(/^<|>$/g, '');
          rcptTo = [];
          send('250 2.1.0 OK');
        } else if (upper.startsWith('RCPT TO:')) {
          rcptTo.push(rawLine.slice(8).trim().replace(/^<|>$/g, ''));
          send('250 2.1.5 OK');
        } else if (upper === 'DATA') {
          inData = true;
          dataLines = [];
          send('354 End data with <CR><LF>.<CR><LF>');
        } else if (upper === 'RSET') {
          mailFrom = '';
          rcptTo = [];
          send('250 2.0.0 Reset');
        } else if (upper === 'NOOP') {
          send('250 2.0.0 OK');
        } else if (upper === 'QUIT') {
          send('221 2.0.0 Bye');
          socket.end();
        } else {
          send('250 2.0.0 OK');
        }
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, host, () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : options.port;
      resolve({
        port: boundPort,
        host,
        close: () =>
          new Promise<void>((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          }),
      });
    });
  });
}

function persistCapturedEmail(
  inboxDir: string,
  from: string,
  to: string[],
  raw: string,
): CapturedEmail {
  const id = crypto.randomBytes(4).toString('hex');
  const receivedAt = new Date().toISOString();
  const parsed = parseRawEmail(raw);
  const targetName = `${id}.eml`;
  const qa = parsed.html
    ? auditEmailHtml(parsed.html, targetName)
    : {
        target: targetName,
        byteSize: Buffer.byteLength(raw, 'utf8'),
        passed: true,
        counts: { error: 0, warning: 0, info: 0 },
        issues: [],
      };

  const record: CapturedEmail = {
    id,
    receivedAt,
    from,
    to,
    subject: parsed.subject,
    headers: parsed.headers,
    raw,
    html: parsed.html,
    text: parsed.text,
    qa,
  };

  const stamp = receivedAt.replace(/[:.]/g, '-');
  fs.writeFileSync(path.join(inboxDir, `${stamp}-${id}.eml`), raw, 'utf8');
  fs.writeFileSync(
    path.join(inboxDir, `${stamp}-${id}.json`),
    JSON.stringify(record, null, 2),
    'utf8',
  );
  return record;
}

export function loadInbox(inboxDir: string): CapturedEmail[] {
  if (!fs.existsSync(inboxDir)) {
    return [];
  }
  return fs
    .readdirSync(inboxDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .map((f) => JSON.parse(fs.readFileSync(path.join(inboxDir, f), 'utf8')) as CapturedEmail);
}
