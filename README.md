# mailqa

Zero-dependency **local SMTP sandbox & email template QA CLI** for developers and AI coding agents—no Mailtrap account, SaaS sandbox, or Docker container required (`CLI + SDK + GitHub Action + Agent Skill`).

## Why?

Transactional emails routinely pass local compilation while silently breaking in real inboxes:
- **Gmail clips emails over 102 KB**, hiding footers and unsubscribe links
- **Outlook Desktop ignores `display:flex` / `display:grid`** and strips `position:fixed`/`absolute`
- **External `<link rel="stylesheet">` CSS and `data:image/*` payloads** get blocked across webmail clients
- **Placeholder `#` / `http://localhost` hrefs** or **unrendered `{{firstName}}` / `${url}` tokens** slip straight into production

`mailqa` runs both an offline HTML linter (`mailqa check`) and a real ephemeral local SMTP catcher (`mailqa sink`) that automatically audits every captured `.eml` message on arrival.

## Quick Start

### 1. Audit rendered HTML / React Email / MJML outputs

```bash
npx mailqa check ./dist/emails
npx mailqa check ./welcome.html --format json
```

### 2. Run a local SMTP sink & inspect captured mail

```bash
# Terminal 1: point SMTP_HOST=127.0.0.1 SMTP_PORT=2525 here
npx mailqa sink --port 2525 --inbox .mailqa

# Terminal 2 / AI Agent: inspect captured emails + QA pass/fail reports
npx mailqa inbox --inbox .mailqa --format json
npx mailqa clear --inbox .mailqa
```

## Implemented QA Rules

| Rule ID | Severity | Check |
| :--- | :---: | :--- |
| `MQ-SIZE-001` | `warning` | Rendered HTML exceeds Gmail's `102 KB` clipping limit |
| `MQ-SEC-001` | `error` | Embedded `<script>` tag present in email body |
| `MQ-STYLE-001` | `error` | External `<link rel="stylesheet">` blocked by clients |
| `MQ-LAYOUT-001` | `warning` | `display:flex` / `display:grid` breaks Outlook Word renderer |
| `MQ-LAYOUT-002` | `warning` | `position:fixed` / `position:absolute` stripped by clients |
| `MQ-IMG-001` | `error` | Base64 `data:image/` URI blocked in Gmail and Outlook |
| `MQ-A11Y-001` | `warning` | `<img>` missing `alt` attribute |
| `MQ-LINK-001` | `error` | Placeholder (`#`, empty, `javascript:`) or `localhost`/`127.0.0.1` link |
| `MQ-TPL-001` | `error` | Unrendered `{{var}}`, `${var}`, or `<%= var %>` token |

## Programmatic SDK

```ts
import { auditEmailHtml, startSmtpSink, loadInbox } from 'mailqa';

const report = auditEmailHtml('<html><body><a href="#">Reset</a></body></html>', 'reset.html');
console.log(report.passed, report.issues);
```

## GitHub Actions

```yaml
- name: Verify rendered transactional emails
  run: npx mailqa check ./dist/emails --format json
```

## Contributing & Agent Skill

- Copy [`skills/mailqa/SKILL.md`](./skills/mailqa/SKILL.md) to give coding agents local SMTP + template verification tools.
- See [CONTRIBUTING.md](./CONTRIBUTING.md) for local setup and `good first issue` ideas.

## License

[MIT](./LICENSE)
