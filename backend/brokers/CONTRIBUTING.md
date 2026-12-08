# Contributing

Issues and PRs are all welcome.

## Before a PR

```bash
npm run verify
```

`npm run verify` runs what CI runs: build, lint, typecheck:test, test, regenerating the spec types (`spec:types`) and failing if the
committed `src/**/*.gen.ts` differ, `kis:verify --offline`, and the packaged-build check (`smoke:pack`) — plus the automatic pre-publication
audit (`audit:public --auto-only`, which also runs gitleaks if installed). CI additionally runs `npm audit` and gitleaks over the full history.

## Live-key check results welcome

Run `npm run check:<broker> -- --record` with your own app key and include `spec/snapshots/<broker>-live.json`
in your PR (only field names and shapes are recorded — no values). Then run `npm run spec:types` (it also regenerates the KIS types,
like `npm run kis:types`) and commit the regenerated `src/**/*.gen.ts` together with the snapshot — CI fails if they don't match.
The NH, Kiwoom, LS and DB checks print counts per transaction summary text exactly as the broker sends it; read the output before pasting it into an issue. Before that, run `npm run build` and set a fixed
`KBA_TOKEN_KEY` (32-byte base64 token encryption key); note that `check:toss` disconnects other sessions of the same Toss
account (one token per account). Setup and credentials: [README — live-server checks](README.en.md#live-server-checks-from-the-repository). Kiwoom, LS and DB in particular have not been
confirmed with real keys yet, so help is needed there.

## Security issues

Don't report vulnerabilities in public issues — see [SECURITY.md](SECURITY.md) for private reporting.

## No personal data

Don't put account numbers, amounts, holdings, keys or tokens in code, tests, issues or commit messages.
Use fake values such as `123-45-678901` in examples.

## Don't guess the spec

Always confirm broker API fields and endpoints against the official documentation.

## Documentation languages

Docs are kept in Korean (originals) with English versions next to them as `<name>.en.md`. When you change a Korean doc,
update its `.en.md` in the same PR (and vice versa) — `test/docsLanguages.test.ts` checks the pairs. This file,
`CLAUDE.md` and `SECURITY.md` are English-only.

## License

Contributed code is distributed under the MIT license.
