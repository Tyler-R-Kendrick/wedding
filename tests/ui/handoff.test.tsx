import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfirmationCard } from '@/components/handoff/ConfirmationCard';
import { ExternalHandoffCard } from '@/components/handoff/ExternalHandoffCard';
import { GiftsPageRecipe, TransportationPageRecipe } from '@/components/handoff/page-recipes';
import { ReservationHandoffCard } from '@/components/handoff/ReservationHandoffCard';
import { UnavailableCard } from '@/components/handoff/UnavailableCard';
import { PLACEHOLDER_LABEL } from '@/components/provenance';
import { FORBIDDEN_GIFT_WORDS, GIFTS_COPY, giftsStatement } from '@/domain/gifts/copy';
import { DEFAULT_RESERVATION_VENUES } from '@/domain/reservations/repo';
import { CONTACT_ROUTE, venueView } from '@/domain/reservations/service';
import { TRANSPORTATION_TOPICS } from '@/domain/transport/content';
import { THEME_IDS } from '@/themes/registry';

const handoff = { provider: 'zola', providerDisplayName: 'Zola', label: 'Continue securely with Zola', url: 'https://www.zola.com/registry/x', host: 'www.zola.com', opensNewTab: true, disclosure: 'You will leave our site.' };

afterEach(cleanup);

describe('handoff cards', () => {
  it('names the provider, opens safely in a new tab, and prints the URL', () => {
    render(<ExternalHandoffCard heading="Our wishlist" handoff={handoff} placeholder testMode />);
    const link = screen.getByRole('link', { name: /Continue securely with Zola/ });
    expect(link.getAttribute('href')).toBe(handoff.url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');
    expect(screen.getByText(/via Zola/)).toBeTruthy();
    expect(screen.getByText(/Test mode/)).toBeTruthy();
    // The placeholder note is the shared component now, not a hand-rolled <p> whose only "this is
    // a note" signal was an `sr-only` word. Assert the contract a machine can check — the visible
    // stamp naming the couple, plus role and data attribute — rather than one sentence's wording.
    expect(screen.getByText(`${PLACEHOLDER_LABEL}:`)).toBeTruthy();
    expect(document.querySelector('[data-placeholder="true"][role="note"]')).toBeTruthy();
    expect(document.querySelector('.print\\:block')?.textContent).toBe(handoff.url);
    expect(document.querySelector('[data-handoff-host]')?.getAttribute('data-handoff-host')).toBe('www.zola.com');
  });

  it('renders the honest unavailable rung with the contact route, never a fake button', () => {
    // Through `venueView`, not a hand-built view object: the built-in placeholder row's NAME is
    // `TODO(Tyler & Sara): a restaurant we love` and the card prints the name as its <h3>, so a
    // view assembled by hand in the test would have proved nothing about what a guest reads.
    const venue = venueView(DEFAULT_RESERVATION_VENUES.find((v) => v.id === 'placeholder-restaurant')!);
    render(<ReservationHandoffCard option={{ venue, rung: 'unavailable', canCommit: false, unavailable: { message: 'Not yet. Ask us.', contactRoute: CONTACT_ROUTE } }} />);
    expect(screen.queryByRole('link', { name: /Continue|Reserve/ })).toBeNull();
    expect(CONTACT_ROUTE).toBe('/guests/ask-us');
    expect(screen.getByRole('link', { name: 'Ask us' }).getAttribute('href')).toBe('/guests/ask-us');
    expect(screen.getByText(/not bookable here yet/)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('a restaurant we love');
    expect(screen.getByText(`${PLACEHOLDER_LABEL}:`)).toBeTruthy();
    expect(document.body.textContent ?? '').not.toContain('TODO(');
    // With no route given, the card still sends the guest to Ask Us on the portal, never the old public page.
    render(<UnavailableCard heading="X" message="m" />);
    const askLinks = screen.getAllByRole('link', { name: 'Ask us' });
    expect(askLinks.length).toBeGreaterThan(1);
    for (const link of askLinks) expect(link.getAttribute('href')).toBe('/guests/ask-us');
  });

  it('Your ride shows a guest their own ride benefit and nothing else: getting around is on Travel & Stay', () => {
    // The page used to repeat the airport, train and valet topics under the benefit, with the
    // couple's unfinished notes among them. It is the benefit alone now, in every design; the page
    // itself sends a guest who has none to Travel & Stay before this recipe is reached.
    const benefit = { entitlementId: 'ent-1', program: 'ride-home', status: 'unavailable' as const, statusMessage: 'Ride claims open closer to the day.', amountNote: null, validityNote: '11pm to 2am after the reception', geofenceNote: null, verifiedAt: null };
    for (const theme of THEME_IDS) {
      const { container, unmount } = render(
        <TransportationPageRecipe theme={theme} data={{ signedIn: true, signInRoute: '/transportation', benefits: [benefit], topics: TRANSPORTATION_TOPICS.map((t) => ({ ...t, paragraphs: [...t.paragraphs] })) }} />,
      );
      expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent), theme).toEqual(['Your ride']);
      expect(container.querySelector('#ride-benefit'), theme).toBeTruthy();
      expect(container.querySelectorAll('[data-benefit-status="unavailable"]'), theme).toHaveLength(1);
      const text = container.textContent ?? '';
      expect(text, theme).toContain('Ride claims open closer to the day.');
      expect(text, theme).toContain('11pm to 2am after the reception');
      expect(text, theme).toContain('To be confirmed');
      // The topics the capability still returns are not printed here, nor any of their facts.
      for (const topic of TRANSPORTATION_TOPICS) {
        expect(text, `${theme}: ${topic.id}`).not.toContain(topic.title);
        for (const paragraph of topic.paragraphs) expect(text, `${theme}: ${topic.id}`).not.toContain(paragraph);
      }
      expect(text, theme).not.toMatch(/O’Hare|\$84\/night|71 E Madison|Blue Line/);
      // No directions and no hotel link: the only links are the two pages that answer everything else.
      expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href')), theme).toEqual(['/guests/travel#getting-around', '/guests/ask-us']);
      expect(text, theme).not.toContain('TODO(');
      expect(text, theme).not.toMatch(/backlog\s+[A-Z]{1,2}-\d/i);
      expect(container.querySelector('[data-placeholder="true"]'), theme).toBeNull();
      unmount();
    }
  });

  it('confirmation card lists what is being agreed to', () => {
    render(
      <ConfirmationCard title="Claim your ride benefit" rows={[{ label: 'Amount', value: 'To be confirmed' }]} disclosure="Once only.">
        <button type="button">Confirm and claim</button>
      </ConfirmationCard>,
    );
    expect(screen.getByRole('heading', { level: 3, name: 'Claim your ride benefit' })).toBeTruthy();
    expect(screen.getByText('Amount')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm and claim' })).toBeTruthy();
  });

  it('gifts recipe frames "next adventures", names each provider, and never says cash fund or donate', () => {
    const link = { ...handoff, id: 'r', kind: 'registry' as const, note: null, placeholder: false, origin: 'admin' as const, verifiedAt: null };
    render(<GiftsPageRecipe data={{ copy: GIFTS_COPY, statement: giftsStatement({ registry: 1, adventures: 1 }), links: [link, { ...link, id: 'a', kind: 'adventure-fund' as const, providerDisplayName: 'Joy', provider: 'withjoy' }], funds: [], rails: [] }} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Help us with our next adventures');
    expect(screen.getByRole('link', { name: 'Shop our wishlist' }).getAttribute('href')).toBe('#gifts-registry');
    expect(screen.getByRole('link', { name: 'Back to gift choices' })).toBeTruthy();
    expect(screen.getByText(/via Zola/)).toBeTruthy();
    expect(screen.getByText(/via Joy/)).toBeTruthy();
    const text = document.body.textContent ?? '';
    for (const re of FORBIDDEN_GIFT_WORDS) expect(text).not.toMatch(re);
    expect(document.querySelectorAll('input')).toHaveLength(0); // never a checkout form
  });

  it('offers one contact link and no dead choices for an empty or placeholder-only list', () => {
    const pending = { ...handoff, id: 'draft', kind: 'registry' as const, note: null, placeholder: true, origin: 'placeholder' as const, verifiedAt: null };
    render(<GiftsPageRecipe data={{ copy: GIFTS_COPY, statement: '', links: [pending], funds: [], rails: [] }} />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'ask us' }).getAttribute('href')).toBe('/guests/ask-us');
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('keeps a specific gift contribution separate from shopping and shows the check memo', () => {
    render(<GiftsPageRecipe data={{
      copy: GIFTS_COPY, statement: '', links: [],
      funds: [{ id: 'table', title: 'Our first dining table', description: 'We’ll choose it together.', links: [] }],
      rails: [{ rail: 'check', displayName: 'Check by mail', mode: 'direct', fee: 'No fee.', source: { url: '/gifts', verifiedAt: '2026-09-22' }, recipientName: null, instructions: 'Mail it to the couple.', needsInvitation: false }],
    }} />);
    fireEvent.click(screen.getByText('Contribute'));
    expect(screen.getByText(/include “Our first dining table”/)).toBeTruthy();
    expect(screen.getByText('Mail it to the couple.')).toBeTruthy();
    expect(screen.queryByText(GIFTS_COPY.registryHeading)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('offers a single private MyRegistry link without an embedded list or importer', () => {
    const url = 'https://www.myregistry.com/wedding-registry/example/123';
    const link = { ...handoff, url, host: 'www.myregistry.com', provider: 'myregistry', label: 'Our list', id: 'r', kind: 'registry' as const, note: null, placeholder: false, origin: 'admin' as const, verifiedAt: '2026-01-01T00:00:00Z' };
    render(<GiftsPageRecipe data={{ copy: GIFTS_COPY, statement: '', links: [link], funds: [], rails: [] }} />);
    const outbound = screen.getByRole('link', { name: 'Preview MyRegistry as a guest (opens in a new tab)' });
    expect(outbound.getAttribute('href')).toBe(url);
    expect(outbound.getAttribute('target')).toBe('_blank');
    expect(outbound.getAttribute('rel')).toContain('noopener noreferrer');
    expect(outbound.getAttribute('data-record-capability')).toBe('open_gift_link');
    expect(outbound.getAttribute('data-record-input')).toBe(JSON.stringify({ linkId: 'r' }));
    expect(outbound.closest('[data-private].ph-no-capture')).toBeTruthy();
    expect(document.querySelectorAll('a[href*="myregistry.com"]')).toHaveLength(1);
    expect(document.querySelector('iframe, object, embed, textarea, input, select, [download], img')).toBeNull();
    expect(screen.queryByRole('button', { name: /wishlist|gift photos/i })).toBeNull();
  });

  it('gifts of money: one button per app on each fund, fees said plainly, personal details gated', () => {
    const venmo = (fund: string) => ({ rail: 'venmo' as const, provider: 'venmo', providerDisplayName: 'Venmo', label: 'Give with Venmo', url: `https://venmo.com/Sara-Tyler?txn=pay&note=${encodeURIComponent(fund)}`, host: 'venmo.com', opensNewTab: true, disclosure: 'This opens Venmo.' });
    const source = { url: 'https://venmo.com/resources/our-fees/', verifiedAt: '2026-09-22' };
    render(
      <GiftsPageRecipe
        data={{
          copy: GIFTS_COPY,
          statement: '',
          links: [],
          funds: [
            { id: 'honeymoon', title: 'Our honeymoon', description: 'Toward the first trip of our married life.', links: [venmo('Our honeymoon')] },
            { id: 'home', title: 'Our home', description: null, links: [venmo('Our home')] },
          ],
          rails: [
            { rail: 'zelle', displayName: 'Zelle', mode: 'direct', fee: 'Zelle itself charges no fee.', source, recipientName: null, instructions: null, needsInvitation: true },
            { rail: 'venmo', displayName: 'Venmo', mode: 'link', fee: 'Venmo adds 3% if you pay with a credit card.', source, recipientName: 'Sara + Tyler', instructions: null, needsInvitation: false },
          ],
        }}
      />,
    );
    expect(document.querySelector('details[open]')).toBeNull();
    const sections = [...document.querySelectorAll('section')];
    expect(sections[0]?.querySelector('[data-gift-funds]')).toBeTruthy();
    const panels = document.querySelectorAll('summary');
    fireEvent.click(panels[0]!);
    expect(panels[0]?.parentElement?.hasAttribute('open')).toBe(true);
    const buttons = document.querySelectorAll<HTMLAnchorElement>('[data-record-capability="open_gift_fund"]');
    expect(buttons).toHaveLength(2);
    // Same visible label on every fund, so the accessible name carries which fund it is for.
    expect(buttons[0]!.textContent).toContain('toward Our honeymoon');
    expect(buttons[1]!.getAttribute('href')).toContain('note=Our%20home');
    expect(buttons[0]!.getAttribute('rel')).toContain('noopener');
    expect(buttons[0]!.dataset.recordCapability).toBe('open_gift_fund');
    expect(screen.getAllByRole('heading', { name: 'Ways to send it' })).toHaveLength(2);
    expect(screen.getAllByText(GIFTS_COPY.needsInvitation)).toHaveLength(2);
    expect(screen.getAllByText(/Venmo adds 3%/)).toHaveLength(2);
    expect(screen.getByText(/include “Our honeymoon”/)).toBeTruthy();
    // With a way to give, the "still to come" note for this section is gone.
    expect(document.body.textContent).not.toContain(GIFTS_COPY.adventurePending);
    const text = document.body.textContent ?? '';
    for (const re of FORBIDDEN_GIFT_WORDS) expect(text).not.toMatch(re);
    expect(document.querySelectorAll('input, form')).toHaveLength(0);
  });
});
