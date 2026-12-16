'use client';

import { joyTarget } from '@/domain/gifts/joy';
import { AdminFlow, type FlowStep } from '@/components/admin/flow/AdminFlow';
import { CheckField, Consequences, GuestPreview, TextField } from '@/components/admin/flow/fields';

export interface FundSummary {
  joyUrl?: string;
  id: string;
  title: string;
  description: string | null;
  active: boolean;
  sortOrder: number;
  origin: 'default' | 'admin';
}

interface Values extends Record<string, unknown> {
  title: string;
  description: string;
  shown: boolean;
  joyUrl: string;
}

/**
 * Add a fund, or edit what one says. Two steps: the words, then the card as a guest will see it.
 *
 * The id is made from the title for a new fund and never shown: it was the first field of the old
 * form ("Id (slug)"), and the only way to edit a fund was to retype its id exactly.
 */
export function FundFlow({ fund, takenIds, nextSort, label, variant = 'primary', rails, accessibleName }: { fund?: FundSummary; takenIds: string[]; /** Where a new fund goes: after the last one. */ nextSort?: number; label: string; variant?: 'primary' | 'ghost' | 'quiet'; rails: string[]; accessibleName?: string }) {
  const initial: Values = { joyUrl: fund?.joyUrl ?? '', title: fund?.title ?? '', description: fund?.description ?? '', shown: fund?.active ?? true };
  const steps: FlowStep<Values>[] = [
    {
      title: 'The words',
      lede: 'Say what the money is for, the way you would say it to a friend. Leave amounts out: the site never suggests one.',
      fields: ['title', 'description', 'joyUrl'],
      next: async ({ joyUrl }) => {
        if (joyUrl.trim() && !joyTarget(joyUrl.trim())) {
          return { errors: { joyUrl: 'Paste the Joy guest link for this fund, including its pid. Leave out passwords and other parameters.' } };
        }
      },
      render: (ctx) => (
        <>
          {!fund && !ctx.values.title && !ctx.values.description ? (
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn btn--secondary" onClick={() => ctx.set({ title: 'Dinner on our honeymoon', description: 'Treat us to a night out together on our first trip as newlyweds.' })}>Start with an experience</button>
              <button type="button" className="btn btn--secondary" onClick={() => ctx.set({ title: 'Our first dining table', description: 'Help us choose a table for our home. We’ll put your gift toward buying it together.' })}>Start with a specific gift</button>
            </div>
          ) : null}
          <TextField ctx={ctx} name="title" label="What it is for" hint="Try “Dinner on our honeymoon” or “Our first dining table”." />
          <TextField ctx={ctx} name="description" label="One line about it" optional hint="For a specific gift, explain that you’ll buy it together. For example, “Help us choose a table for our first home.”" />
          <div data-private="" className="ph-no-capture">
            <TextField ctx={ctx} name="joyUrl" type="url" inputMode="url" spellCheck={false} label="Joy fund link" optional
              hint="Open this fund in Joy’s guest view and paste its link. Clear the field to use your other ways to give. Never include a password." />
          </div>
        </>
      ),
      ready: (v) => v.title.trim().length > 0,
      readyHint: { field: 'title', message: 'Say what the money is for.' },
    },
    {
      title: 'Check and save',
      fields: ['shown'],
      render: (ctx) => (
        <>
          <GuestPreview>
            <p className="gs-card-preview__title">{ctx.values.title}</p>
            {ctx.values.description ? <p className="gs-card-preview__note">{ctx.values.description}</p> : null}
            {ctx.values.joyUrl.trim() ? (
              <p className="flow-hint">Contribute opens this fund on Joy in a new tab. Joy may ask for the wedding password.</p>
            ) : rails.length ? (
              <p className="gs-card-preview__buttons">
                {rails.map((r) => (
                  <span key={r} className="gs-card-preview__button gs-card-preview__button--quiet">
                    Give with {r}
                    <span aria-hidden="true"> ↗</span>
                  </span>
                ))}
              </p>
            ) : (
              <p className="flow-hint">Add a Joy link or set up another way to give to enable contributions.</p>
            )}
          </GuestPreview>
          <CheckField ctx={ctx} name="shown" label="Show this fund on Gifts" />
        </>
      ),
    },
  ];
  return (
    <AdminFlow<Values>
      secret
      id={`gifts:fund:${fund?.id ?? 'new'}`}
      title={fund ? `Edit ${fund.title}` : 'Add a fund'}
      trigger={{ label, variant, accessibleName }}
      initial={initial}
      steps={steps}
      submit={{
        label: fund ? 'Save fund' : 'Add a fund',
        capability: 'admin_upsert_gift_fund',
        success: 'Saved.',
        input: (v) => ({
          id: fund?.id ?? freeSlug(v.title, takenIds),
          title: v.title.trim(),
          ...(v.joyUrl.trim() !== initial.joyUrl ? { joyUrl: v.joyUrl.trim() || null } : {}),
          // Always sent: an emptied line clears it, which is what the preview on the last step showed.
          description: v.description.trim(),
          active: v.shown,
          // A new fund goes last; an edited one keeps its place (a save keeps what it leaves out).
          ...(fund ? {} : { sortOrder: nextSort }),
        }),
      }}
    />
  );
}

function freeSlug(title: string, taken: string[]): string {
  const base =
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56) || 'fund';
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
}

/**
 * A fund the couple added is deleted. A built-in one (honeymoon, home, adoption, next adventures)
 * cannot be: it is put back to its built-in words, place and "shown" instead, and the flow says
 * which of the two will happen. `builtIn` carries the built-in words for a built-in fund.
 */
export function DeleteFundFlow({ fund, builtIn }: { fund: Pick<FundSummary, 'id' | 'title' | 'active'>; builtIn: { title: string; description: string } | null }) {
  const reset = builtIn !== null;
  const act = reset ? `Reset ${fund.title}` : `Delete ${fund.title}`;
  return (
    <AdminFlow<{ confirmed: boolean }>
      id={`gifts:delete-fund:${fund.id}`}
      tone="danger"
      title={act}
      trigger={{ label: reset ? 'Reset' : 'Delete', variant: 'danger', accessibleName: act }}
      initial={{ confirmed: false }}
      steps={[
        {
          title: reset ? `Put ${fund.title} back as it was?` : `Delete ${fund.title}?`,
          fields: ['confirmed'],
          render: (ctx) => (
            <>
              <Consequences>
                {builtIn ? (
                  <>
                    <p>
                      {fund.title} is one of the built-in funds, so it is not deleted: its words go back to “{builtIn.title}: {builtIn.description}”, and it goes back to its built-in place in the list
                      {fund.active ? '' : ' and is no longer hidden'}.
                    </p>
                    <p>This clears your custom wording and any Joy link. To take it off the Gifts page, use Hide instead.</p>
                  </>
                ) : (
                  <>
                    <p>This removes {fund.title} and its link from the site. It does not change Joy or gifts already sent.</p>
                    <p>This cannot be undone; adding it again starts from nothing. To take it off the page for a while, use Hide instead.</p>
                  </>
                )}
              </Consequences>
              <CheckField ctx={ctx} name="confirmed" label={reset ? `Yes, put ${fund.title} back to the built-in words` : `Yes, delete ${fund.title}`} />
            </>
          ),
          ready: (v) => v.confirmed,
          readyHint: { field: 'confirmed', message: 'Tick the box to confirm.' },
        },
      ]}
      submit={{
        label: reset ? `Reset ${fund.title} to the built-in words` : `Delete ${fund.title}`,
        capability: 'admin_delete_gift_fund',
        success: builtIn ? `${builtIn.title} is back to its built-in words.` : `${fund.title} deleted.`,
        input: () => ({ id: fund.id }),
      }}
    />
  );
}
