# N'djili landing loop — sources

**Aéroport International de N'djili** (IATA **FIH** · ICAO **FZAA**), Kinshasa, RDC  
Official airport site: https://www.fih-rva.com/

| Asset | Notes |
|---|---|
| `fih-highlights.webm` | ~16s muted loop — **four short cuts** from the source film at **1280×720 @ 30fps** VP9 (keeps source sharpness; not a soft downscale). |
| `fih-poster.webp` / `fih-poster-night.webp` | Still from the highlight reel; night poster is a colour grade for local dusk/dawn. |

Opening title (UI, not burned into the file): airport name descends from the sky, then **Africa Source of Life**.

Source film: https://www.youtube.com/watch?v=zieIUWGWkMQ  
Title: “Ndjili Kinshasa International Airport DRC Congo PART 2” (Djamba Designs Architecture)

Rebuild: `node scripts/build-ndjili-landing.mjs` (requires `yt-dlp` + `ffmpeg`).
Quality rule in that script: keep 1280×720 / 30fps; never soft-CRF the hero loop.
