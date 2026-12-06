import type { EmailIssue, EmailReport } from './types.js';

const GMAIL_CLIP_BYTES = 102 * 1024;

function extractSnippet(html: string, matchIndex: number): string {
  const start = Math.max(0, matchIndex - 20);
  const end = Math.min(html.length, matchIndex + 90);
  return html.slice(start, end).replace(/\s+/g, ' ').trim();
}

/**
 * Runs deterministic cross-client rendering, deliverability, link,
 * and template-interpolation QA checks against an HTML email payload.
 */
export function auditEmailHtml(html: string, target = 'inline.html'): EmailReport {
  const issues: EmailIssue[] = [];
  const byteSize = Buffer.byteLength(html, 'utf8');

  if (byteSize > GMAIL_CLIP_BYTES) {
    issues.push({
      ruleId: 'MQ-SIZE-001',
      severity: 'warning',
      title: 'Email exceeds Gmail 102 KB clipping threshold',
      detail: `Rendered HTML is ${(byteSize / 1024).toFixed(1)} KB; Gmail truncates emails above 102 KB with "[Message clipped]".`,
      fix: 'Trim redundant inline CSS, minify HTML, or shorten long inline SVGs/tables.',
    });
  }

  const scriptMatch = /<script\b[^>]*>/i.exec(html);
  if (scriptMatch) {
    issues.push({
      ruleId: 'MQ-SEC-001',
      severity: 'error',
      title: 'Embedded <script> tag in email HTML',
      detail: 'Email clients strip <script> tags and spam filters heavily penalize JavaScript inside messages.',
      fix: 'Remove all <script> tags from email templates.',
      snippet: extractSnippet(html, scriptMatch.index),
    });
  }

  const extCssMatch = /<link\b[^>]*rel\s*=\s*["']stylesheet["'][^>]*>/i.exec(html);
  if (extCssMatch) {
    issues.push({
      ruleId: 'MQ-STYLE-001',
      severity: 'error',
      title: 'External stylesheet <link> blocked by email clients',
      detail: 'Gmail, Outlook, and Apple Mail largely strip or ignore external CSS links.',
      fix: 'Inline critical styles directly onto elements or use a <style> block compiled via MJML/React Email.',
      snippet: extractSnippet(html, extCssMatch.index),
    });
  }

  const modernLayoutMatch = /\bdisplay\s*:\s*(?:flex|inline-flex|grid|inline-grid)\b/i.exec(html);
  if (modernLayoutMatch) {
    issues.push({
      ruleId: 'MQ-LAYOUT-001',
      severity: 'warning',
      title: 'Flexbox or CSS Grid layout breaks in Outlook Desktop',
      detail: 'Outlook Windows uses Word rendering, which ignores display:flex and display:grid.',
      fix: 'Use table-based layout cells (role="presentation") for multi-column alignment.',
      snippet: extractSnippet(html, modernLayoutMatch.index),
    });
  }

  const positionMatch = /\bposition\s*:\s*(?:fixed|absolute)\b/i.exec(html);
  if (positionMatch) {
    issues.push({
      ruleId: 'MQ-LAYOUT-002',
      severity: 'warning',
      title: 'CSS position: fixed/absolute stripped across major clients',
      detail: 'Most webmail and desktop clients strip fixed/absolute positioning.',
      fix: 'Replace positioned overlays with stacked table rows or background images.',
      snippet: extractSnippet(html, positionMatch.index),
    });
  }

  const base64Img = /<img\b[^>]*\bsrc\s*=\s*["']data:image\//i.exec(html);
  if (base64Img) {
    issues.push({
      ruleId: 'MQ-IMG-001',
      severity: 'error',
      title: 'Base64 data:image URI blocked in Gmail and Outlook',
      detail: 'Major clients block inline data:image/* URIs for security and tracking protection.',
      fix: 'Host images over HTTPS or attach them as multipart Content-ID (cid:) attachments.',
      snippet: extractSnippet(html, base64Img.index),
    });
  }

  for (const imgMatch of html.matchAll(/<img\b([^>]*)>/gi)) {
    const attrs = imgMatch[1] ?? '';
    if (!/\balt\s*=\s*["'][^"']*["']/i.test(attrs)) {
      issues.push({
        ruleId: 'MQ-A11Y-001',
        severity: 'warning',
        title: 'Image tag missing alt attribute',
        detail: 'When images are blocked by default, missing alt attributes leave blank broken boxes and fail accessibility.',
        fix: 'Add a descriptive alt="..." attribute (or alt="" for purely decorative icons).',
        snippet: extractSnippet(html, imgMatch.index ?? 0),
      });
      break;
    }
  }

  const badHref = /<a\b[^>]*\bhref\s*=\s*["'](?:#|javascript:|https?:\/\/(?:localhost|127\.0\.0\.1)[^"']*|\s*)["']/i.exec(
    html,
  );
  if (badHref) {
    issues.push({
      ruleId: 'MQ-LINK-001',
      severity: 'error',
      title: 'Placeholder or localhost link found in email template',
      detail: 'Anchor tag points to "#", empty URL, or localhost/127.0.0.1, breaking links for real recipients.',
      fix: 'Replace with a valid HTTPS production URL configured via environment variables.',
      snippet: extractSnippet(html, badHref.index),
    });
  }

  const unrenderedMatch = /(\{\{\s*[a-zA-Z0-9_.-]+\s*\}\}|\$\{[a-zA-Z0-9_.-]+\}|<%\s*=\s*[^%]+%>)/.exec(
    html,
  );
  if (unrenderedMatch) {
    issues.push({
      ruleId: 'MQ-TPL-001',
      severity: 'error',
      title: 'Unrendered template placeholder found in output',
      detail: `Template marker "${unrenderedMatch[1]}" appears literally in the rendered email.`,
      fix: 'Ensure all template variables are interpolated before sending.',
      snippet: extractSnippet(html, unrenderedMatch.index),
    });
  }

  const counts = {
    error: issues.filter((i) => i.severity === 'error').length,
    warning: issues.filter((i) => i.severity === 'warning').length,
    info: issues.filter((i) => i.severity === 'info').length,
  };

  return {
    target,
    byteSize,
    passed: counts.error === 0,
    counts,
    issues,
  };
}
