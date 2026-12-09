import { describe, it, expect, vi } from 'vitest';
import type { Page } from 'playwright';
import { clickConversationByName } from '../src/session/im-locators.js';

function fakeSidebar(rows: { name: string; visible: boolean }[], delayed = false) {
  const clicks: number[] = [];
  let scans = 0;
  const page = { frameLocator: () => ({ locator: (selector: string) => {
    expect(selector).toBe('.conversation .name');
    return { filter: ({ hasText }: { hasText: RegExp }) => {
      const matches = rows.map((r, index) => ({ ...r, index })).filter(r => hasText.test(r.name));
      return { count: async () => delayed && scans++ === 0 ? 0 : matches.length,
        nth: (i: number) => ({ isVisible: async () => matches[i].visible,
          click: async () => { clicks.push(matches[i].index); } }) };
    } };
  } }) } as unknown as Page;
  return { page, clicks };
}

describe('seller sidebar targeting', () => {
  it('skips hidden duplicates and partial seller names, escaping regex characters', async () => {
    const { page, clicks } = fakeSidebar([
      { name: 'shop[1]', visible: false }, { name: 'shop[1] other', visible: true },
      { name: 'shop[1]', visible: true },
    ]);
    expect(await clickConversationByName(page, ['shop[1]'])).toBe('shop[1]');
    expect(clicks).toEqual([2]);
  });
  it('waits for an asynchronously loaded sidebar', async () => {
    vi.useFakeTimers();
    try {
      const { page, clicks } = fakeSidebar([{ name: 'shop', visible: true }], true);
      const result = clickConversationByName(page, ['shop']);
      await vi.advanceTimersByTimeAsync(300);
      expect(await result).toBe('shop'); expect(clicks).toEqual([0]);
    } finally { vi.useRealTimers(); }
  });
  it('rejects two visible exact matches without clicking either', async () => {
    const { page, clicks } = fakeSidebar([{ name: 'shop', visible: true }, { name: 'shop', visible: true }]);
    await expect(clickConversationByName(page, ['shop'])).rejects.toMatchObject({ code: 'SELLER_AMBIGUOUS' });
    expect(clicks).toEqual([]);
  });
});
