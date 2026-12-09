import { createHash } from 'node:crypto';
import { readFile, stat, mkdir, writeFile, lstat } from 'node:fs/promises';
import { basename, resolve, join } from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { CliError } from '../io/errors.js';
import { imFrame, clickImSendButton } from './im-locators.js';
import { sleep } from './wait.js';

export interface ChatImage {
  url: string;
  width?: number;
  height?: number;
  localPath?: string;
  downloadError?: string;
}

const MAX_BYTES = 10 * 1024 * 1024;
export function imageType(data: Buffer): string | null {
  if (data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return 'jpg';
  if (/^GIF8[79]a$/.test(data.subarray(0, 6).toString())) return 'gif';
  if (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

export function imageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const u = new URL(value.startsWith('//') ? `https:${value}` : value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const imUploadHost = u.hostname === 'cbu-im.oss-accelerate.aliyuncs.com';
    if (!imUploadHost && !['alicdn.com', '1688.com', 'taobaocdn.com'].some(d => u.hostname === d || u.hostname.endsWith(`.${d}`))) return null;
    return u.href;
  } catch { return null; }
}

/** LWP image payloads use an image/photo object. Never treat text URLs as images. */
export function parseImages(content: Record<string, unknown>): ChatImage[] {
  const candidates = [content.image, content.photo];
  // Current web IM uploads arrive as custom type 7 with base64-encoded JSON.
  const custom = content.custom as Record<string, unknown> | undefined;
  if (content.contentType === 101 && custom?.type === 7 && typeof custom.data === 'string' && custom.data.length < 65536) {
    try {
      const payload = JSON.parse(Buffer.from(custom.data, 'base64').toString('utf8'));
      if (payload?.contentType === 'IMAGE') candidates.push(payload);
    } catch { /* Unknown custom payloads remain unparsed. */ }
  }
  const out: ChatImage[] = [];
  for (const value of candidates) {
    const entries = Array.isArray(value) ? value : [value];
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue;
      const p = entry as Record<string, unknown>;
      const url = imageUrl(p.originalUrl) ?? imageUrl(p.url) ?? imageUrl(p.picUrl);
      if (!url || out.some(i => i.url === url)) continue;
      const width = Number(p.width), height = Number(p.height);
      out.push({ url, ...(width > 0 && Number.isFinite(width) ? { width } : {}), ...(height > 0 && Number.isFinite(height) ? { height } : {}) });
    }
  }
  return out;
}

export async function loadImage(file: string): Promise<{ path: string; name: string; mimeType: string; buffer: Buffer }> {
  const path = resolve(file);
  try {
    const s = await stat(path);
    if (!s.isFile() || s.size === 0 || s.size > MAX_BYTES) throw new Error('Image must be a file between 1 byte and 10 MiB.');
    const buffer = await readFile(path);
    const type = imageType(buffer);
    if (!type || buffer.length > MAX_BYTES) throw new Error('Only PNG, JPEG, GIF and WebP images up to 10 MiB are supported.');
    return { path, name: basename(path), mimeType: `image/${type === 'jpg' ? 'jpeg' : type}`, buffer };
  } catch (e) {
    throw new CliError(2, 'BAD_IMAGE', `Cannot read image: ${(e as Error).message}`);
  }
}

export async function downloadImages(ctx: BrowserContext, images: ChatImage[], directory: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  for (const image of images) {
    let response;
    try {
      const url = imageUrl(image.url);
      if (!url) throw new Error('Unsupported image host or URL.');
      response = await ctx.request.get(url, { timeout: 30000, maxRedirects: 0 });
      if (!response.ok()) throw new Error(`HTTP ${response.status()}`);
      if (Number(response.headers()['content-length']) > MAX_BYTES) throw new Error('Image exceeds 10 MiB.');
      const body = await response.body();
      const type = imageType(body);
      if (!type || body.length > MAX_BYTES) throw new Error('Response is not a supported image up to 10 MiB.');
      const filename = `${createHash('sha256').update(body).digest('hex')}.${type}`;
      const path = join(resolve(directory), filename);
      try { await writeFile(path, body, { flag: 'wx' }); }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        const s = await lstat(path);
        if (!s.isFile() || s.isSymbolicLink() || !(await readFile(path)).equals(body)) throw new Error('Existing download path is not the expected image.');
      }
      image.localPath = path;
    } catch (e) { image.downloadError = (e as Error).message; }
    finally { await response?.dispose().catch(() => {}); }
  }
}

/** Upload once. Never retry an ambiguous submission. Website selectors need live acceptance. */
export async function sendChatImage(page: Page, file: string): Promise<{ path: string; verification: 'outgoing-image-visible' }> {
  const image = await loadImage(file);
  const frame = imFrame(page);
  const uploads = frame.locator('input[type="file"][accept*="image"]');
  if (await uploads.count() !== 1) throw new CliError(22, 'IMAGE_UPLOAD_NOT_FOUND', 'Expected one image upload control in the active IM frame.');
  const sent = frame.locator('.message-item.self .content img');
  const before = await sent.count();
  const input = frame.locator('pre.edit[contenteditable="true"]').first();
  if ((await input.innerText()).trim() || await input.locator('img').count()) {
    throw new CliError(2, 'IMAGE_DRAFT_NOT_EMPTY', 'Chat editor contains a draft; refusing to overwrite it.');
  }
  let clicked = false;
  try {
    await uploads.setInputFiles({ name: image.name, mimeType: image.mimeType, buffer: image.buffer });
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (await sent.count() > before) {
        const item = sent.nth(before).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " message-item ")][1]');
        if (await item.locator('[class*="fail"], [class*="error"]').count()) throw new Error('Image message shows a failure indicator.');
        if (!await item.locator('[class*="loading"], [class*="sending"]').count()) {
          return { path: image.path, verification: 'outgoing-image-visible' };
        }
      }
      // Some clients stage uploads in the editor; others send on file selection.
      if (!clicked && await input.locator('img[src^="https://"]').count()) {
        clicked = true;
        await clickImSendButton(page);
      }
      await sleep(250);
    }
    throw new Error('No new outgoing image was confirmed within 30 seconds.');
  } catch (e) {
    throw new CliError(24, 'IMAGE_SEND_UNCONFIRMED', `${(e as Error).message} Upload may already have submitted; inspect conversation before retrying.`);
  }
}
