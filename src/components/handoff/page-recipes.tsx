import { GiftChoices, GiftReturn, giftChoices } from '@/components/handoff/GiftChoices';
import Link from 'next/link';
import type { TransportationOptions } from '@/capabilities/get_my_transportation_options';
import type { GiftLinks } from '@/capabilities/list_gift_links';
import { ClaimBenefitFlow } from './ClaimBenefitFlow';
import { GiftFunds } from './GiftFunds';
import { GiftLinkCard } from './GiftLinkCard';
import { HandoffClickRecorder } from './HandoffClickRecorder';
import { RedemptionCard } from './RedemptionCard';
import { GuestCard, GuestSection } from '@/themes/guest';
import type { ThemeId } from '@/themes/types';

/**
 * PageRecipe seam. Pages fetch theme-agnostic data through capabilities and render a recipe;
 * the theme engine (Swarm B) supplies themed recipes with the same `PageData` props and
 * replaces these plain server components at integration. Tokens only; no raw colours or fonts.
 */
export interface TransportationPageData extends TransportationOptions {
  /** Sign-in route for anonymous visitors (the identity swarm's claim flow). */
  signInRoute: string;
}

export interface PageRecipe<D> {
  (props: { data: D }): React.JSX.Element;
}

/** A recipe that renders the active design's own sections and cards, so it needs to know which. */
export interface ThemedPageRecipe<D> {
  (props: { data: D; theme: ThemeId }): React.JSX.Element;
}

const SECTION = 'mx-auto w-full max-w-[42rem] px-5 py-10';

export const TransportationPageRecipe: ThemedPageRecipe<TransportationPageData> = ({ data, theme }) => {
  const claimable = data.benefits.filter((b) => b.status === 'eligible' || b.status === 'failed');
  const claimed = data.benefits.filter((b) => b.status === 'claimed');
  const other = data.benefits.filter((b) => !claimable.includes(b) && !claimed.includes(b));
  // `page` and `page__title` are the guest kit (`components/rsvp/recipes.css`); the SECTIONS and
  // CARDS are the active design's own (`themes/<id>/guest.tsx`). `.sec` gave every section a 1px
  // full-width rule and a left-aligned heading, which Gilded Hour's DESIGN.md contradicts and
  // Conservatory's forbids by name — and it looked identical under both designs, which is what an
  // independent review measured here as zero themed elements inside `<main>`.
  return (
    <div className="page">
      <HandoffClickRecorder />
      <header>
        <h1 className="page__title">Your ride</h1>
        <p className="page__lede">A ride benefit on your invitation. It is personal to you, so the code or link below is yours alone.</p>
      </header>

      <GuestSection theme={theme} id="ride-benefit" index={0} title="Your ride home">
        {claimed.map((b) => (
          <RedemptionCard key={b.entitlementId} benefit={b} />
        ))}
        {claimable.map((b) => (
          <div key={b.entitlementId} data-benefit-status={b.status}>
            <GuestCard theme={theme} title="A ride benefit is waiting for you">
            <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1">
              <dt className="text-primary">Amount</dt>
              <dd>{b.amountNote ?? 'To be confirmed'}</dd>
              <dt className="text-primary">Valid</dt>
              <dd>{b.validityNote ?? 'To be confirmed'}</dd>
              <dt className="text-primary">Area</dt>
              <dd>{b.geofenceNote ?? 'To be confirmed'}</dd>
            </dl>
            <p className="mt-3 measure">{b.statusMessage}</p>
            <ClaimBenefitFlow entitlementId={b.entitlementId} program={b.program} />
            </GuestCard>
          </div>
        ))}
        {other.map((b) => (
          <div key={b.entitlementId} data-benefit-status={b.status}>
            <GuestCard theme={theme} title="Ride benefit">
              {/* A benefit waiting on ride claims to open is still the guest's: say what it is. */}
              {b.status === 'unavailable' ? (
                <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1">
                  <dt className="text-primary">Amount</dt>
                  <dd>{b.amountNote ?? 'To be confirmed'}</dd>
                  <dt className="text-primary">Valid</dt>
                  <dd>{b.validityNote ?? 'To be confirmed'}</dd>
                  <dt className="text-primary">Area</dt>
                  <dd>{b.geofenceNote ?? 'To be confirmed'}</dd>
                </dl>
              ) : null}
              <p className="measure">{b.statusMessage}</p>
            </GuestCard>
          </div>
        ))}
      </GuestSection>

      {/* Trains, taxis, parking and directions are on Travel & Stay, once: this page used to repeat
          them under four more headings, which is how the same Blue Line sentence came to be on the
          site three times. */}
      <footer className="wp-guest-foot">
        <p className="hint">
          Trains, taxis and parking are on{' '}
          <Link className="underline underline-offset-4" href="/guests/travel#getting-around">
            Your Trip
          </Link>
          . Questions?{' '}
          <Link className="underline underline-offset-4" href="/guests/ask-us">
            Ask us
          </Link>
          .
        </p>
      </footer>
    </div>
  );
};

export type GiftsPageData = GiftLinks;

export const GiftsPageRecipe: PageRecipe<GiftsPageData> = ({ data }) => {
  const { registry, adventures, giving, both } = giftChoices(data);
  const funds = data.funds.length > 0;
  const empty = !giving && !registry.length;
  return (
    <main id="main" className="bg-neutral text-primary">
      <HandoffClickRecorder />
      <header className={SECTION}>
        <h1 className="text-3xl leading-tight">{data.copy.title}</h1>
        <p className="mt-4 measure text-lg">{data.copy.lede}</p>
        {both && <GiftChoices />}
      </header>
      {giving && (
        <section className={SECTION} aria-labelledby="gifts-adventures">
          <h2 id="gifts-adventures" className="text-2xl scroll-mt-24">{data.copy.adventureHeading}</h2>
          {funds && <GiftFunds data={data} />}
          {adventures.length > 0 && <p className="mt-3 measure">{data.copy.adventureIntro}</p>}
          {adventures.map((l) => <GiftLinkCard key={l.id} link={l} />)}
        </section>
      )}
      {registry.length > 0 && (
        <section className={SECTION} aria-labelledby="gifts-registry">
          <h2 id="gifts-registry" className="text-2xl scroll-mt-24">{data.copy.registryHeading}</h2>
          <p className="mt-3 measure">{data.copy.registryIntro}</p>
          {registry.map((l) => <GiftLinkCard key={l.id} link={l} />)}
          {both && <GiftReturn />}
        </section>
      )}
      <footer className={SECTION}>
        {!empty && <p className="measure hint">{data.copy.handoffNote}</p>}
        {empty ? (
          <p className="mt-4 measure">
            {data.copy.askIntro}{' '}
            <Link className="underline underline-offset-4" href="/guests/ask-us">
              {data.copy.askLabel}
            </Link>
            .
          </p>
        ) : null}
        <p className="mt-6 text-lg">{data.copy.thanks}</p>
      </footer>
    </main>
  );
};
