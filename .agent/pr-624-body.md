Closes P1umPudding/Foodly-FE#624

Backend groundwork for the FE's delta sync.

## Changes
- **Migration 025** `recipes.sync_version BIGINT NOT NULL DEFAULT 1` (existing recipes start at 1). Triggers keep it current, so no write path can forget a bump. It grows with every change visible in `GET /recipes/{id}`: recipe columns, tags, sections, ingredients, steps, images and main image, ratings (set/delete), editors/viewers, group shares, ownership transfer, and rows shown by reference (catalog name of a linked ingredient, image name). Per-user data outside the detail (notes, comments, categories, public links) does not bump it. `updatedAt` stays the content timestamp, so the conflict check `baseUpdatedAt` (#557) is unaffected. Safe to re-run on every start (`ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE`).
- `syncVersion` in recipe preview and detail.
- **`GET /api/v1/recipes/sync-state`**: `{ data: [{ id, syncVersion, myRole, myAccessSince }] }` for every recipe the user can read (same access rule as elsewhere, incl. group shares), ordered by id, not paginated. Deleted or revoked recipes are absent.
- **ETag / 304** (`src/api/rest/etag.rs`) for `/users/me`, `/users/me/units`, `/tags`, `/ingredients`, `/categories`: strong tag = SHA-256 of the body (same format `/ingredients` has used since #530), `Cache-Control: private, no-cache`, `If-None-Match` → `304` without body. CORS allows `If-None-Match` and exposes `ETag`.
- Docs: 02_API_Design, 03_Data_Models, 04_Database_Layout.

## Checks (local)
- `cargo fmt --check` OK, `cargo clippy --all-targets -- -D warnings` clean
- `cargo test`: 176 integration tests + 34 unit tests green (incl. bump per change type, no bump on reads, #557 conflict check, sync-state membership/revocation/deletion/group join, migration of existing rows without bumps on re-run, ETag round trip, CORS)
- Live server with main merged in (incl. 024): sync-state lists recipes at 1, a rating raises `syncVersion` 1 → 2 while `updatedAt` stays, `GET /ingredients` with `If-None-Match` → 304

## Notes
- Writes that change nothing (e.g. re-sending the same editors list) still bump; harmless because clients only compare for equality.
- HEAD requests get no ETag (the FE only uses GET).
