# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately through GitHub's private vulnerability reporting:
the repository's **Security** tab → **Report a vulnerability**. Only the maintainer sees the report.

Include the affected version, how to reproduce it, and what an attacker could gain. Don't attach real app keys, tokens, account numbers
or balances — fake values (`123-45-678901`) are enough to show the problem.

## Supported versions

Fixes go into the latest published version. During 0.x there are no backports to older minors.

## What the library stores and sends

- **Credentials** (app keys, secrets, account numbers) come from the `credentials.get` function you pass to `configureBrokers`. The library does not write them
  anywhere and sends them **only to the broker's own Open API host** (for example `openapi.koreainvestment.com`, `api.nhplug.com`). There is no telemetry
  and no other outbound traffic.
- **Token files** (`<broker>-token.json`, written through the `secretStore` you pass in) contain only the access token, its expiry time and a key fingerprint —
  the first 16 hex characters of the SHA-256 of the app key, used to notice that the key changed. They never contain the app key, secret or account number.
  Toss Securities tokens are kept in memory only.
- `createEncryptedFileStore` encrypts token files with AES-256-GCM (files 0600, a new folder is created 0700). Keep its key out of the token folder.
  `createPlainFileStore` writes plain text and is meant for tests and development.
- Log lines the library writes (`console.warn`/`console.error`/`console.debug`) mask long digit runs and print response bodies only as shapes (keys and types,
  no values). The `body` of a broker API error is the raw response — redact it with `redactText` before logging it yourself.

## Scope notes

- This is a read-only client: it has no order APIs.
- It is meant for server-side use (Node.js). Running it in a browser would expose app keys and secrets.
