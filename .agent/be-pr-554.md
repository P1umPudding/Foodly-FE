Closes P1umPudding/Foodly-FE#554 (Backend safety net for orphaned images).

## What
- **Cleanup job** in the server process (`src/services/image_cleanup.rs`, started in `main.rs`): runs once at start, then hourly (`tokio::time::interval`), so no extra systemd timer is needed. Every run logs `image cleanup: removed N orphaned images, F files, B bytes (X failed; grace H h)`.
- **Orphan rule:** an `images` row that no `recipe_images`, no `recipes.main_image_id` and no `users.profile_picture` (it holds the hash, checked) references, **and** whose last upload and last release are both older than the grace period.
- **Migration 017** (`017_image_orphan_grace.sql`):
  - `images.uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()`. Existing prod rows get the deploy time, so nothing is deleted on the first run, only one grace period after the deploy. Re-uploading known bytes (`put_image`) refreshes it, so an image picked again in the editor is not collected in between.
  - `image_releases`: an append-only log filled by triggers whenever a recipe drops an image (gallery row deleted, main image changed, recipe deleted) or a profile picture is replaced. That way the grace period also covers an image that was just removed, so another device or the offline queue can still save it. It has no foreign key and never updates `images`, so recording a release takes no lock on image rows and cannot deadlock against saves, deletes or profile-picture changes. The cleanup prunes entries older than the grace period.
  - Indexes on `recipe_images(image_id)`, `recipes(main_image_id)` and `users(profile_picture)` for the reference checks.
- **Deletion:** one transaction per image: hash advisory lock (the same lock as uploads and `DELETE /images`), then the row `FOR UPDATE SKIP LOCKED`, a fresh re-check, then the delete (`image_uploaders` goes by `ON DELETE CASCADE`). A row that a running recipe save is attaching is skipped until the next run. **The file goes after the commit**, in a second transaction under the hash lock, and only if no `images` row (a re-upload in between), no profile picture and no tag icon (`tags.svg`) uses the hash. `images.hash` is `UNIQUE`, so a shared file can only come from those.
- **Env:** `IMAGE_ORPHAN_GRACE_HOURS` (whole hours > 0, default 24) and `IMAGE_CLEANUP=off` to disable the job. Added to `deploy/.env.prod.example`, `deploy/docker-compose.prod.yml` (passes them to the backend), `.env.example`, the env table in `02_API_Design.md` and the rule in `04_Database_Layout.md` (`images`, `image_releases`, migration list).

## Paths to orphans (all collected by the job)
| Path | Result |
|---|---|
| Image added in the editor, then "Verwerfen" | Collected 24 h after the upload |
| Image removed from a recipe and saved | Release logged, collected 24 h later |
| Recipe deleted | Main and gallery images released (cascade), collected 24 h later if nothing else uses them |
| Copy discarded (#542) | Same as recipe deleted. The original keeps its references, so its images stay |
| Offline conflict discarded | Like "Verwerfen": collected 24 h after the upload |
| Replaced profile picture | #499 already deletes the user's own unused old picture right away. If it is kept only because someone else uploaded it too, the release is logged and the job collects it 24 h later |

Nothing referenced is ever treated as an orphan; every reference column in `schema.rs` is checked. Import images go through `store_image` and follow the same rule.

**Known limitation (by design of the issue):** a save that holds an upload's id longer than the grace period without re-uploading (e.g. an offline save older than 24 h) gets `422` for that image. This is documented in `02_API_Design.md` (`POST /images`): such clients should re-upload before saving.

## Tests
`tests/api_tests.rs`, module `image_cleanup`:
- an old orphan is deleted (row and file, bytes counted) while a younger one stays
- main and gallery images and a profile picture stay
- a main image alone stays
- removal from a recipe, a main-image swap, a recipe delete and a profile-picture swap restart the grace period
- a re-upload restarts the grace period
- a row held by a running save is skipped
- a file whose hash is still used (tag icon) stays while its row goes

Unit tests cover the env parsing.

Checks, run locally against Postgres 16 with a C.UTF-8 locale: `cargo fmt --check` ✓, `cargo clippy --all-targets -- -D warnings` ✓, `cargo test` ✓ (110 integration and 35 unit/bin tests). A short server run logged `image cleanup: removed 0 orphaned images, …` at start, and `image cleanup: disabled (IMAGE_CLEANUP=off)` with the job switched off.

Note: with a database in the plain `C` locale, the existing `test_ingredient_catalog_constraints` fails (`lower('Ü')`). This is unrelated to this PR; prod and docker use UTF-8.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
