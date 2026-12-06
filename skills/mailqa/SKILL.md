---
name: mailqa
description: Catch email rendering, deliverability, link, and template-variable bugs locally using mailqa without Mailtrap or cloud accounts.
---

# mailqa

1. Audit compiled email templates before sending:
   ```bash
   npx mailqa check ./emails --format json
   ```
2. Capture and auto-audit live local test emails via local SMTP (`localhost:2525`):
   ```bash
   npx mailqa sink --port 2525
   ```
3. Inspect captured emails from your terminal or coding agent:
   ```bash
   npx mailqa inbox --format json
   ```
