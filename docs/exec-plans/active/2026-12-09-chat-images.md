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
Local dependency installation was restricted during the initial implementation,
so CI supplied the clean install and full Vitest gate.

2026-12-09 follow-up: saved diagnostics confirmed the target sidebar entry and
upload input. Exact visible sidebar selection now waits for asynchronous loading
and rejects ambiguity. Seller send errors capture the live page before closure,
and recovery preserves that artifact. Fixed the activation timeout argument.
One authorized PNG send succeeded; a separate read returned its server message
ID, and downloading the custom type 7 image produced the original SHA-256.
Real custom payloads use base64 JSON and the specific Alibaba IM OSS bucket.
No second send was performed. Raw seller/account evidence remains local only.

Local verification: TypeScript, 190 Vitest tests across 30 suites, 11 image
checks, generated docs, map and release checks pass. Full agent-verify is blocked
on Windows by the existing fix-bin-mode suite (CRLF shebang import syntax);
Linux CI run [48250769354](https://github.com/rabusutourii45/1688-cli/actions/runs/48250769354)
passed the complete agent-verify gate (193 Vitest tests and 11 image checks)
for implementation commit 1e2381d. Lockfile mirror tarball URLs
were changed to their npm registry metadata URLs, preserving versions/integrity,
so the local supply-chain verification now passes without disabling policies.

Remaining acceptance: a fresh seller-originated image and continuous watch
receipt need a natural incoming sample (the checked histories had none). Both
directions are covered by deterministic custom payload tests. The global
installed CLI remains unchanged; this fork is available from its source build.
