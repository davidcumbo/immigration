# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.87** |
| **Name** | Ads: Share on every unit + Stories ads on short trays |
| **Declared** | 2026-11-15 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Owner rule (2026-11-14): **`PANFILO_RUNTIME` never turns off again.** Fix the queue → apps/ai → case SSE path if it fails; do not flip the flag. Admin → Panfilo.ai shows live runtime status.

## 1.0.87 contents

- Every platform ad surface shows the existing ShareMenu (`AdShareButton`) to `/publicidade/:id`
- Stories ads: short/single-author trays get a sponsored slide; cadence default `stories_after_groups` = 2
- Ads video upload: Shorts delivery profile + mandatory thumbnail (`poster_asset_id`); `creative.video_max_seconds` = 180

## 1.0.86 contents

- Lead cluster (Peritos / Serviços / Estadia / Empregos): larger title type via clamp, still safe on 320px phones
- Page two: Ajustes + Ajuda, then Sair where Ajustes was; Guardados as half-pill where Sair was
