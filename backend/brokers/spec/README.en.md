# spec — copies of the brokers' official specs

[한국어](README.md) | English

## Contents

- `watch.json` — the list of broker APIs being watched
- `snapshots/` — excerpts of the brokers' official specs and `*-live.json` response-shape records (field names and shapes only, no values)
- `kis-catalog.json` — excerpts of the examples in KIS's `koreainvestment/open-trading-api` repository

## Commands

- `npm run spec:check` — check the watched APIs for spec changes
- `npm run spec:update` — update the snapshots of changed specs
- `npm run spec:types` — generate types from the snapshots (`src/**/*Spec.gen.ts`, and `src/liveFields.gen.ts` from the response-shape records)
- `npm run kis:verify` — verify the KIS example catalog
- `npm run kis:catalog` — update the KIS example catalog
- `npm run kis:types` — generate types from the KIS catalog

## Rights

The materials in this folder are excerpts from each broker's official documentation and specs; they are **not covered by the MIT
license, and the rights belong to the respective brokers** (see NOTICE). They are used only for spec-change monitoring and tests,
and the `spec/` folder is not included in the npm package.

For the full monitoring procedure, see [`../notes/명세감시.en.md`](../notes/명세감시.en.md).
