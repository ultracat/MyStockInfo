# Contributing

Issues and PRs are all welcome.

## Before a PR

```bash
npm run verify   # build, lint, typecheck:test, test, public-text audit, packaged-build check
```

## Live-key check results welcome

Run `npm run check:<broker> -- --record` with your own app key and include `spec/snapshots/<broker>-live.json`
in your PR (only field names and shapes are recorded — no values). Before that, run `npm run build` and set a fixed
`KBA_TOKEN_KEY` (32-byte base64 token encryption key); note that `check:toss` disconnects other sessions of the same Toss
account (one token per account). Setup and credentials: [README — live-server checks](README.en.md#live-server-checks-from-the-repository). Kiwoom, LS and DB in particular have not been
confirmed with real keys yet, so help is needed there.

## No personal data

Don't put account numbers, amounts, holdings, keys or tokens in code, tests, issues or commit messages.
Use fake values such as `123-45-678901` in examples.

## Don't guess the spec

Always confirm broker API fields and endpoints against the official documentation.

## Documentation languages

Docs are kept in Korean (originals) with English versions next to them as `<name>.en.md`. When you change a Korean doc,
update its `.en.md` in the same PR (and vice versa) — `test/docsLanguages.test.ts` checks the pairs. This file and
`CLAUDE.md` are English-only.

## License

Contributed code is distributed under the MIT license.
