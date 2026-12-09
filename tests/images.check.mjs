import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { imageUrl, imageType, parseImages, loadImage, downloadImages, sendChatImage } from '../dist/session/im-images.js';
import { parseOneWsMessage, messageKey } from '../dist/commands/seller-messages.js';
import { execute } from '../dist/commands/seller-chat.js';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9mQAAAAASUVORK5CYII=', 'base64');
const url = 'https://cbu01.alicdn.com/img/example.png';

test('image URLs restrict schemes, credentials, ports and hosts', () => {
  assert.equal(imageUrl('//cbu01.alicdn.com/img/a.png'), 'https://cbu01.alicdn.com/img/a.png');
  for (const value of ['http://cbu01.alicdn.com/a', 'https://alicdn.com.evil.test/a', 'https://127.0.0.1/a', 'file:///etc/passwd', 'https://user:pass@alicdn.com/a', 'https://alicdn.com:8080/a']) assert.equal(imageUrl(value), null);
});
test('structured image and photo payloads preserve URL/dimensions and deduplicate', () => {
  assert.deepEqual(parseImages({ image: { url, width: 12, height: 34 }, photo: { url } }), [{ url, width: 12, height: 34 }]);
  assert.deepEqual(parseImages({ text: { content: url } }), []);
});
test('LWP images remain images, recalled messages omitted, text unchanged', () => {
  const base = { messageId: '77', createAt: 1000, extension: { sender_nick: 'cnalichnbuyer' } };
  const m = parseOneWsMessage({ message: { ...base, content: { contentType: 2, image: { url } } } }, 'buyer');
  assert.equal(m.kind, 'image'); assert.equal(m.isMine, true); assert.equal(m.messageId, '77'); assert.equal(m.card.image, url); assert.equal(m.images[0].url, url);
  assert.equal(parseOneWsMessage({ recallFeature: { code: 'recalled' }, message: base }, 'buyer'), null);
  assert.equal(parseOneWsMessage({ message: { ...base, content: { contentType: 1, text: { content: 'hello' } } } }, 'buyer').content, 'hello');
  assert.equal(parseOneWsMessage({ message: { ...base, content: { contentType: 2 } } }, 'buyer').kind, 'image');
});
test('watch fallback distinguishes different images with identical timestamps', () => {
  const m = { time: 'same', sender: 'seller', content: '', kind: 'image' };
  assert.notEqual(messageKey({ ...m, images: [{ url }] }), messageKey({ ...m, images: [{ url: url + '2' }] }));
  assert.equal(messageKey({ ...m, messageId: 'server-id' }), 'server-id');
});

test('live custom type 7 images decode for both directions and only trust the IM bucket', () => {
  const url = 'https://cbu-im.oss-accelerate.aliyuncs.com/webim/fixture.png';
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64');
  const content = { contentType: 101, custom: { type: 7, data: encode({ contentType: 'IMAGE', url, width: 0, height: 0 }) } };
  for (const sender of ['buyer', 'seller']) {
    const result = parseOneWsMessage({ message: { content, extension: { sender_nick: `cnalichn${sender}` } } }, 'buyer');
    assert.equal(result.kind, 'image'); assert.equal(result.isMine, sender === 'buyer');
    assert.deepEqual(result.images, [{ url }]);
  }
  assert.equal(imageUrl('https://other.oss-accelerate.aliyuncs.com/a.png'), null);
  assert.equal(imageUrl('https://cbu-im.oss-accelerate.aliyuncs.com.evil.test/a.png'), null);
  assert.deepEqual(parseImages({ ...content, custom: { type: 7, data: 'broken' } }), []);
  assert.deepEqual(parseImages({ ...content, custom: { type: 7, data: encode({ contentType: 'FILE', url }) } }), []);
  assert.deepEqual(parseImages({ ...content, custom: { type: 8, data: content.custom.data } }), []);
});
test('local image validation rejects wrong bytes, folders and oversize', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'im-test-'));
  try {
    const file = join(dir, 'a.png'); await writeFile(file, png);
    assert.equal((await loadImage(file)).mimeType, 'image/png'); assert.equal(imageType(png), 'png');
    await writeFile(file, 'not an image'); await assert.rejects(loadImage(file), /Only PNG/);
    await assert.rejects(loadImage(dir), /must be a file/);
    await writeFile(file, Buffer.alloc(10 * 1024 * 1024 + 1)); await assert.rejects(loadImage(file), /10 MiB/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('authenticated image downloads save bytes, reuse exact files and expose per-image failures', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'im-download-')); let disposed = 0;
  const ctx = { request: { get: async (received, opts) => {
    assert.equal(opts.maxRedirects, 0); assert.equal(received, url);
    return { ok: () => true, headers: () => ({}), body: async () => png, dispose: async () => { disposed++; } };
  } } };
  try {
    const images = [{ url }, { url: 'https://localhost/private' }];
    await downloadImages(ctx, images, dir);
    assert.deepEqual(await readFile(images[0].localPath), png); assert.match(images[1].downloadError, /Unsupported/);
    const again = [{ url }]; await downloadImages(ctx, again, dir); assert.equal(again[0].localPath, images[0].localPath); assert.equal(disposed, 2);
    await writeFile(images[0].localPath, 'wrong'); const bad = [{ url }]; await downloadImages(ctx, bad, dir); assert.match(bad[0].downloadError, /not the expected/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('HTTP failures do not produce local paths', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'im-http-'));
  try {
    const images = [{ url }]; await downloadImages({ request: { get: async () => ({ ok: () => false, status: () => 403, dispose: async () => {} }) } }, images, dir);
    assert.equal(images[0].localPath, undefined); assert.equal(images[0].downloadError, 'HTTP 403');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
function fakePage({ uploadError = false, draft = '', staged = false } = {}) {
  let uploads = 0, clicks = 0, sent = 1, pending = false;
  const empty = { count: async () => 0 };
  const input = { innerText: async () => draft, locator: selector => ({ count: async () => selector.includes('https') && pending ? 1 : 0 }) };
  const frame = { locator: selector => {
    if (selector.startsWith('input[type')) return { count: async () => 1, setInputFiles: async () => { uploads++; if (uploadError) throw new Error('connection lost'); if (staged) pending = true; else sent++; } };
    if (selector.startsWith('.message-item')) return { count: async () => sent, nth: () => ({ locator: () => ({ locator: () => empty }) }) };
    if (selector.startsWith('pre.edit')) return { first: () => input };
    if (selector.startsWith('button.send')) return { first: () => ({ click: async () => { clicks++; pending = false; sent++; } }) };
    throw new Error(selector);
  } };
  return { page: { frameLocator: () => frame }, counts: () => ({ uploads, clicks }) };
}
test('auto-send upload is not clicked again; staged upload is sent exactly once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'im-send-')); const file = join(dir, 'a.png'); await writeFile(file, png);
  try {
    for (const staged of [false, true]) {
      const fake = fakePage({ staged }); const result = await sendChatImage(fake.page, file);
      assert.equal(result.verification, 'outgoing-image-visible'); assert.deepEqual(fake.counts(), { uploads: 1, clicks: staged ? 1 : 0 });
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('uncertain upload is not retried and existing draft is not overwritten', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'im-uncertain-')); const file = join(dir, 'a.png'); await writeFile(file, png);
  try {
    const uncertain = fakePage({ uploadError: true }); await assert.rejects(sendChatImage(uncertain.page, file), /inspect conversation before retrying/); assert.equal(uncertain.counts().uploads, 1);
    const draft = fakePage({ draft: 'unsent text' }); await assert.rejects(sendChatImage(draft.page, file), /draft/); assert.equal(draft.counts().uploads, 0);
    await assert.rejects(execute({}, { image: file, message: 'caption', myLoginId: 'buyer', searchNames: ['seller'] }), /separate commands/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('missing upload control fails without selecting any file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'im-control-')); const file = join(dir, 'a.png'); await writeFile(file, png);
  try {
    for (const count of [0, 2]) {
      const page = { frameLocator: () => ({ locator: () => ({ count: async () => count }) }) };
      await assert.rejects(sendChatImage(page, file), /Expected one image upload control/);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
