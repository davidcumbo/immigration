import { beforeEach, describe, expect, it } from "vitest";
import { interleaveStoriesStripAds } from "./storiesStripAds";
import { deliverySession, resetDeliverySession } from "./delivery";
import { testInventory, testUnit, testViewer } from "./testFixtures";

const NOW = Date.parse("2026-10-05T12:00:00Z");

function organic(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    src: `/media/story-${i}.jpg`,
    title: `Author ${i}`,
  }));
}

beforeEach(() => {
  resetDeliverySession();
  deliverySession("viewer-1", NOW, 7);
});

describe("interleaveStoriesStripAds", () => {
  it("keeps organic cards when there is no inventory", () => {
    const cards = organic(3);
    expect(interleaveStoriesStripAds(cards, null, testViewer(), NOW, "Sponsored")).toEqual(cards);
  });

  it("inserts a sponsored card after every N organic cards", () => {
    const slides = interleaveStoriesStripAds(
      organic(5),
      testInventory([testUnit({ placements: ["STORIES"], frequencyCapPerDay: null })], {
        storiesAfterGroups: 2,
        maxAdsPerSession: 100,
      }),
      testViewer(),
      NOW,
      "Sponsored",
    );
    const kinds = slides.map((s) => (s.sponsored ? "AD" : s.id));
    expect(kinds).toEqual(["s0", "s1", "AD", "s2", "s3", "AD", "s4"]);
  });

  it("puts one ad at the end of a short strip that never hits cadence", () => {
    const slides = interleaveStoriesStripAds(
      organic(1),
      testInventory([testUnit({ placements: ["STORIES"], frequencyCapPerDay: null })], {
        storiesAfterGroups: 4,
        maxAdsPerSession: 100,
      }),
      testViewer(),
      NOW,
      "Sponsored",
    );
    expect(slides).toHaveLength(2);
    expect(slides[0].id).toBe("s0");
    expect(slides[1].sponsored).toBe(true);
  });

  it("fills an empty organic strip with sponsored cards so STORIES still delivers", () => {
    const slides = interleaveStoriesStripAds(
      [],
      testInventory([testUnit({ placements: ["STORIES"], frequencyCapPerDay: null })], {
        storiesAfterGroups: 2,
        maxAdsPerSession: 100,
      }),
      testViewer(),
      NOW,
      "Sponsored",
    );
    expect(slides.length).toBeGreaterThan(0);
    expect(slides.every((s) => s.sponsored)).toBe(true);
  });

  it("keeps an empty strip empty when there is no viewer", () => {
    expect(
      interleaveStoriesStripAds(
        [],
        testInventory([testUnit({ placements: ["STORIES"] })]),
        null,
        NOW,
        "Sponsored",
      ),
    ).toEqual([]);
  });
});
