# Contributing to mailqa

Contributions expanding email client compatibility rules, MIME parsing edge cases, and report formats are welcome!

## Development Setup

```bash
bun install
bun run typecheck
bun run build
bun test
```

## Good First Issues

- Add dark-mode (`prefers-color-scheme: dark` / `[data-ogsc]`) validation warnings in `src/rules.ts`
- Add spam-trigger phrasing and missing `List-Unsubscribe` header checks in `src/smtp.ts`
- Add Markdown report formatting (`--format markdown`) alongside `text` and `json`
- Add MJML / React Email example fixtures in `tests/`
