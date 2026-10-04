import { afterEach, describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { dismissSavePrompt, getSavePrompt, openSaveToCollection, promptSaveToCollection } from './savePrompt';

const POST = { type: 'post' as const, targetId: 'p1' };
const JOB = { type: 'job' as const, targetId: 'j1' };

describe('the save prompt store', () => {
  afterEach(() => dismissSavePrompt());

  it('raises the snackbar after a save, and a second save restarts it', () => {
    promptSaveToCollection(POST);
    const first = getSavePrompt();
    expect(first).toMatchObject({ ref: POST, mode: 'snackbar' });
    promptSaveToCollection(JOB);
    const second = getSavePrompt();
    expect(second).toMatchObject({ ref: JOB, mode: 'snackbar' });
    expect(second!.seq).toBeGreaterThan(first!.seq);
  });

  it('opens the sheet directly when asked', () => {
    openSaveToCollection(JOB);
    expect(getSavePrompt()).toMatchObject({ ref: JOB, mode: 'sheet' });
  });

  it('is dismissed by un-saving the same item, and only that item', () => {
    promptSaveToCollection(POST);
    dismissSavePrompt(JOB);
    expect(getSavePrompt()?.ref).toEqual(POST);
    dismissSavePrompt(POST);
    expect(getSavePrompt()).toBeNull();
    expect(() => dismissSavePrompt()).not.toThrow();
  });

  it('is raised — and cleared on un-save — by every save button the platform has', () => {
    for (const file of [
      'src/components/PostCard.tsx',
      'src/components/BusinessPage.tsx',
      'src/components/shorts/ShortCard.tsx',
      'src/components/TurismoJourneyFeedCard.tsx',
      // src/pages/JobsPage.tsx is HIMMIH Talent now. Saving a Talent job needs saved_items to
      // reference talent_jobs instead of the retired public.jobs — that comes with the legacy
      // retirement migration, and JobsPage rejoins this list then.
      'src/pages/AccommodationsPage.tsx',
    ]) {
      const source = readSource(file);
      expect(source, file).toContain('promptSaveToCollection(');
      expect(source, file).toContain('dismissSavePrompt(');
    }
  });

  it('has one reader, mounted once for signed-in sessions', () => {
    const app = readSource('src/App.tsx');
    expect(app.match(/<SaveToCollectionHost \/>/g)?.length).toBe(1);
    expect(app).toContain('{session && <Suspense fallback={null}><SaveToCollectionHost /></Suspense>}');
  });
});
