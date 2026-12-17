import { loadContentSeed } from '@/content';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createCapabilityContext, invoke } from '@/capabilities';
import { findAdventures, getStory, getVenueFacts, listAdventures, listItineraries, markContentVerified, saveContentRecord, searchWeddingInformationStatic, showAdventure, showVenueRoom } from '@/capabilities/content';
import { searchWeddingInformation } from '@/capabilities/search_wedding_information';
import { newId } from '@/contracts/ids';
import type { AdminPrincipal, Entitlement, GuestPrincipal, Principal } from '@/contracts/principal';
import { getDb } from '@/db/client';
import { CONTENT_TABLES, PROVENANCE_COLUMN_NAMES, contentRevisions, knowledgeRecords } from '@/db/schema';
import { seedContent } from '@/db/seed/content';
import { listAuditEvents } from '@/lib/audit';
import { eq } from 'drizzle-orm';

const anonymous: Principal = { kind: 'anonymous' };
const guest: GuestPrincipal = { kind: 'guest', authIdentityId: 'a' as never, guestId: 'g1' as never, householdId: 'h1' as never, actsFor: ['g1' as never], entitlements: new Set(['view_event']), authenticatedAt: new Date().toISOString(), sessionId: 's1' };
const admin = (entitlements: Entitlement[] = ['admin_content']): AdminPrincipal => ({ kind: 'admin', authIdentityId: 'a' as never, adminId: 'adm1' as never, roles: new Set(['owner']), entitlements: new Set(entitlements), authenticatedAt: new Date().toISOString(), sessionId: 's2' });

const ctxFor = (
  principal: Principal,
  surface: 'ui' | 'ai' | 'webmcp' = 'ui',
  extra: { idempotencyKey?: string; requestId?: string; now?: Date } = {},
) => createCapabilityContext({ principal, requestId: extra.requestId ?? `req-${newId()}`, surface, idempotencyKey: extra.idempotencyKey, now: extra.now });

describe('content schema', () => {
  it('every content table carries the ADR-0011 provenance columns', async () => {
    const db = await getDb();
    for (const table of Object.keys(CONTENT_TABLES)) {
      const result = await db.execute(sql`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${table}`);
      const rows = (Array.isArray(result) ? result : (result as { rows: { column_name: string }[] }).rows) as { column_name: string }[];
      const names = rows.map((r) => r.column_name);
      for (const c of PROVENANCE_COLUMN_NAMES) expect(names, `${table}.${c}`).toContain(c);
    }
  });
});

describe('story + adventures visibility', () => {
  it('get_story returns seven chapters with public-route citations', async () => {
    const r = await invoke(getStory, await ctxFor(anonymous, 'ai'), {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.data.sections.map((s) => s.chapter)).toEqual(['met', 'connection', 'relationship', 'love', 'future', 'engagement', 'marriage']);
    const met = r.value.data.sections[0]!;
    // guestText sets typographer's quotes on the way out; the record keeps what was typed.
    expect(met.paragraphs[0]?.text).toContain('Allison and Jamie');
    expect(met.paragraphs.every((p) => !p.placeholder)).toBe(true);
    for (const s of r.value.sources) {
      expect(s.url).toMatch(/^\/our-story#/);
      expect(s.url).not.toMatch(/^\/docs\//);
    }
  });

  it('get_story carries merged chapters; timeline stations are folded into story sections', async () => {
    const r = await invoke(getStory, await ctxFor(anonymous, 'ai'), {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { timeline, sections } = r.value.data;
    expect(timeline).toEqual([]);
    const met = sections.find((s) => s.slug === 'how-we-met')!;
    expect(met.media.map((m) => m.src)).toContain('/media/timeline/our-allison-and-jamies-wedding-1080.jpg');
    expect(met.paragraphs.some((p) => p.text.includes('Allison and Jamie'))).toBe(true);
    const connection = sections.find((s) => s.slug === 'the-connection')!;
    expect(connection.media.map((m) => m.src)).toEqual([
      '/media/timeline/our-museum-of-ice-cream-1152.jpg',
      '/media/timeline/our-richardson-farm-1152.jpg',
      '/media/timeline/our-michael-jordans-steakhouse-1152.jpg',
      '/media/timeline/our-food-tastings-1152.jpg',
      '/media/timeline/our-gardening-together-1152.jpg',
    ]);
    const love = sections.find((s) => s.slug === 'love')!;
    expect(love.media.map((m) => m.src)).toEqual([
      '/media/timeline/our-madison-waterfront-1152.jpg',
      '/media/timeline/our-starved-rock-1152.jpg',
    ]);
    expect(love.paragraphs.some((p) => p.text.includes('I love you'))).toBe(true);
    expect(r.value.sources.some((s) => s.url === '/our-story#love')).toBe(true);
    for (const s of sections) for (const media of s.media) if (media.src) expect(media.src).toMatch(/^\/media\/timeline\/[a-z0-9-]+-\d+\.jpg$/);
  });

  it('projects merged love chapter into the concierge corpus without TODOs', async () => {
    const rows = await (await getDb()).select().from(knowledgeRecords);
    const chapter = rows.find((k) => k.id.startsWith('story_sections:') && k.route === '/our-story#love');
    expect(chapter?.content).toContain('I love you');
    expect(rows.some((k) => k.id.startsWith('timeline_moments:') && k.content.includes('TODO'))).toBe(false);
  });

  it('private-draft memories never leak to anonymous, guests, or the AI surface (even for admins)', async () => {
    const forAnon = await invoke(listAdventures, await ctxFor(anonymous), {});
    const forGuest = await invoke(listAdventures, await ctxFor(guest), {});
    const forAdminAi = await invoke(listAdventures, await ctxFor(admin(), 'ai'), {});
    const forAdminMcp = await invoke(listAdventures, await ctxFor(admin(), 'webmcp'), {});
    const forAdminUi = await invoke(listAdventures, await ctxFor(admin()), {});
    const forAdminNoEnt = await invoke(listAdventures, await ctxFor(admin(['admin_audit'])), {});
    const seeded = loadContentSeed().adventures;
    const publicSlugs = seeded.filter((a) => a.visibility === 'public').map((a) => a.slug).sort();
    const draftSlugs = seeded.filter((a) => a.visibility === 'private-draft').map((a) => a.slug);
    // The brief's drafts plus the photos that show someone who has not agreed to be on the site yet.
    expect(draftSlugs).toEqual(expect.arrayContaining(['museum-of-ice-cream', 'allison-and-jamies-wedding', 'libertyville-2024-09-21']));
    expect(publicSlugs).toContain('starved-rock');
    for (const r of [forAnon, forGuest, forAdminAi, forAdminMcp, forAdminNoEnt]) {
      expect(r.ok ? 'ok' : JSON.stringify(r.error)).toBe('ok');
      if (!r.ok) return;
      const slugs = r.value.data.items.map((i) => i.slug);
      // The UI lists them all; the AI surfaces get the newest dozen, never a draft.
      if (r === forAnon || r === forGuest || r === forAdminNoEnt) expect([...slugs].sort()).toEqual(publicSlugs);
      else {
        expect(slugs.length).toBe(Math.min(12, publicSlugs.length));
        expect(r.value.data.matching).toBe(publicSlugs.length);
      }
      for (const s of slugs) expect(publicSlugs).toContain(s);
      expect(r.value.data.total).toBe(publicSlugs.length);
      for (const d of draftSlugs) expect(r.value.data.items.some((i) => i.slug === d)).toBe(false);
    }
    expect(forAdminUi.ok && forAdminUi.value.data.items.length).toBe(seeded.length);
  });

  it('show_adventure hides drafts as not_found and shows the dated Starved Rock outing without attributed recollections', async () => {
    const hidden = await invoke(showAdventure, await ctxFor(guest), { slug: 'museum-of-ice-cream' });
    expect(!hidden.ok && hidden.error.code).toBe('not_found');
    const adminSees = await invoke(showAdventure, await ctxFor(admin()), { slug: 'museum-of-ice-cream' });
    expect(adminSees.ok).toBe(true);
    const r = await invoke(showAdventure, await ctxFor(anonymous, 'ai'), { slug: 'starved-rock' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = r.value.data;
    expect(d.summary.text).toContain('I love you');
    expect(d.dateLabel?.text).toBe('2023-05-04');
    expect(d.placeholder).toBe(false);
    expect(d.memory[0]?.text).toContain('French Canyon');
    expect(d.memory.some((m) => m.placeholder)).toBe(false);
    expect(d.saraMemory).toBeUndefined();
    expect(d.tylerMemory).toBeUndefined();
    expect(d.place?.name).toBe('Starved Rock State Park');
    expect(d.related.map((x) => x.slug)).toEqual(['starved-rock-state-park']);
    const rec = d.related[0]!;
    expect(rec.why?.experienceSlug).toBe('starved-rock');
    expect(rec.handoffs.directions?.url).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\//);
    expect(rec.handoffs.directions?.label).toContain('Google Maps');
    expect(r.value.sources.map((s) => s.url)).toContain('/our-adventures/starved-rock');
    expect(r.value.sources.map((s) => s.url)).toContain('https://dnr.illinois.gov/parks/park.starvedrock.html');
  });
});

describe('share an adventure', () => {
  it('the why-we-share layer follows the memory\'s visibility', async () => {
    const anon = await invoke(findAdventures, await ctxFor(anonymous), { slug: 'museum-of-ice-cream' });
    expect(!anon.ok && anon.error.code).toBe('unauthenticated');
    const signedIn = await invoke(findAdventures, await ctxFor(guest), { slug: 'museum-of-ice-cream' });
    expect(signedIn.ok && signedIn.value.data.items[0]!.why).toBeUndefined();
    const adm = await invoke(findAdventures, await ctxFor(admin()), { slug: 'museum-of-ice-cream' });
    expect(adm.ok && adm.value.data.items[0]!.why?.experienceSlug).toBe('museum-of-ice-cream');
    const ai = await invoke(findAdventures, await ctxFor(admin(), 'ai'), { slug: 'museum-of-ice-cream' });
    expect(ai.ok && ai.value.data.items[0]!.why).toBeUndefined();
    // A public memory's "why" reaches a signed-in guest's assistant; an anonymous caller gets none
    // of the guide, public memory or not.
    const starved = await invoke(findAdventures, await ctxFor(guest, 'ai'), { slug: 'starved-rock-state-park' });
    expect(starved.ok && starved.value.data.items[0]!.why?.text.text).toContain('I love you');
    const starvedAnon = await invoke(findAdventures, await ctxFor(anonymous, 'ai'), { slug: 'starved-rock-state-park' });
    expect(!starvedAnon.ok && starvedAnon.error.code).toBe('unauthenticated');
    expect(JSON.stringify(starvedAnon)).not.toContain('I love you');
  });

  it('filters and composes a plan inside a time budget; drafts stay labelled', async () => {
    const r = await invoke(findAdventures, await ctxFor(guest), { interests: ['architecture', 'walk'], maxMinutes: 60 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.data.plan?.totalMinutes).toBeLessThanOrEqual(60);
    expect(r.value.data.plan?.stops[0]?.recommendation.slug).toBe('caa-self-guided-tour');
    expect(r.value.data.items.find((i) => i.slug === 'caa-self-guided-tour')?.draft).toBe(true);
    expect(r.value.data.items.find((i) => i.slug === 'caa-explore')?.draft).toBe(false);
    // Operational freshness uses wall-clock `now`; pin a date shortly after the link-check seed.
    const inside = await invoke(findAdventures, await ctxFor(guest, 'ui', { now: new Date('2026-09-10T12:00:00Z') }), { insideCaa: true });
    expect(inside.ok && inside.value.data.items.every((i) => i.interests.includes('inside-caa'))).toBe(true);
    const cindys = inside.ok ? inside.value.data.items.find((i) => i.slug === 'cindys-rooftop') : undefined;
    expect(cindys?.operational?.url).toBe('https://www.chicagoathletichotel.com/restaurants/cindys/');
    expect(cindys?.operational?.provenance.freshness).toBe('fresh');
    expect(cindys?.handoffs.official?.url).toBe('https://www.chicagoathletichotel.com/restaurants/cindys/');
    const kids = await invoke(findAdventures, await ctxFor(guest), { kids: true, maxMinutes: 120 });
    expect(kids.ok && kids.value.data.plan?.stops.every((s) => s.recommendation.kidFriendly !== false)).toBe(true);
    const ai = await invoke(findAdventures, await ctxFor(guest, 'ai'), {});
    expect(ai.ok && ai.value.data.items.length).toBeLessThanOrEqual(12);
    // The guide is for invited guests: every filter is refused to an anonymous caller, on every surface.
    for (const surface of ['ui', 'ai', 'webmcp'] as const) {
      for (const filter of [{}, { insideCaa: true }, { interests: ['architecture'] }]) {
        const refused = await invoke(findAdventures, await ctxFor(anonymous, surface), filter);
        expect(!refused.ok && refused.error.code, `${surface} ${JSON.stringify(filter)}`).toBe('unauthenticated');
      }
    }
  });

  it('lists the eight itinerary buckets as drafts with resolved stops', async () => {
    const r = await invoke(listItineraries, await ctxFor(guest, 'ai'), {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.data.itineraries.map((i) => i.bucket)).toEqual(['45-min', '2-3-h', 'friday-afternoon', 'saturday-morning', 'with-kids', 'architecture', 'food-drink', 'stay-inside-caa']);
    const short = r.value.data.itineraries[0]!;
    expect(short.stops.map((s) => s.recommendation.slug)).toEqual(['caa-self-guided-tour', 'millennium-park-walk']);
    expect(short.totalMinutes).toBe(45);
    expect(r.value.data.itineraries.every((i) => i.draft)).toBe(true);
    const friday = r.value.data.itineraries.find((i) => i.bucket === 'friday-afternoon')!;
    expect(friday.placeholder).toBe(true);
    expect(friday.intro?.placeholder).toBe(true);
  });

  it('refuses the itineraries to an anonymous caller on every surface', async () => {
    for (const surface of ['ui', 'ai', 'webmcp'] as const) {
      const r = await invoke(listItineraries, await ctxFor(anonymous, surface), {});
      expect(!r.ok && r.error.code, surface).toBe('unauthenticated');
      expect(JSON.stringify(r), surface).not.toMatch(/itineraries|caa-self-guided-tour/);
    }
  });
});

describe('CAA docent', () => {
  it('cites history, marks kit capacities, hides closed outlets from guests, and shows them expired to admins', async () => {
    const r = await invoke(getVenueFacts, await ctxFor(guest, 'ai'), {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = r.value.data;
    expect(d.history.map((h) => h.statement)).toContain('Built in 1893 for the private Chicago Athletic Association.');
    expect(d.history.find((h) => h.slug === 'historic-district')!.statement).not.toMatch(/\d{4}/);
    expect(d.spaces.map((s) => s.slug)).toEqual(['white-city-ballroom', 'madison-ballroom', 'stagg-court', 'the-tank']);
    expect(d.spaces[0]!.capacities).toMatchObject({ ceremony: 220, reception: 300 });
    // The note read "Kit figure - verify with the planner before publishing as fact." until
    // this commit: an instruction addressed to the couple, rendered to guests on /our-venue.
    // The guarantee it was protecting is that the numbers are marked as the venue's own,
    // unconfirmed figures - so assert that, and that the note is no longer a task for someone.
    for (const space of d.spaces) {
      const note = space.capacities.note ?? '';
      expect(note).toMatch(/venue's own figures/i);
      expect(note).toMatch(/not confirmed/i);
      expect(note).not.toMatch(/\bverify\b|before publishing/i);
    }
    expect(d.roomsNotConfirmed.placeholder).toBe(true);
    const outletLabels = d.outlets.map((o) => o.label);
    expect(outletLabels).toContain("Cindy's (rooftop)");
    expect(outletLabels).not.toContain('Milk Room');
    expect(outletLabels).not.toContain('Cherry Circle Room');
    for (const o of d.outlets) {
      expect(o.provenance.verifiedAt).toBeTruthy();
      expect(o.provenance.external).toBe(true);
    }
    const valet = d.gettingHere.find((g) => g.key === 'valet.entrance')!;
    expect(valet.value).toBe('71 E Madison');
    expect(valet.provenance.url).toBe('https://www.chicagoathletichotel.com/about/faq/');
    const rate = d.gettingHere.find((g) => g.key === 'valet.event-rate')!;
    expect(rate.placeholder).toBe(false);
    expect(rate.value).toBe('$84/night');
    expect(r.value.sources.every((s) => !s.url?.startsWith('/docs/'))).toBe(true);

    const ignored = await invoke(getVenueFacts, await ctxFor(guest), { includeExpired: true });
    expect(ignored.ok && ignored.value.data.outlets.map((o) => o.label)).not.toContain('Milk Room');
    const adm = await invoke(getVenueFacts, await ctxFor(admin()), { includeExpired: true });
    expect(adm.ok).toBe(true);
    if (!adm.ok) return;
    const milk = adm.value.data.outlets.find((o) => o.label === 'Milk Room')!;
    expect(milk.expired).toBe(true);
    expect(milk.provenance.freshness).toBe('expired');
  });

  it('show_venue_room returns one space and the rooms-not-confirmed placeholder', async () => {
    const r = await invoke(showVenueRoom, await ctxFor(guest), { slug: 'stagg-court' });
    expect(r.ok && r.value.data.space.lookForThis.length).toBeGreaterThan(0);
    expect(r.ok && r.value.data.roomsNotConfirmed.placeholder).toBe(true);
    const missing = await invoke(showVenueRoom, await ctxFor(guest), { slug: 'grand-ballroom' });
    expect(!missing.ok && missing.error.code).toBe('not_found');
  });

  it('keeps the venue from an anonymous caller: no facts, no room, and no hint of which rooms exist', async () => {
    for (const surface of ['ui', 'ai', 'webmcp'] as const) {
      const facts = await invoke(getVenueFacts, await ctxFor(anonymous, surface), {});
      expect(!facts.ok && facts.error.code, surface).toBe('unauthenticated');
      expect(JSON.stringify(facts), surface).not.toMatch(/1893|ballroom|valet|Madison/i);
      // A real room and an invented one are refused alike, so the refusal is not an oracle.
      const real = await invoke(showVenueRoom, await ctxFor(anonymous, surface), { slug: 'stagg-court' });
      const invented = await invoke(showVenueRoom, await ctxFor(anonymous, surface), { slug: 'grand-ballroom' });
      expect(!real.ok && real.error.code, surface).toBe('unauthenticated');
      expect(!invented.ok && invented.error.code, surface).toBe('unauthenticated');
      expect(!real.ok && !invented.ok && real.error.message).toBe(!invented.ok && invented.error.message);
    }
  });
});

describe('static search', () => {
  // Surfaces changed at level 12: `search_wedding_information_static` is `ai: false` now, because
  // `search_wedding_information` has an identical input schema and the router had two
  // indistinguishable tools. So the calls below moved to `ui`, the surface the static one still
  // has, and the AI-surface guarantee is asserted separately against the tool the model now calls.
  it('finds operational records with routes and never returns drafts or placeholder text', async () => {
    const r = await invoke(searchWeddingInformationStatic, await ctxFor(guest, 'ui'), { query: 'valet parking' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.data.results.some((x) => x.route === '/our-venue#getting-here')).toBe(true);
    expect(r.value.sources.some((s) => s.url?.match(/^https:\/\/www\.chicagoathletichotel\.com\//))).toBe(true);
    const drafts = await invoke(searchWeddingInformationStatic, await ctxFor(guest, 'ui'), { query: 'ice cream museum' });
    expect(drafts.ok && drafts.value.data.results.filter((x) => x.kind === 'adventure')).toEqual([]);
    const all = await invoke(searchWeddingInformationStatic, await ctxFor(guest, 'ui'), { query: 'wedding', limit: 20 });
    expect(all.ok && all.value.data.results.every((x) => !x.snippet.includes('TODO(Tyler & Sara)'))).toBe(true);
    const nothing = await invoke(searchWeddingInformationStatic, await ctxFor(guest, 'ui'), { query: 'zebra crossing' });
    expect(nothing.ok && nothing.value.data.results).toEqual([]);
    // Draft rows are projected (for admin search) but never returned to guests or the AI, whoever asks.
    const db = await getDb();
    const drafted = await db.select().from(knowledgeRecords).where(eq(knowledgeRecords.visibility, 'private-draft'));
    expect(drafted.length).toBeGreaterThan(0);
    const adminAi = await invoke(searchWeddingInformation, await ctxFor(admin(), 'ai'), { query: drafted[0]!.title, limit: 20 });
    expect(adminAi.ok && adminAi.value.data.results.map((x) => x.id)).not.toContain(drafted[0]!.id);
    const adminUi = await invoke(searchWeddingInformationStatic, await ctxFor(admin(), 'ui'), { query: drafted[0]!.title, limit: 20 });
    expect(adminUi.ok && adminUi.value.data.results.map((x) => x.id)).toContain(drafted[0]!.id);
  });

  it('the concierge tool sees the same corpus, and no more of it than a person would', async () => {
    // `search_wedding_information` returns full record text and a per-hit source id so the citation
    // and verifier layers can quote and attribute. That is strictly more content than the static
    // tool returns, so every visibility rule has to hold on it too — this is where a level-12
    // regression would leak a draft or a placeholder straight into a model's context.
    const db = await getDb();
    const hit = await invoke(searchWeddingInformation, await ctxFor(guest, 'ai'), { query: 'valet parking' });
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    expect(hit.value.data.mode).toBe('static');
    expect(hit.value.data.results.some((x) => x.route === '/our-venue#getting-here')).toBe(true);
    expect(hit.value.data.results[0]!.content.length).toBeGreaterThan(0);
    expect(hit.value.sources.some((s) => s.url?.match(/^https:\/\/www\.chicagoathletichotel\.com\//))).toBe(true);

    const wide = await invoke(searchWeddingInformation, await ctxFor(guest, 'ai'), { query: 'wedding', limit: 20 });
    expect(wide.ok).toBe(true);
    if (!wide.ok) return;
    // Not the snippet this time, the whole record text the model is handed.
    expect(wide.value.data.results.every((x) => !x.content.includes('TODO(Tyler & Sara)'))).toBe(true);
    expect(wide.value.data.results.every((x) => x.sourceId.length > 0)).toBe(true);

    const drafted = await db.select().from(knowledgeRecords).where(eq(knowledgeRecords.visibility, 'private-draft'));
    expect(drafted.length).toBeGreaterThan(0);
    for (const principal of [guest, admin()]) {
      const r = await invoke(searchWeddingInformation, await ctxFor(principal, 'ai'), { query: drafted[0]!.title, limit: 20 });
      expect(r.ok && r.value.data.results.map((x) => x.id)).not.toContain(drafted[0]!.id);
    }
    const anon = await invoke(searchWeddingInformation, await ctxFor(anonymous, 'ai'), { query: drafted[0]!.title, limit: 20 });
    expect(!anon.ok && anon.error.code).toBe('unauthenticated');

    // The static tool is off the AI surface, so the router cannot reach it at all any more.
    const gone = await invoke(searchWeddingInformationStatic, await ctxFor(anonymous, 'ai'), { query: 'valet parking' });
    expect(!gone.ok && gone.error.code).toBe('not_found');
  });
});

describe('admin editors', () => {
  it('save_content_record is admin-only, needs admin_content, and needs an idempotency key', async () => {
    const data = { slug: 'test-fact', order: 99, category: 'history', statement: 'A test fact.', note: null, sourceId: '01SEED00000000000000000101', sourceType: 'authored', sourceUrl: null, verifiedAt: '2026-09-05T00:00:00.000Z', validFrom: null, validUntil: null, trustClass: 'TRUSTED_WEDDING', visibility: 'private-draft', placeholder: false };
    const anon = await invoke(saveContentRecord, await ctxFor(anonymous), { table: 'venue_facts', data });
    expect(!anon.ok && anon.error.code).toBe('unauthenticated');
    const noEnt = await invoke(saveContentRecord, await ctxFor(admin(['admin_audit']), 'ui', { idempotencyKey: newId() }), { table: 'venue_facts', data });
    expect(!noEnt.ok && noEnt.error.code).toBe('forbidden');
    const noKey = await invoke(saveContentRecord, await ctxFor(admin()), { table: 'venue_facts', data });
    expect(!noKey.ok && noKey.error.code).toBe('validation');
    const viaAi = await invoke(saveContentRecord, await ctxFor(admin(), 'ai', { idempotencyKey: newId() }), { table: 'venue_facts', data });
    expect(!viaAi.ok && viaAi.error.code).toBe('not_found'); // not exposed to the concierge
  });

  it('creates, updates with a revision + audit, replays on the same key, and marks verified with content.verified', async () => {
    const db = await getDb();
    const key = newId();
    const data = { slug: 'test-fact-2', order: 98, category: 'history', statement: 'Another test fact.', note: null, sourceId: '01SEED00000000000000000101', sourceType: 'authored', sourceUrl: null, verifiedAt: '2026-01-01T00:00:00.000Z', validFrom: null, validUntil: null, trustClass: 'TRUSTED_WEDDING', visibility: 'private-draft', placeholder: false };
    const created = await invoke(saveContentRecord, await ctxFor(admin(), 'ui', { idempotencyKey: key, requestId: 'req-c-1' }), { table: 'venue_facts', data });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.data).toMatchObject({ contentVersion: 1, created: true });
    const id = created.value.data.id;
    const replay = await invoke(saveContentRecord, await ctxFor(admin(), 'ui', { idempotencyKey: key }), { table: 'venue_facts', data });
    expect(replay.ok && replay.value.data.id).toBe(id);
    const conflict = await invoke(saveContentRecord, await ctxFor(admin(), 'ui', { idempotencyKey: key }), { table: 'venue_facts', data: { ...data, statement: 'changed' } });
    expect(!conflict.ok && conflict.error.code).toBe('conflict');

    const bad = await invoke(saveContentRecord, await ctxFor(admin(), 'ui', { idempotencyKey: newId() }), { table: 'venue_facts', id, data: { ...data, statement: 'TODO(Tyler & Sara): later' } });
    expect(!bad.ok && bad.error.code).toBe('validation');

    const updated = await invoke(saveContentRecord, await ctxFor(admin(), 'ui', { idempotencyKey: newId(), requestId: 'req-c-2' }), { table: 'venue_facts', id, data: { ...data, statement: 'Edited statement.' } });
    expect(updated.ok && updated.value.data).toMatchObject({ id, contentVersion: 2, created: false });
    const revisions = await db.select().from(contentRevisions).where(eq(contentRevisions.recordId, id));
    expect(revisions.map((r) => r.contentVersion)).toEqual([1]);
    expect(revisions[0]!.snapshot).toMatchObject({ statement: 'Another test fact.' });
    expect((await listAuditEvents(db, { action: 'content.updated', targetId: id })).length).toBe(2);

    const verified = await invoke(markContentVerified, await ctxFor(admin(), 'ui', { idempotencyKey: newId(), requestId: 'req-c-3' }), { table: 'venue_facts', id });
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.value.data.previousVerifiedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(Date.parse(verified.value.data.verifiedAt)).toBeGreaterThan(Date.parse('2026-09-01T00:00:00Z'));
    const audits = await listAuditEvents(db, { action: 'content.verified', targetId: id });
    expect(audits).toHaveLength(1);
    expect(audits[0]!.metadata).toMatchObject({ previousVerifiedAt: '2026-01-01T00:00:00.000Z', sourceType: 'authored' });
    expect(audits[0]!.actor).toEqual({ kind: 'admin', adminId: 'adm1' });
    const future = await invoke(markContentVerified, await ctxFor(admin(), 'ui', { idempotencyKey: newId() }), { table: 'venue_facts', id, verifiedAt: '2099-01-01T00:00:00.000Z' });
    expect(!future.ok && future.error.code).toBe('validation');

    // Admin edits survive a reseed (the seed only refreshes untouched version-1 rows).
    await seedContent(db);
    const still = await invoke(getVenueFacts, await ctxFor(admin()), {});
    expect(still.ok && still.value.data.history.find((h) => h.slug === 'test-fact-2')?.statement).toBe('Edited statement.');
    // And the draft stays invisible to guests.
    const guestView = await invoke(getVenueFacts, await ctxFor(guest), {});
    expect(guestView.ok && guestView.value.data.history.find((h) => h.slug === 'test-fact-2')).toBeUndefined();
  });
});

describe('Sara’s Chicago guide privacy', () => {
  it('serves the complete guide to a guest within the capability output budget', async () => {
    const r = await invoke(findAdventures, await ctxFor(guest), {});
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.data.items.map((i) => i.slug)).toEqual(expect.arrayContaining(['alinea', 'starbucks-reserve-roastery', 'art-institute', 'chicago-botanic-garden']));
  });
  it('keeps the new recommendations and map coordinates guest-only on every surface', async () => {
    for (const surface of ['ui', 'ai', 'webmcp'] as const) {
      const publicResult = await invoke(findAdventures, await ctxFor(anonymous, surface), { slug: 'alinea' });
      expect(publicResult.ok, surface).toBe(false);
      const guestResult = await invoke(findAdventures, await ctxFor(guest, surface), { slug: 'alinea' });
      expect(guestResult.ok, surface).toBe(true);
      if (guestResult.ok) {
        expect(guestResult.value.data.items[0]?.place?.coordinates).toBeDefined();
        expect(guestResult.value.data.items[0]?.draft).toBe(false);
      }
    }
  });

  it('requires sign-in to compose an agenda, including direct capability requests', async () => {
    const denied = await invoke(findAdventures, await ctxFor(anonymous), { maxMinutes: 120 });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('unauthenticated');
    const allowed = await invoke(findAdventures, await ctxFor(guest), { maxMinutes: 120 });
    expect(allowed.ok).toBe(true);
  });
});
