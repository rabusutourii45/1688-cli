# Chat image extension

Goal: extend the existing fork with seller image send/receive/download support.
Base: superjack2050/1688-cli, commit 5585466a2e5acf4dec7079048daf26533cac8ba2.

Implemented: additive image-only CLI options and offer targeting; local file
validation; one upload attempt with outgoing-DOM evidence; LWP image parsing;
conservative DOM enrichment; optional authenticated downloads; image-aware
watch deduplication; deterministic Node tests and usage/contract documentation.

Verification: nine focused tests, TypeScript typecheck, CLI help, generated
context freshness, agent map and release metadata checks pass locally. Full
default gate is pending:
this host lacks pnpm/Vitest, and direct terminal GitHub/npm network is restricted.
The GitHub-connected API can read/write repository code. Live seller send/receive
acceptance is still pending; no real merchant message has been sent.

Next: run the CI default gate; then verify upload controls and actual LWP image
payloads using an explicitly designated test conversation and image. If a send
is uncertain, inspect its existing result before retrying. Do not claim live
acceptance based on mocked locators or build success.
