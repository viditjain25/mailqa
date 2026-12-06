#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { auditEmailHtml } from './rules.js';
import { loadInbox, startSmtpSink } from './smtp.js';
import type { EmailReport } from './types.js';

const VERSION = '0.1.0';

const HELP = `mailqa v${VERSION}
Zero-dependency local SMTP sandbox and email template QA CLI.

Usage:
  mailqa check <fileOrDir> [--format text|json]
  mailqa sink [--port 2525] [--inbox .mailqa]
  mailqa inbox [--inbox .mailqa] [--format text|json]
  mailqa clear [--inbox .mailqa]
`;

function collectHtmlFiles(target: string): string[] {
  const resolved = path.resolve(target);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Path not found: ${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (stat.isFile()) {
    return [resolved];
  }
  const files: string[] = [];
  for (const entry of fs.readdirSync(resolved, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') {
      continue;
    }
    const child = path.join(resolved, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectHtmlFiles(child));
    } else if (/\.(html|htm)$/i.test(entry.name)) {
      files.push(child);
    }
  }
  return files;
}

function formatReportsText(reports: readonly EmailReport[]): string {
  const lines: string[] = [];
  for (const report of reports) {
    const status = report.passed ? 'PASS' : 'FAIL';
    lines.push(
      `${status} ${report.target} (${(report.byteSize / 1024).toFixed(1)} KB) — ${report.counts.error} error(s), ${report.counts.warning} warning(s)`,
    );
    for (const issue of report.issues) {
      lines.push(`  [${issue.severity.toUpperCase()}] ${issue.ruleId}: ${issue.title}`);
      lines.push(`    Detail: ${issue.detail}`);
      lines.push(`    Fix   : ${issue.fix}`);
    }
  }
  return lines.join('\n');
}

function getFlag(args: readonly string[], name: string, fallback: string): string {
  const idx = args.indexOf(name);
  if (idx !== -1 && args[idx + 1]) {
    return args[idx + 1] as string;
  }
  return fallback;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const cmd = argv[0];

  if (!cmd || cmd === '-h' || cmd === '--help') {
    console.log(HELP);
    return;
  }
  if (cmd === '-v' || cmd === '--version') {
    console.log(VERSION);
    return;
  }

  const format = getFlag(argv, '--format', 'text');
  const inboxDir = path.resolve(getFlag(argv, '--inbox', '.mailqa'));

  if (cmd === 'check') {
    const target = argv[1];
    if (!target || target.startsWith('-')) {
      throw new Error('Usage: mailqa check <fileOrDir> [--format text|json]');
    }
    const files = collectHtmlFiles(target);
    if (files.length === 0) {
      throw new Error(`No .html/.htm files found under ${target}`);
    }
    const reports = files.map((file) =>
      auditEmailHtml(fs.readFileSync(file, 'utf8'), path.relative(process.cwd(), file) || file),
    );
    if (format === 'json') {
      console.log(JSON.stringify(reports, null, 2));
    } else {
      console.log(formatReportsText(reports));
    }
    if (reports.some((r) => !r.passed)) {
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === 'sink') {
    const port = Number.parseInt(getFlag(argv, '--port', '2525'), 10);
    const sink = await startSmtpSink({
      port,
      inboxDir,
      onCapture: (email) => {
        const badge = email.qa.passed ? 'PASS' : 'FAIL';
        console.log(
          `[${email.receivedAt}] ${badge} id=${email.id} from=${email.from} to=${email.to.join(',')} subject="${email.subject}" errors=${email.qa.counts.error} warnings=${email.qa.counts.warning}`,
        );
      },
    });
    console.log(`mailqa SMTP sink listening on smtp://${sink.host}:${sink.port} (inbox: ${inboxDir})`);
    return;
  }

  if (cmd === 'inbox') {
    const emails = loadInbox(inboxDir);
    if (format === 'json') {
      console.log(JSON.stringify(emails, null, 2));
    } else if (emails.length === 0) {
      console.log(`Inbox is empty (${inboxDir}).`);
    } else {
      for (const e of emails) {
        console.log(
          `${e.id} | ${e.receivedAt} | ${e.qa.passed ? 'PASS' : 'FAIL'} | "${e.subject}" -> ${e.to.join(', ')}`,
        );
      }
    }
    return;
  }

  if (cmd === 'clear') {
    if (fs.existsSync(inboxDir)) {
      fs.rmSync(inboxDir, { recursive: true, force: true });
    }
    console.log(`Cleared ${inboxDir}`);
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('cli.js') || process.argv[1].endsWith('cli.ts'));

if (isEntrypoint) {
  main().catch((err: unknown) => {
    console.error(`mailqa error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 2;
  });
}
