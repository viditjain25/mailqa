# mailqa

Zero-dependency **local SMTP sandbox & email template QA CLI** for developers and coding agents—no Mailtrap account or Docker required.

## What it does

- **`mailqa check <fileOrDir>`**: Checks HTML emails (including React Email / MJML / Jinja outputs) for Gmail 102 KB clipping, `<script>` tags, external `<link>` CSS, Outlook-breaking `display:flex`/`display:grid`, `data:image/` blocks, missing `alt`, `localhost`/`#` links, and unrendered `{{placeholders}}`.
- **`mailqa sink --port 2525`**: Runs an instant local SMTP server on `127.0.0.1:2525`, saves `.eml` + `.json` messages into `.mailqa/`, and runs QA checks automatically on every captured email.
- **`mailqa inbox --format json`**: Prints captured messages and QA pass/fail reports for human or AI-agent verification.

## Quick Start

```bash
npx mailqa check ./dist/emails
npx mailqa sink --port 2525
npx mailqa inbox --format json
```

## License

[MIT](./LICENSE)
