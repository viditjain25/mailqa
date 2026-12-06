import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { auditEmailHtml, loadInbox, startSmtpSink } from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailqa-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('auditEmailHtml', () => {
  test('catches layout, script, link, data URI, and unrendered template bugs', () => {
    const broken = `
      <html>
        <head><link rel="stylesheet" href="/app.css"></head>
        <body>
          <script>alert(1)</script>
          <div style="display:flex; position:absolute;">Hello {{firstName}}</div>
          <img src="data:image/png;base64,AAA=">
          <a href="http://localhost:3000/verify">Verify</a>
        </body>
      </html>
    `;
    const report = auditEmailHtml(broken, 'broken.html');
    const ids = report.issues.map((i) => i.ruleId);

    expect(report.passed).toBe(false);
    expect(ids).toContain('MQ-SEC-001');
    expect(ids).toContain('MQ-STYLE-001');
    expect(ids).toContain('MQ-LAYOUT-001');
    expect(ids).toContain('MQ-LAYOUT-002');
    expect(ids).toContain('MQ-IMG-001');
    expect(ids).toContain('MQ-A11Y-001');
    expect(ids).toContain('MQ-LINK-001');
    expect(ids).toContain('MQ-TPL-001');
  });

  test('passes on clean table-based HTML email', () => {
    const clean = `
      <!doctype html>
      <html>
        <body>
          <table role="presentation" width="600">
            <tr>
              <td>
                <img src="https://cdn.example.com/logo.png" alt="Acme Logo" width="120" />
                <p>Welcome aboard, Ada.</p>
                <a href="https://app.example.com/verify?token=abc">Confirm account</a>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;
    const report = auditEmailHtml(clean, 'clean.html');
    expect(report.passed).toBe(true);
    expect(report.issues).toEqual([]);
  });
});

describe('startSmtpSink', () => {
  test('captures real SMTP email, parses HTML, and stores QA report', async () => {
    const inboxDir = makeTempDir();
    const sink = await startSmtpSink({ port: 0, inboxDir });

    try {
      await new Promise<void>((resolve, reject) => {
        const client = net.createConnection({ port: sink.port, host: sink.host });
        const steps = [
          'EHLO localhost',
          'MAIL FROM:<noreply@example.com>',
          'RCPT TO:<user@example.com>',
          'DATA',
          [
            'From: noreply@example.com',
            'To: user@example.com',
            'Subject: Verify your account',
            'Content-Type: text/html; charset=utf-8',
            '',
            '<html><body><p>Hi {{user}}</p><a href="https://example.com/go">Go</a></body></html>',
            '.',
          ].join('\r\n'),
          'QUIT',
        ];
        let step = 0;

        client.on('data', () => {
          if (step < steps.length) {
            client.write(`${steps[step++]}\r\n`);
          }
        });
        client.on('end', () => resolve());
        client.on('error', reject);
      });

      const inbox = loadInbox(inboxDir);
      expect(inbox.length).toBe(1);
      expect(inbox[0]?.subject).toBe('Verify your account');
      expect(inbox[0]?.from).toBe('noreply@example.com');
      expect(inbox[0]?.to).toEqual(['user@example.com']);
      expect(inbox[0]?.qa.passed).toBe(false);
      expect(inbox[0]?.qa.issues.some((i) => i.ruleId === 'MQ-TPL-001')).toBe(true);
    } finally {
      await sink.close();
    }
  });
});
