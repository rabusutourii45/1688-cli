import type { FrameLocator, Locator, Page } from 'playwright';
import { CliError } from '../io/errors.js';

export function imFrame(page: Page): FrameLocator {
  return page.frameLocator('iframe[src*="def_cbu_web_im_core"]');
}

export async function findImInput(page: Page): Promise<Locator> {
  const input = imFrame(page).locator('pre.edit[contenteditable="true"]').first();
  try {
    await input.waitFor({ state: 'visible', timeout: 20000 });
    return input;
  } catch {
    throw new CliError(
      22,
      'STABLE_LOCATOR_NOT_FOUND',
      'Could not locate 旺旺 IM chat input.',
      {
        category: 'locator',
        locatorDescription: 'wangwang chat input',
        locatorStrategies: ['iframe def_cbu_web_im_core >> pre.edit[contenteditable=true]'],
        currentUrl: page.url(),
        retryable: true,
      },
    );
  }
}

export async function clickConversationByName(
  page: Page,
  names: string[],
): Promise<string | null> {
  const frame = imFrame(page);
  const deadline = Date.now() + 10000;
  do {
    for (const name of names) {
      if (!name) continue;
      const matches = frame.locator('.conversation .name').filter({ hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) });
      const visibleItems: Locator[] = [];
      for (let i = 0; i < await matches.count(); i++) {
        const candidate = matches.nth(i);
        if (await candidate.isVisible()) visibleItems.push(candidate);
      }
      if (visibleItems.length > 1) throw new CliError(29, 'SELLER_AMBIGUOUS', `Multiple visible conversations match "${name}"; use an order or offer target.`);
      const item = visibleItems[0];
      if (!item) continue;
      try {
        await item.click({ timeout: 5000 });
        return name;
      } catch (e) {
        throw new CliError(
          14,
          'STABLE_LOCATOR_BLOCKED',
          `Located 旺旺 conversation "${name}", but it was not clickable: ${(e as Error).message}`,
          {
            category: 'locator',
            locatorDescription: 'wangwang sidebar conversation',
            locatorStrategies: names.map((n) => `iframe .conversation .name exact=${n}`),
            currentUrl: page.url(),
            retryable: true,
          },
        );
      }
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  } while (Date.now() < deadline);
  return null;
}

export async function waitForConversationActivated(
  page: Page,
  matchedName: string | null,
  args: { orderId?: string },
): Promise<void> {
  const activated = await page
    .waitForFunction(
      () => {
        const iframe = document.querySelector<HTMLIFrameElement>(
          'iframe[src*="def_cbu_web_im_core"]',
        );
        const body = iframe?.contentDocument?.body?.innerText ?? '';
        return !/您尚未选择联系人/.test(body) && body.length > 50;
      },
      undefined,
      { timeout: 25000 },
    )
    .then(() => true)
    .catch(() => false);
  if (!activated) {
    throw new CliError(
      26,
      'CONVERSATION_NOT_SELECTED',
      `Conversation panel did not activate for ${matchedName}. ` +
        (args.orderId
          ? `OrderId ${args.orderId} was passed but conversation never opened.`
          : 'Sidebar click did not switch to conversation.'),
      {
        category: 'locator',
        locatorDescription: 'wangwang active conversation panel',
        locatorStrategies: ['iframe body text does not contain 您尚未选择联系人'],
        currentUrl: page.url(),
        retryable: true,
      },
    );
  }
}

export async function clickImSendButton(page: Page): Promise<void> {
  const button = imFrame(page).locator('button.send-btn:has-text("发送")').first();
  try {
    await button.click({ force: true, timeout: 5000 });
  } catch (e) {
    throw new CliError(
      14,
      'STABLE_LOCATOR_BLOCKED',
      `Located 旺旺 send button, but it was not clickable: ${(e as Error).message}`,
      {
        category: 'locator',
        locatorDescription: 'wangwang send button',
        locatorStrategies: ['iframe button.send-btn:has-text("发送")'],
        currentUrl: page.url(),
        retryable: true,
      },
    );
  }
}

export async function waitForMessageSent(
  page: Page,
  message: string,
): Promise<void> {
  const sent = await page
    .waitForFunction(
      (msg) => {
        const iframe = document.querySelector<HTMLIFrameElement>(
          'iframe[src*="def_cbu_web_im_core"]',
        );
        const doc = iframe?.contentDocument;
        if (!doc) return false;
        const edit = doc.querySelector<HTMLElement>(
          'pre.edit[contenteditable="true"]',
        );
        const editText = (edit?.innerText ?? '').replace(/\s+/g, '');
        if (editText.length === 0) return true;
        const body = doc.body?.innerText ?? '';
        return body.includes(msg);
      },
      message,
      { timeout: 10000 },
    )
    .then(() => true)
    .catch(() => false);
  if (!sent) {
    throw new CliError(
      24,
      'SEND_UNCONFIRMED',
      'Send clicked but neither input cleared nor message appeared in scrollback.',
    );
  }
}
