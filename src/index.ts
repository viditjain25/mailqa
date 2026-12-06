export { auditEmailHtml } from './rules.js';
export { loadInbox, parseRawEmail, startSmtpSink } from './smtp.js';
export type { SmtpSinkHandle, SmtpSinkOptions, ParsedMimeEmail } from './smtp.js';
export type { CapturedEmail, EmailIssue, EmailReport, QaSeverity } from './types.js';
