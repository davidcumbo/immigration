import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

// The Turismo pages, organised like the rest of the platform: sections, rows, one control size. They read source
// text (no component harness here), like the other page contracts.
const PAGE = readSource('src/pages/TurismoPage.tsx');
const LIST = readSource('src/components/TurismoJourneyList.tsx');
const DETAIL = readSource('src/pages/TurismoJourneyDetailPage.tsx');
const STORIES = readSource('src/components/TurismoStories.tsx');
const MAP = readSource('src/components/TurismoJourneyMap.tsx');
const SHARE = readSource('src/components/JourneyShareModal.tsx');

describe('the Turismo page', () => {
  it('draws the "create" row itself and lets the list open its editor once for each tap', () => {
    expect(PAGE).toContain('setCreateRequest((count) => count + 1)');
    expect(PAGE).toContain('createRequest={createRequest}');
    expect(LIST).toContain('if (createRequest > 0) handleCreateNew();');
    // the intro card moved to the page: the list does not draw it a second time
    expect(LIST).not.toContain("t('discoverShareAchievements')");
    // only a signed-in member is offered it
    expect(PAGE).toContain('{user && (');
  });

  it('still opens every link that used to work: ?journey=, ?tab=stories, ?post=, ?compose=1', () => {
    expect(PAGE).toContain("const legacyJourneyId = searchParams.get('journey');");
    expect(PAGE).toContain("<Navigate to={`/turismo/jornada/${legacyJourneyId}`} replace />");
    expect(PAGE).toContain("searchParams.get('post') || searchParams.get('tab') === 'stories' || searchParams.get('compose') === '1'");
    expect(PAGE).toContain("useState(searchParams.get('compose') === '1')");
  });

  it('shows no header over the journey editor, which draws its own bar', () => {
    expect(PAGE).toContain('{!isEditingJourney && (');
    expect(PAGE).toContain('const showsList = !hasActiveJourney && !isEditingJourney;');
  });
});

describe('a journey of the grid', () => {
  it('is deleted with a plain control: red is for errors and warnings, not for a delete icon', () => {
    expect(LIST).not.toContain('ui-control--danger');
    expect(LIST).toContain("aria-label={t('deleteTitle')}");
  });

  it('has a labelled share control, and the empty list is the platform\'s empty view with its own way to start', () => {
    expect(LIST).toContain("aria-label={t('shareBtn')}");
    expect(LIST).toMatch(/<UiEmptyState\s+icon=\{<Compass size=\{26\} \/>\}\s+title=\{t\('noJourneyCreated'\)\}/);
  });
});

describe('the journey page', () => {
  it('is a stack of labelled cards of rows, in the platform column\'s own shell', () => {
    expect(DETAIL).toContain('<div className="ui-shell ui-shell--wide">');
    for (const label of ['mainGoal', 'journeyDescription', 'journeyOverview', 'journeyMapTitle']) expect(DETAIL).toContain(`<UiSectionLabel>{t('${label}')}</UiSectionLabel>`);
    expect(DETAIL).not.toMatch(/rounded-sm border border-border bg-surface/);
  });

  it('keeps the map in a panel of its own, not in a card that would flatten the cards on its canvas', () => {
    expect(DETAIL).toContain('<div className="journey-panel">');
    expect(MAP).toContain('journey-node');
    expect(MAP).not.toMatch(/\b(?:text|bg|border)-zinc-\d/);
  });

  it('says a failure in red: a journey that is not found, a refresh that failed, stories that did not load', () => {
    expect(DETAIL).toContain('text-error">{t(\'journeyNotFound\')}');
    expect(DETAIL).toContain('journey-error">{t(\'journeyCachedFallback\')}');
    expect(STORIES).toContain('text-error">{t(\'errorLoadingTourismPosts\')}');
  });

  it('shares with the platform\'s controls; the card\'s preview keeps the exported picture\'s own dark palette', () => {
    expect(SHARE).toContain('ui-embed relative bg-background');
    expect(SHARE).toContain('journey-card');
    expect(SHARE).not.toMatch(/\b(?:text|bg|border)-zinc-\d/);
    expect(SHARE).not.toContain('➔');
  });
});
