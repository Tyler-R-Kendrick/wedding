import { GiftChoices, GiftReturn, giftChoices } from '@/components/handoff/GiftChoices';
import { GiftFunds } from '@/components/handoff/GiftFunds';
import { GiftLinkCard } from '@/components/handoff/GiftLinkCard';
import { HandoffClickRecorder } from '@/components/handoff/HandoffClickRecorder';
import { ROUTES } from '@/domain/routes';
import type { ContentRecipe, GiftsProps } from '@/themes/content-types';
import { PreviewBanner } from '@/themes/shared/PreviewBanner';
import { kit } from '../kit';

const { Shell, Section, SectionHeading, Prose, Link, content } = kit;
const { PageHead } = content;

export const BotanicalGiftsPage: ContentRecipe<GiftsProps> = ({ data, frame }) => {
  const { registry, adventures, giving, both } = giftChoices(data);
  const funds = data.funds.length > 0;
  const empty = !giving && !registry.length;
  return (
    <Shell frame={frame} banner={<PreviewBanner lifecycle={frame.lifecycle} />}>
      {/* Records a hand-off when a gift link is clicked; the link works without it. */}
      <HandoffClickRecorder />
      <PageHead eyebrow={data.copy.eyebrow} title={data.copy.title} lede={data.copy.lede}>
        {both && <GiftChoices />}
      </PageHead>
      {giving && (
        <Section id="gifts-adventures" labelledBy="gifts-adventures-title" layout="split">
          <SectionHeading level={2} id="gifts-adventures-title" title={data.copy.adventureHeading} />
          <Prose>
            {funds && <GiftFunds data={data} />}
            {adventures.length > 0 && <p>{data.copy.adventureIntro}</p>}
            {adventures.map((l) => <GiftLinkCard key={l.id} link={l} />)}
          </Prose>
        </Section>
      )}
      {registry.length > 0 && (
        <Section ground="alt" id="gifts-registry" labelledBy="gifts-registry-title" layout="split">
          <SectionHeading level={2} id="gifts-registry-title" title={data.copy.registryHeading} />
          <Prose>
            <p>{data.copy.registryIntro}</p>
            {registry.map((l) => <GiftLinkCard key={l.id} link={l} />)}
            {both && <GiftReturn />}
          </Prose>
        </Section>
      )}
      <Section id="gifts-note">
        <Prose>
          {!empty && <p>{data.copy.handoffNote}</p>}
          {empty ? (
            <p>
              {data.copy.askIntro} <Link href={ROUTES.guestAsk}>{data.copy.askLabel}</Link>.
            </p>
          ) : null}
          <p>{data.copy.thanks}</p>
        </Prose>
      </Section>
    </Shell>
  );
};
