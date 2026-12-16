Backend part of P1umPudding/Foodly-FE#557. The frontend part follows in P1umPudding/Foodly-FE#558.

## What changes
- `PUT /api/v1/recipes/{id}` now accepts an optional `baseUpdatedAt` field: the `updatedAt` the client last received.
  - If it is set, `update_recipe` locks the row inside its existing transaction (`SELECT updated_at … FOR UPDATE`) after `check_can_edit` and before `update_recipe_metadata`. If the stored value differs, the server answers **409** with code `STALE_RECIPE` in the usual `{ error: { code, message } }` envelope and writes nothing. Because of the row lock, only one of two concurrent saves with the same base can succeed.
  - Values are compared as parsed timestamps, not as strings, so any offset and microsecond precision work. A value taken from a response and sent back unchanged always matches.
  - An unparsable value is answered with **400** `BAD_REQUEST`. That includes wrong JSON types such as a number or an object. `null` counts as absent.
  - Without the field the endpoint behaves as before: the last write wins.
- `POST /recipes` and `POST /recipes/{id}/copy` ignore the field.
- No migration and no new column. `recipes.updated_at` serves as the version token.
- Docs: `02_API_Design.md` describes the new field and the 400/409 errors. `03_Data_Models.md` notes that `updatedAt` is the concurrency token.

## Tests
Six new integration tests in `tests/api_tests.rs`:
- current value → 200 with a new `updatedAt`
- old value → 409 `STALE_RECIPE`, recipe unchanged
- no field → 200
- `"kaputt"`, a number or an object → 400; `null` → 200
- same instant written with a different offset → 200
- GET round trip with microseconds (`.000001`) → 200, and a value 1 µs off → 409
- a viewer with a stale base → 403; an unknown recipe → 404
- POST and copy ignore the field

## Checks (run locally)
- `cargo fmt --check`: passes
- `cargo clippy --all-targets -- -D warnings`: passes
- `cargo test`: 135 + 32 tests pass on Postgres 16 (UTF-8 locale)
- Checked against a running server with curl: 200 → 409 `STALE_RECIPE` → 400 → 200 without the field

## Known limitation
`updated_at` is still set to `now()`, the transaction start time. If two saves started in the same microsecond, both would write the same `updatedAt`, and the check could miss the conflict. This is accepted as practically irrelevant for this app, and the issue asks for the simplest variant. If it is ever needed, the fix is `GREATEST(now(), updated_at + 1µs)` in `update_recipe_metadata`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
