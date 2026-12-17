import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rightsXmp } from '../../../scripts/stamp-photo-rights.mjs';
import { adventureMemorySeedSchema, crossReferenceProblems, editableSchemas, isPlaceholderText, loadContentSeed, PLACEHOLDER_MARKER, recommendationSeedSchema, storySectionSeedSchema } from '@/content';

import { BRIEF_SOURCE_ID } from '@/db/seed/sources';
import { SOURCE_KEYS } from '@/content/sources';

import renditions from '@/content/adventure-renditions.json';

const seed = loadContentSeed();

describe('content seed (facts from docs/design/brief.md only)', () => {
  it('keeps the brief’s identity stable when new authored sources are added', () => {
    expect(BRIEF_SOURCE_ID).toBe(SOURCE_KEYS.brief);
    expect(BRIEF_SOURCE_ID).not.toBe(SOURCE_KEYS['sara-feedback']);
  });

  it('validates against the zod schemas with provenance on every record', () => {
    const all = [...seed.story, ...seed.places, ...seed.adventures, ...seed.recommendations, ...seed.itineraries, ...seed.venueSpaces, ...seed.venueFacts, ...seed.operationalFields, ...seed.faq];
    expect(all.length).toBeGreaterThan(40);
    for (const r of all) {
      expect(r.sourceKey).toBeTruthy();
      expect(r.sourceType).toBeTruthy();
      expect(Date.parse(r.verifiedAt)).not.toBeNaN();
      expect(['TRUSTED_WEDDING', 'EXTERNAL_DATA']).toContain(r.trustClass);
      if (r.sourceType === 'official-web') expect(r.sourceUrl).toMatch(/^https:\/\//);
    }
  });

  it('takes a recommendation’s facts, each optional, and turns back ones the site could not show', () => {
    const base = seed.recommendations.find((r) => !r.placeholder)!;
    const facts = {
      priceLevel: 2, hours: 'Mo-Th 07:00-18:00; Fr,Sa 07:00-20:00; Su off', hoursNote: 'Shorter hours in winter.', reservations: 'walk-in', diets: ['vegetarian', 'vegan'],
      stepFree: false, setting: 'indoors', minAge: 21, factSources: ['https://www.example.com/visit'], factsCheckedAt: '2026-11-10',
    };
    const full = recommendationSeedSchema.safeParse({ ...base, ...facts });
    expect(full.success && full.data).toMatchObject(facts);
    // With none of them, the lists default to empty and the rest stay absent: not known.
    const bare = recommendationSeedSchema.safeParse({ ...base, priceLevel: undefined, hours: undefined, diets: undefined, factSources: undefined });
    expect(bare.success && bare.data).toMatchObject({ diets: [], factSources: [] });
    expect(bare.success && bare.data.priceLevel).toBeUndefined();
    expect(bare.success && bare.data.hours).toBeUndefined();
    expect(editableSchemas.recommendations).toBe(recommendationSeedSchema);

    const rejected = (over: Record<string, unknown>) => {
      const r = recommendationSeedSchema.safeParse({ ...base, ...facts, ...over });
      return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
    };
    for (const priceLevel of [0, 5, 1.5]) expect(rejected({ priceLevel }), String(priceLevel)).toEqual(['priceLevel']);
    for (const hours of ['9 to 5', 'Mon-Fri 09:00-17:00', 'Mo 25:00-26:00', '']) expect(rejected({ hours }), hours).toEqual(['hours']);
    expect(rejected({ reservations: 'sometimes' })).toEqual(['reservations']);
    expect(rejected({ diets: ['vegetarian', 'paleo'] })).toEqual(['diets.1']);
    expect(rejected({ stepFree: 'yes' })).toEqual(['stepFree']);
    expect(rejected({ setting: 'patio' })).toEqual(['setting']);
    for (const minAge of [0, 22, 18.5]) expect(rejected({ minAge }), String(minAge)).toEqual(['minAge']);
    expect(rejected({ factSources: ['http://www.example.com/visit'] })).toEqual(['factSources.0']);
    for (const factsCheckedAt of ['2026-11', 'November 10', '2026-13-01']) expect(rejected({ factsCheckedAt }), factsCheckedAt).toEqual(['factsCheckedAt']);
    // A note on the hours that is still a TODO makes the record a placeholder, like any other text.
    expect(rejected({ hoursNote: 'TODO(Tyler & Sara): holiday hours', placeholder: false })).toEqual(['placeholder']);
  });

  it('every opening-hours string in the seed can be read back to guests', () => {
    for (const r of seed.recommendations) if (r.hours) expect(recommendationSeedSchema.shape.hours.safeParse(r.hours).success, r.slug).toBe(true);
  });

  it('enforces the placeholder invariant: TODO text without placeholder: true is rejected', () => {
    const bad = storySectionSeedSchema.safeParse({ ...seed.story[0], paragraphs: ['TODO(Tyler & Sara): unfinished copy'], placeholder: false });
    expect(bad.success).toBe(false);
    const ok = storySectionSeedSchema.safeParse({ ...seed.story[0], paragraphs: ['TODO(Tyler & Sara): unfinished copy'], placeholder: true });
    expect(ok.success).toBe(true);
  });

  it('writing the memories preserves draft visibility and leaves personal accounts unattributed', () => {
    const briefOnly = seed.adventures.filter((a) => a.editedBy === 'seed:brief-2026-09-04' && a.slug !== 'starved-rock');
    expect(briefOnly).toHaveLength(7);
    for (const a of briefOnly) {
      expect(a.placeholder, a.slug).toBe(false);
      expect(a.memory.length, a.slug).toBeGreaterThan(0);
      expect(a.visibility, a.slug).toBe('private-draft');
    }
    const starved = seed.adventures.find((a) => a.slug === 'starved-rock')!;
    expect(starved.visibility).toBe('public');
    expect(starved.summary).toContain('I love you');
    // The outing is dated. The exact spot and the individual accounts remain unspecified.
    expect(starved.dateExact).toBe('2023-05-04');
    expect(starved.memory.join(' ')).toContain('French Canyon');
    expect(starved.saraMemory).toBeUndefined();
    expect(starved.tylerMemory).toBeUndefined();
  });

  it("every one of the couple's photos belongs to an adventure, with a written memory and no guessed map pin", () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'docs/content/adventure-photos.json'), 'utf8')) as { photos: { file: string | null; adventure: string; consent: string }[] };
    expect(manifest.photos).toHaveLength(61);
    const bySlug = new Map(seed.adventures.map((a) => [a.slug, a]));
    const files = new Set<string>();
    for (const m of manifest.photos) {
      const a = bySlug.get(m.adventure)!;
      expect(a, m.adventure).toBeDefined();
      const src = m.file ? `/assets/photos/adventures/${m.file}` : undefined;
      const pending = m.consent.startsWith('pending');
      if (pending) {
        // Anyone else in the frame agrees first (docs/ops/asset-licensing.md section 4): until then the
        // photo is not in the repo at all, not even as a file under public/, and its adventure is a draft.
        // A different, reviewed image may illustrate the same outing. The pending group file stays absent.
        for (const { src } of a.media) {
          if (!src) continue;
          expect(src.startsWith('/media/adventures/' + a.slug + '-'), a.slug).toBe(true);
          expect(Object.hasOwn(renditions, src), a.slug).toBe(true);
        }
        expect(m.file, a.slug).toBeNull();
        expect(a.visibility, a.slug).toBe('private-draft');
      } else {
        expect(a.media.some((x) => x.src === src), a.slug).toBe(true);
        expect(existsSync(join(process.cwd(), 'public', src!)), src).toBe(true);
        files.add(src!);
        // The brief's own drafts (the museum, the first farm visit) stay drafts with a photo added.
        const briefDraft = a.editedBy === 'seed:brief-2026-09-04' && a.slug !== 'starved-rock';
        expect(a.visibility, a.slug).toBe(briefDraft ? 'private-draft' : 'public');
      }
      expect(a.memory.length, a.slug).toBeGreaterThan(0);
      expect(a.memory.some(isPlaceholderText), a.slug).toBe(false);
      // A verified description can identify an outing without supplying GPS coordinates.
      if (!a.placeSlug && a.lat === undefined && a.lng === undefined) {
        expect(a.locationLabel, a.slug).toBeTruthy();
        expect(isPlaceholderText(a.locationLabel), a.slug).toBe(a.placeholder);
      }
    }
    const unresolved = seed.adventures.filter((a) => a.placeholder);
    expect(unresolved.map((a) => a.slug).sort()).toEqual(['photo-christmas-tree', 'photo-friends-at-home', 'photo-friends-mural']);
    for (const a of unresolved) {
      expect(a.visibility).toBe('private-draft');
      expect(a.dateExact).toBeUndefined();
    }
    for (const a of seed.adventures.filter((row) => row.slug.startsWith('photo-'))) {
      expect(a.lat, a.slug).toBeUndefined();
      expect(a.lng, a.slug).toBeUndefined();
    }
    // Only the manifest's files are published, and each once; the postcards' 800px copies
    // (scripts/photo-renditions.mjs) are of those files and no others.
    const published = [...files].map((f) => f.split('/').pop()).sort();
    const dir = join(process.cwd(), 'public/assets/photos/adventures');
    expect(readdirSync(dir).filter((f) => f !== '800').sort()).toEqual(published);
    for (const f of readdirSync(join(dir, '800'))) expect(published, `800/${f}`).toContain(f);
    // Every public adventure's title is its own, so its links and pins say which one they are.
    const titles = seed.adventures.filter((a) => a.visibility === 'public').map((a) => a.title);
    expect(new Set(titles).size).toBe(titles.length);
    // Homes are pinned to the neighbourhood (two decimals, about a kilometre), never to the door.
    for (const slug of ['new-years-eve-2023', 'new-years-eve-2024', 'new-years-eve-2025', 'fresno-2024-12-22', 'fresno-christmas-2025', 'ocean-beach-nj-2025-08-16', 'river-west-2025-08-24', 'door-county-2024-09-24']) {
      const a = bySlug.get(slug)!;
      expect(a.lat! * 100, slug).toBeCloseTo(Math.round(a.lat! * 100), 6);
      expect(a.lng! * 100, slug).toBeCloseTo(Math.round(a.lng! * 100), 6);
    }
  });

  it('every itinerary is a draft and the kit spaces say their capacities are the venue\'s own, unconfirmed', () => {
    expect(seed.itineraries.every((i) => i.draft)).toBe(true);
    expect(seed.itineraries.map((i) => i.bucket).sort()).toEqual(['2-3-h', '45-min', 'architecture', 'food-drink', 'friday-afternoon', 'saturday-morning', 'stay-inside-caa', 'with-kids']);
    expect(seed.venueSpaces).toHaveLength(4);
    for (const s of seed.venueSpaces) expect(s.capacities.note).toMatch(/venue's own figures.*not confirmed/);
  });

  it('the closed outlets are expired records; current outlets link to official pages checked today', () => {
    const milk = seed.operationalFields.find((o) => o.key === 'outlet.milk-room')!;
    const cherry = seed.operationalFields.find((o) => o.key === 'outlet.cherry-circle-room')!;
    expect(Date.parse(milk.validUntil!)).toBeLessThan(Date.parse('2025-03-02T00:00:00Z'));
    expect(Date.parse(cherry.validUntil!)).toBeLessThan(Date.parse('2024-05-02T00:00:00Z'));
    const current = seed.operationalFields.filter((o) => (o.kind === 'outlet' || o.kind === 'amenity') && !o.validUntil);
    expect(current.map((o) => o.label).sort()).toEqual(['Cindy\'s (rooftop)', 'Drawing Room', 'Fairgrounds', 'Game Room', 'Midōsuji', 'Shake Shack', 'The Ives', 'Topgolf Swing Suite']);
    for (const o of current) {
      expect(o.url).toMatch(/^https:\/\/www\.chicagoathletichotel\.com\//);
      expect(o.verifiedAt.startsWith('2026-09-05')).toBe(true);
    }
  });

  it('never publishes the historic-district designation date', () => {
    const district = seed.venueFacts.find((f) => f.slug === 'historic-district')!;
    // The date is reported inconsistently, so it is left out. That reason used to be the fact's
    // `note`, which Our Venue prints under the fact: an editor's note read by every guest.
    expect(district.statement).not.toMatch(/\b(19|20)\d{2}\b/);
    expect(district.note ?? '').not.toMatch(/\b(19|20)\d{2}\b/);
  });

  it('flags broken cross references and a why-layer without a memory', () => {
    const broken = { ...seed, adventures: seed.adventures.map((a, i) => (i === 0 ? { ...a, placeSlug: 'nowhere' } : a)) };
    expect(crossReferenceProblems(broken)).toEqual([expect.stringContaining('unknown place "nowhere"')]);
    const orphanWhy = { ...seed, recommendations: seed.recommendations.map((r, i) => (i === 0 ? { ...r, experienceSlug: undefined, whyWeShareThis: 'because' } : r)) };
    expect(crossReferenceProblems(orphanWhy).join('\n')).toMatch(/needs an experienceSlug/);
    expect(crossReferenceProblems(seed)).toEqual([]);
  });

  it('pairs each new adventure portrait with its JPEG and AVIF files and keeps group drafts private', () => {
    const sources = seed.adventures.flatMap((a) => a.media.map((m) => m.src));
    expect(Object.keys(renditions)).toHaveLength(18);
    for (const [src, size] of Object.entries(renditions)) {
      expect(sources).toContain(src);
      for (const width of new Set([size.small, size.width])) {
        for (const format of ['avif', 'jpg']) {
          const file = src.replace(/-\d+\.jpg$/, `-${width}.${format}`);
          expect(existsSync(join(process.cwd(), 'public', file)), file).toBe(true);
        }
      }
    }
  });

  it('combines same-day and same-trip photo memories into one adventure with several photos', () => {
    const alinea = seed.adventures.find((a) => a.slug === 'alinea-2026-02-13')!;
    expect(alinea.media).toHaveLength(3);
    expect(seed.adventures.some((a) => a.slug === 'alinea-2026-02-13-a')).toBe(false);
    const denmark = seed.adventures.find((a) => a.slug === 'copenhagen-denmark-2025')!;
    expect(denmark.media).toHaveLength(4);
    expect(denmark.dateApprox).toMatch(/24 June/);
  });

  it('placeholder marker helper', () => {
    expect(isPlaceholderText(`x ${PLACEHOLDER_MARKER} y`)).toBe(true);
    expect(isPlaceholderText('plain')).toBe(false);
    expect(adventureMemorySeedSchema.safeParse({ ...seed.adventures[0], slug: 'Bad Slug' }).success).toBe(false);
  });
});

describe("the couple's adventure photos", () => {
  it('are published without EXIF or GPS, carrying only the rights statement as XMP', async () => {
    const sharp = (await import('sharp')).default;
    const expected = rightsXmp();
    expect(expected).toContain('DMI-PROHIBITED');
    expect(expected).not.toMatch(/exif:|GPS|tiff:|xmp:CreateDate/i);
    const dir = join(process.cwd(), 'public/assets/photos/adventures');
    const { readdirSync: ls } = await import('node:fs');
    const files = ls(dir).filter((f) => f.endsWith('.webp'));
    expect(files).toHaveLength(47);
    // The postcards' 800px copies carry the same statement, and nothing else either.
    const copies = ls(join(dir, '800')).map((f) => `800/${f}`);
    expect(copies.length).toBeGreaterThan(0);
    for (const f of [...files, ...copies]) {
      const meta = await sharp(join(dir, f)).metadata();
      expect(meta.exif, f).toBeUndefined();
      // `npm run photos:stamp` writes it; nothing else (camera, date, place) may ride along.
      expect(meta.xmp?.toString('utf8'), f).toBe(expected);
      expect(Math.max(meta.width ?? 0, meta.height ?? 0), f).toBeLessThanOrEqual(1600);
    }
  });
});
