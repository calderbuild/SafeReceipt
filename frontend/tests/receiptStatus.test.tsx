import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { MyReceipts } from '../src/pages/MyReceipts';
import { ReceiptDetail } from '../src/pages/ReceiptDetail';
import { setLang } from '../src/lib/i18n';
import { addReceiptToUser, saveDigest } from '../src/lib/storage';
import { createCanonicalDigest } from '../src/lib/canonicalize';

vi.mock('../src/hooks/useWallet', () => ({ useWallet: () => ({ address: 'actor', isConnected: true }) }));

afterEach(() => { cleanup(); setLang('en'); localStorage.clear(); });

it.each([
  ['VERIFIED', 'Verified', '已验证', 'emerald', true],
  ['MISMATCH', 'Mismatch', '不一致', 'red', true],
  ['EXECUTED', 'Executed', '已执行', 'blue', true],
  ['CREATED', 'Created', '已创建', 'slate', false],
  [undefined, 'Created', '已创建', 'slate', false],
  ['unknown', 'Created', '已创建', 'slate', false],
] as const)('presents stored status %s in the V1 list and detail', (status, en, zh, color, inList) => {
  const digest = createCanonicalDigest({
    actionType: 'APPROVE', normalizedIntent: {}, riskScore: 0, rulesTriggered: [], liabilityNotice: '',
  });
  saveDigest('1', { ...digest, status });
  addReceiptToUser('actor', '1');
  render(<MemoryRouter initialEntries={['/receipts']}><Routes>
    <Route path="/receipts" element={<MyReceipts />} />
    <Route path="/receipt/:id" element={<ReceiptDetail />} />
  </Routes></MemoryRouter>);

  const row = screen.getByRole('link', { name: /#1/ });
  const badge = within(row).queryByText(en);
  if (inList) {
    expect(badge?.className).toBe(`px-2 py-0.5 rounded text-xs font-medium bg-${color}-500/20 text-${color}-400`);
  } else {
    expect(badge).toBeNull();
  }
  act(() => setLang('zh'));
  expect(within(row).queryByText(zh) !== null).toBe(inList);
  fireEvent.click(row);
  const heading = screen.getByRole('heading', { level: 1 });
  expect(within(heading).getByText(zh).className).toBe(`px-3 py-1 rounded-lg text-sm font-medium bg-${color}-500/20 text-${color}-400`);
  act(() => setLang('en'));
  expect(within(heading).getByText(en)).toBeDefined();
});
