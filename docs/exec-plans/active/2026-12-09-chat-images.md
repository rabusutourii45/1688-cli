# Chat image extension

Goal: extend the existing fork with seller image send/receive/download support.
Base: superjack2050/1688-cli, commit 5585466a2e5acf4dec7079048daf26533cac8ba2.

Implemented: additive image-only CLI options and offer targeting; local file
validation; one upload attempt with outgoing-DOM evidence; LWP image parsing;
conservative DOM enrichment; optional authenticated downloads; image-aware
watch deduplication; deterministic Node tests and usage/contract documentation.

Verification: ten focused Node tests pass locally, along with TypeScript
checking, CLI help, generated-context, agent-map and release metadata checks.
GitHub Actions run 48246342543 passed the complete pnpm agent-verify gate
for the initial implementation. The final commit is checked by the same CI.
Local dependency installation was restricted, so CI supplied the clean install
and full Vitest gate. Live seller acceptance remains pending; no merchant
message has been sent and the installed CLI has not been replaced.

Next: verify upload controls and actual LWP image
payloads using an explicitly designated test conversation and image. If a send
is uncertain, inspect its existing result before retrying. Do not claim live
acceptance based on mocked locators or build success.
