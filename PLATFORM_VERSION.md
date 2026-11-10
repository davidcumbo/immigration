# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.0** |
| **Name** | First full platform release |
| **Declared** | 2026-11-10 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

This is the **first version of the entire platform** (HIMMIH social + Business + Ads + Workers + soak/capacity hot-path). From here on, every shippable change bumps or documents the version on GitHub first; local and production must track that tip (see `AGENTS.md` and `.cursor/rules/version-sync-three-sites.mdc`).

## Baseline when 1.0.0 was declared

- Capacity hot-path branch/PR: `capacity/hot-path-100k` / [#16](https://github.com/davidcumbo/immigration/pull/16)
- Production Workers at declaration (must be redeployed from git tip after merge if they drift): `immigration`, `himmih-soak`
- `package.json` `"version"` must equal the table above
- In-app: Settings footer (`src/lib/PlatformVersionFooter.tsx`) on HIMMIH, Business and Ads — Instagram-style brand, version, release note, build date, copyright

## Next versions

- Patch/minor/major only after the change is on GitHub.
- Deploy production only from the git commit that carries the new version.
