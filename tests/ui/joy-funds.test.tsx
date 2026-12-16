import { render, screen } from '@testing-library/react';
import { it, expect } from 'vitest';
import { GiftFunds } from '@/components/handoff/GiftFunds';
import { GIFTS_COPY } from '@/domain/gifts/copy';

it('opens each exact Joy fund in a new tab without a payment rail or click tracking', () => {
  const url = 'https://withjoy.com/sample/registry?pid=00000000-0000-4000-8000-00000000000';
  const funds = ['Home', 'Travel', 'Dinner'].map((title, i) => ({
    id: title.toLowerCase(), title, description: null, links: [], joyUrl: i === 2 ? undefined : url + (i + 1),
  }));
  render(<GiftFunds data={{ copy: GIFTS_COPY, funds, rails: [] }} />);
  const buttons = screen.getAllByRole('link', { name: /Contribute/ });
  expect(buttons).toHaveLength(2);
  buttons.forEach((button, i) => {
    expect(button.getAttribute('href')).toBe(funds[i]?.joyUrl);
    expect(button.getAttribute('target')).toBe('_blank');
    expect(button.getAttribute('rel')).toContain('noopener noreferrer');
    expect(button.hasAttribute('data-private')).toBe(true);
    expect(button.hasAttribute('data-record-capability')).toBe(false);
  });
  expect(screen.getByRole('link', { name: /Set up contributions for Dinner/ }).getAttribute('href')).toBe('/admin/gifts#fund-dinner');
  expect(screen.queryByText(/Preview only|check memo/)).toBeNull();
});
