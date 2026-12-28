# Contributing to MyStock

Thank you for contributing. Only the owner (`@ultracat`) can write to this repository directly; changes from others are accepted
**only via fork → Pull Request**. The owner reviews every PR before it is merged.

## Steps

1. Fork this repository, create a branch in your fork, and work there.
2. For the development environment and structure, see the [README](README.en.md) and each folder's `CLAUDE.md` and `notes/`
   (design reasons and things to watch out for; `notes/` are written in Korean).
3. Check before you send it:

   ```bash
   npm run build            # full build: backend → frontend → electron
   npm run lint             # missing await, Promise conditions, React hook rules
   npm run typecheck:test   # type-check including test files
   npm test                 # automated tests (backend, UI, Electron)
   ```
   Use the Node version in `.nvmrc` (24). CI runs the same checks on every PR.
4. Open a Pull Request against the `main` branch. Please check the **CLA agreement item** in the PR description.

## Contributor License Agreement (CLA)

MyStock is distributed under a dual license of AGPL-3.0 and a commercial license. So that the code you contribute can also be
distributed under both licenses, you must agree to the [CLA (CLA.md)](CLA.md) before your PR can be merged
(an English reference version is in [CLA.en.md](CLA.en.md)). Your copyright stays with you.

## Things to watch out for

- **Do not put personal information such as real account numbers, amounts, holdings or API keys in code, docs, example values or screenshots.**
  Use fake values for examples, such as `123-45-678901`.
- Brokerage APIs are implemented from their official documentation. Don't guess field names or behavior.
- `backend/brokers/` is the brokerage integration library [@ultracat/korea-broker-api](https://github.com/ultracat/korea-broker-api) under the **MIT license**
  ([backend/brokers/LICENSE](backend/brokers/LICENSE)) — send contributions to that folder to the library repository (ultracat/korea-broker-api), not here.
- If you bring in someone else's code or material, state its source and license in the PR. Licenses that cannot be used together with AGPL-3.0 cannot be accepted.

## Documentation languages

- Public docs — `README.md`, `CHANGELOG.md`, `CLA.md` and `docs/user-manual.md` — are Korean originals, each with an English version
  next to it (`<name>.en.md`). If you change one, update its `.en.md` in the same PR.
- `CONTRIBUTING.md` and the `CLAUDE.md` files are English only.
- The `notes/` folders are Korean only.

## Security issues

Do not report security vulnerabilities as public Issues; use the repository's **Security → Report a vulnerability** (private report) instead.
