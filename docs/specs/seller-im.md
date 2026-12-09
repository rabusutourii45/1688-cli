# Seller IM

Seller IM commands cover pre-sale inquiry and post-sale follow-up through
Wangwang/1688 chat.

## Commands

```bash
1688 seller inquire <offerId> <message>
1688 seller chat <orderId|loginId> <message>
1688 seller messages --offer <offerId>
1688 seller messages <orderId|loginId>
1688 seller messages ... --watch
1688 inbox
```

## Safety

Sending messages contacts real suppliers. Follow `docs/SAFETY.md` before
sending agent-authored text.

## Agent Requirements

- Preserve line-delimited JSON in watch mode.
- Deduplicate messages by server-side `messageId` when available.
- Preserve `kind` and `card` fields so agents can distinguish text, offer
  cards, order cards, images, and auto replies.
- Keep order/offer scoped conversations attached to the right context.

## Chat images (fork extension)

```bash
# Existing conversation or order-scoped chat. No order card is sent for an image.
1688 seller send-image seller_login_id ./photo.png
1688 seller send-image 123456789012345678 ./photo.jpg
# Resolve the seller from an offer and open that offer-scoped conversation.
1688 seller send-image 123456789012 ./photo.png --offer
# Equivalent image-only chat option; text and image are separate commands.
1688 seller chat seller_login_id --image ./photo.png
# Read image URLs, optionally download the image bytes. Also works with --watch.
1688 seller messages seller_login_id --download-images ./received
1688 seller messages --offer 123456789012 --watch --download-images ./received
```

PNG, JPEG, GIF and WebP are accepted up to 10 MiB. Local file content is checked
before resolving a seller or sending anything. Image-only commands do not send
an extra order/product card. Image submission uses the inline executor to avoid
retrying an ambiguous daemon transport failure. Existing chat drafts are preserved.

`image.verification: "outgoing-image-visible"` means a new outgoing image was
observed in the chat without a visible sending/failure indicator. It does **not**
mean the seller read it or that server delivery was independently confirmed.
`IMAGE_SEND_UNCONFIRMED` can occur after submission: inspect the conversation
before retrying. A missing/ambiguous upload control fails before file selection.

Received image messages retain `kind: "image"` and `card.image`, and add
`images: [{url, width?, height?, localPath?, downloadError?}]`. WebSocket image
payloads and DOM fallback are supported. Missing structured URLs are enriched
only when timestamp and direction identify one DOM image message unambiguously.
Unsupported payloads can still have `kind: "image"` with no downloadable URL.

Downloads use the browser session request context, HTTPS Alibaba image hosts,
no redirects, and content-hash filenames. One failed download does not discard
the conversation. Watch mode downloads baseline images but emits only new
messages; repeated URLs reuse files with identical bytes. DOM dedup uses image
URLs as well as time/sender/text; identical images without server IDs can still
be indistinguishable when sent in the same second.

Current web IM uploads also use custom type 7 messages with base64 JSON
(`contentType: "IMAGE"`). These are parsed directly, including the exact
`cbu-im.oss-accelerate.aliyuncs.com` upload bucket; arbitrary OSS buckets are
not accepted. Sidebar targets use exact visible conversation names and wait
up to 10 seconds for asynchronous loading; ambiguous names fail before upload.

### Validation and current limits

`npm run test:images` builds the CLI and runs deterministic Node tests. They
cover parsing, validation, download failures, watch keys, auto-send/staged-send
behavior and uncertain-submission handling. On 2026-12-09, one explicitly
authorized PNG was sent through the live web UI, read back in a new session,
and downloaded with an identical SHA-256 hash. The send itself still reports
only outgoing DOM evidence. The two checked histories contained no incoming
seller image, so new incoming-image and watch delivery remain pending live
acceptance; both directions of custom type 7 parsing have deterministic tests.
Use `BB1688_NO_DAEMON=1` when testing a
source checkout alongside an installed version; reload the selected daemon
after installing this fork so reads use the new parser.
