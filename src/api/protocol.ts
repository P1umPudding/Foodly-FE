// The wire contract: the single definition of what's exchanged over the socket.
// Change only in lockstep with the backend. Frontend-only types (resolved/view
// models, UI state) belong in views.ts or beside their components, not here.

export type Hash = string

export type UserCategoryId = number
export type UserCategory = {
  id: UserCategoryId
  user: UserId
  name: string
  recipes: RecipeId[]
  order: number | null
  color: string
  colorLight: string | null
  colorDark: string | null
  // The user's role, highest over a direct share and groups (#877). Like the rest optional: catalogs kept on the device
  // from before lack them, and those hold only the user's own, unshared categories.
  myRole?: RecipeAccessRight
  shared?: boolean // with at least one person or group
  myRecipes?: RecipeId[] // of `recipes`, those the user added
  // Of `recipes`, those only the owner sees here, because they can't pass them on. Empty for everyone else.
  privateRecipes?: RecipeId[]
  hasPublicLink?: boolean
}

export type CategoryRole = 'editor' | 'viewer'
// GET /categories/:id/members, readable for everyone in the category.
export type CategoryMembers = {
  owner: UserId
  members: { userId: UserId; role: CategoryRole; addedAt: string }[]
  groups: { groupId: GroupId; name: string; role: CategoryRole; addedAt: string }[]
}
// GET /recipes/:id/access: one shared category that passes the recipe on. `personCount` includes its owner.
export type RecipeCategoryAccess = { ownerId: UserId; addedBy: UserId; role: CategoryRole; personCount: number }

// Body of POST /categories and PUT /categories/{id}. PUT replaces everything, so a rename sends the colours too.
export type CategoryInput = { name: string; color: string; colorLight: string | null; colorDark: string | null }
// PUT /categories/{id}/recipes replaces the whole list.
export type CategoryRecipesInput = { recipeIds: RecipeId[] }
export type CategoryOrderInput = { categoryIds: UserCategoryId[] }

export type RecipeId = number
export type Recipe = {
  id: RecipeId

  owner: UserId // "my recipes" area im frontend (mit personal filter für alle rezepte die nicht geshared sind)
  editors: UserId[] // jeder viewer (und editor und owner) kann eine kopie des rezeptes erstellen wo er dann owner ist (viewers und editors sind dort erst leer)
  viewers: UserId[]
  // Groups the recipe is shared with, one role per group (#600); they can include groups the user isn't in. Optional
  // like `myRole`: offline copies from before v0.5.1 of the backend lack all three.
  editorGroups?: GroupId[]
  viewerGroups?: GroupId[]
  // The requesting user's highest role over every way they have access, groups included. Read it through `myRole()` in
  // views.ts, never derive the own role from the lists.
  myRole?: RecipeAccessRight
  // The highest role shared categories pass on for this recipe, to anyone; the same for every user (#877).
  categoryShare?: CategoryRole | null

  createdAt: string | null
  updatedAt: string | null
  // When the requesting user got access: the owner's is createdAt, an editor's/viewer's the day they were added
  // (backend #22). Sorting by 'accessSince' orders by it.
  myAccessSince: string | null
  // Grows with every change visible in the detail, ratings and shares included, unlike `updatedAt` (backend #624). Only
  // ever compared for equality. Absent on a local copy with changes of its own (offline edit), see `localWrites.ts`.
  syncVersion?: number

  name: string
  tags: TagId[]
  source: string | null
  rating: { user: UserId; rating: number }[]
  time: string | null
  workMinutes: number | null
  overallMinutes: number | null
  // Recipe size. sizeNumber non-null = an editable portion count the scaler
  // divides by (e.g. 3 Portionen); null = a fixed descriptor scaled by a plain
  // multiplier. sizeText is the TagText-formatted label.
  sizeNumber: number | null // 3                       null
  sizeText: string | null //   {Portionen}             28 cm {Springform}
  // What the portions fit ("1 Auflaufform (30×20 cm)"), TagText, shown and never scaled (#635). Only with a sizeNumber.
  // Missing in offline copies from before it.
  sizeNote?: string | null
  notes: string[]
  mainImage: ImageRef | null // Hauptbild (Hero) für Liste-Thumbnail / Detail-Kopf; null = keins
  images: ImageRef[] // weitere Bilder (Galerie), ohne das Hauptbild

  sections: Section[]
  // Per portion; without a portion count for the whole recipe at base size. Only imports bring it (#358). The backend
  // sends it in the detail (null = none), never in previews, so it stays optional.
  nutrition?: Nutrition | null
}

// A read-only link to one recipe (#516), for anyone who has it.
export type PublicLink = {
  id: number
  token: string
  createdAt: string
  createdBy: UserId | null // null: that account no longer exists
  expiresAt: string | null // null: never expires
}

// What such a link shows: the recipe's content without ids of people, ratings or shares.
export type PublicRecipe = Pick<
  Recipe,
  | 'name'
  | 'tags'
  | 'source'
  | 'time'
  | 'workMinutes'
  | 'overallMinutes'
  | 'sizeNumber'
  | 'sizeText'
  | 'notes'
  | 'mainImage'
  | 'images'
  | 'sections'
  | 'nutrition'
  | 'updatedAt'
> & { author: { displayName: string }; sizeNote: string | null }

// What a public category link shows (Backend #872): all its recipes at once, in the category's order, but only those whose
// adder may share them publicly.
export type PublicCategoryRecipe = Pick<
  Recipe,
  'id' | 'name' | 'tags' | 'time' | 'workMinutes' | 'overallMinutes' | 'mainImage'
>
export type PublicCategory = Pick<UserCategory, 'name' | 'color' | 'colorLight' | 'colorDark'> & {
  owner: { displayName: string }
  recipes: PublicCategoryRecipe[]
}

// Body of POST /recipes/from-public-link.
export type PublicRecipeSource = { recipeToken: string } | { categoryToken: string; recipeId: RecipeId }

// What a link is made for.
export type ShareTarget = { kind: 'recipe'; id: RecipeId } | { kind: 'category'; id: UserCategoryId }

// An active link that gives whoever accepts it a role (#874). Not a registration code (`AdminInvite`).
export type ShareInvite = {
  id: number
  token: string
  role: 'editor' | 'viewer'
  createdAt: string
  createdBy: UserId | null // null: that account no longer exists
  expiresAt: string | null // null: never expires
  maxUses: number | null // null: no limit
  uses: number // people who got their role through it
}
export type ShareInviteInput = Pick<ShareInvite, 'role' | 'expiresAt' | 'maxUses'>

// What an invite link (#873) shows before anyone accepts it, readable without an account.
export type InvitePreview = {
  kind: ShareTarget['kind']
  title: string
  image: ImageRef | null // null for a category
  recipeCount: number | null // null for a recipe
  // Of a category; null for a recipe, missing until the backend sends them (#949).
  color?: string | null
  colorLight?: string | null
  colorDark?: string | null
  role: 'editor' | 'viewer'
  inviter: { displayName: string }
  expiresAt: string | null
}

export type AcceptedInvite = ShareTarget & {
  role: 'owner' | 'editor' | 'viewer' // the caller's role now
  changed: boolean // false: they already had this role or a higher one
}

// kcal and grams.
export type Nutrition = {
  kcal: number
  fat: number
  saturatedFat?: number
  carbs: number
  protein: number
  sugar?: number
  fiber?: number
  salt?: number
}

export type SectionId = number
export type Section = {
  id: SectionId
  name: string | null
  ingredients: RecipeIngredient[]
  steps: string[]
}

export type RecipeIngredientId = number
export type RecipeIngredient = {
  id: RecipeIngredientId
  ingredient: IngredientRef | null // expanded reference (id + name); null → reiner Freitext via `text`
  text: string | null // entweder hardcoded text wenn keine ingredient angegeben, oder suffix der hinter ingredient gerendert wird
  amount: string | null
  amountPrefix: string | null
  unit: string | null
  // The alias a linked line was entered with („Mehl“ for „Weizenmehl Type 405“, #608); null: shown by the catalog's name.
  // Always null on free text. Copies cached and files exported before it lack the field.
  displayName: string | null
}

export type IngredientId = number
// The ingredient catalog (backend #12/#13). NULL always means "unknown", never 0. Carbohydrates exclude fibre (German
// labelling); `pieceWeightG` is the weight a recipe means by one piece.
export type Ingredient = {
  id: IngredientId
  name: string
  plural: string | null // null: not countable (Mehl, Kapern), always `name`
  weightPlural: boolean | null // with a weight or volume unit: plural ("250 g Champignons") or not; null iff `plural` is
  category: IngredientCategory
  aliases: string[]
  densityGPerMl: number | null
  pieceWeightG: number | null
  unitWeights: UnitWeight[]
  nutritionPer100g: NutritionPer100g | null // null when every value is unknown
  nutritionSource: string | null // starts with „Schätzung“ for estimates
}

export type IngredientCategory =
  | 'gemuese'
  | 'obst'
  | 'kraeuter'
  | 'gewuerze'
  | 'getreide_mehl'
  | 'nudeln_reis'
  | 'huelsenfruechte'
  | 'nuesse_samen'
  | 'milchprodukte_eier'
  | 'fleisch'
  | 'fisch'
  | 'oele_fette'
  | 'backzutaten'
  | 'brot_backwaren'
  | 'zucker_suesses'
  | 'saucen_wuerzmittel'
  | 'getraenke'
  | 'sonstiges'

// `unit` is normalised like `normalizeUnit` (trim, lower case, no trailing dot).
export type UnitWeight = { unit: string; grams: number }

export type NutritionPer100g = {
  kcal: number | null
  fat: number | null
  saturatedFat: number | null
  carbs: number | null
  sugar: number | null
  protein: number | null
  fiber: number | null
  salt: number | null
}

// Expanded reference inlined in each recipe line: keeps the id (for shopping
// list / filtering) but carries the name, so rendering needs no catalog fetch.
export type IngredientRef = {
  id: IngredientId
  name: string
  // As in the catalog; only a public link's recipe brings them (#896), and not from a backend before 0.7.0.
  plural?: string | null
  weightPlural?: boolean | null
}

export type TagId = string
export type Tag = {
  id: TagId // `Name` or `Name~ref` (#695); the name and symbol are parseTagId(id) when the fields below are missing
  // Since Backend #763: the name and the symbol ref (`fluent:1f331`, `lucide:leaf`, `svg:<hash>`) split out.
  name?: string
  icon?: string | null
  svg: Hash | null // the operator's icon (`/tags/:id/icon`), for `svg:` variants
  // Since backend v0.3.0 (#567): the recipes the user can see with this tag, and their own among them. Missing on tags
  // created locally (#568) and in offline caches from before.
  recipeCount?: number
  ownCount?: number
}

// Backend/DB-only — NOT a wire type. This is how a rating is stored (one row
// per user+recipe). The frontend never fetches it directly; it only receives
// the embedded `recipe.rating`. Kept here (commented) so the backend team sees
// what needs to exist server-side.
// export type UserRating = {
//     recipe: RecipeId;
//     user: UserId;
//     rating: number;
// };

export type ImageId = number
// Reads expand images to refs since Backend #19; write bodies (CreateRecipe) still take bare ids.
export type ImageRef = {
  id: ImageId
  hash: Hash
  name: string | null
}

export type UserId = number
export type User = {
  id: UserId
  name: string
  profilePicture: Hash | null
  // Only GET /users/me sends it (Backend #602): the current email is in the server's ADMIN_EMAILS.
  isAdmin?: boolean
  // ...
}

// POST /auth/login and /auth/register answer AuthResponse, POST /auth/refresh a TokenPair. The refresh
// token rotates: once used it is invalid.
export type TokenPair = { accessToken: string; refreshToken: string }
export type AuthResponse = TokenPair & { user: User }

export type GroupId = number
export type Group = {
  id: GroupId
  name: string
  owner: UserId
  members: UserId[]
}
// POST /groups and PUT /groups/:id (there both optional). `members` never holds the owner.
export type GroupInput = { name: string; members: UserId[] }

// PUT /recipes/:id/editors and /viewers take { userIds }, PUT /groups takes both group lists. Each answers all four:
// editors and viewers exclude each other, so one PUT can move a user out of the other list.
export type RecipeMembers = {
  editors: UserId[]
  viewers: UserId[]
  editorGroups: GroupId[]
  viewerGroups: GroupId[]
}
export type GroupSharesInput = { editors: GroupId[]; viewers: GroupId[] }

// --- REST wire additions -------------------------------------------------

// List projection returned by GET /recipes and POST /recipes/search. Carries no
// sections/notes/images (see previewToRecipe, which fills them empty).
export type RecipePreview = Omit<Recipe, 'sections' | 'notes' | 'images'>

// GET /recipes/sync-state (backend #624): every recipe the caller can read, by id, not paginated. Role and access date
// are per user, so they change without a new `syncVersion`.
export type RecipeSyncState = {
  id: RecipeId
  syncVersion: number
  myRole: RecipeAccessRight
  myAccessSince: string
}

// Paginated envelope. `cursor` is the next page number as a string, or null. `total` (all matches across pages) only
// comes with the recipe search.
export type PaginatedResponse<T> = { data: T[]; cursor: string | null; total?: number }

// GET/PUT /recipes/{id}/notes/me. No note: text '' and updatedAt null.
export type MyNoteWire = { text: string; updatedAt: string | null }

// GET/POST /recipes/{id}/comments. The FE keeps the id as a string (RecipeComment, adapters.ts).
export type RecipeCommentWire = { id: number; user: UserId; text: string; createdAt: string }

export type RecipeAccessRight = 'owner' | 'editor' | 'viewer'
export type RecipeShareStateWire = 'private' | 'shared' | 'collaborative'
export type RecipeSortField = 'name' | 'workTime' | 'totalTime' | 'rating' | 'accessSince' | 'createdAt' | 'updatedAt'
export type SortOrder = 'asc' | 'desc'

export type RecipeFilters = {
  categories?: number[]
  tags?: string[]
  ingredients?: number[]
  maxWorkTime?: number
  accessRights?: RecipeAccessRight[]
  shareStates?: RecipeShareStateWire[]
  // Recipes shared with the group (Backend #598), as editor or viewer group.
  group?: GroupId
}
export type RecipeSort = { field: RecipeSortField; order: SortOrder }
export type RecipeSearchQuery = { filters?: RecipeFilters; sort?: RecipeSort }

// Frontend-normalized paginated recipe result (cursor parsed to a page number).
export type PaginatedRecipes = { items: Recipe[]; cursor: number | null }

// Write payload for POST /recipes and PUT /recipes/{id}. PUT is a FULL REPLACE:
// the backend deletes and re-inserts tags, images and sections, so nested ids are
// not stable across updates and any id sent in a nested object is ignored.
export type CreateRecipe = {
  name: string
  tags: TagId[]
  source: string | null
  time: string | null
  workMinutes: number | null
  overallMinutes: number | null
  sizeNumber: number | null
  sizeText: string | null
  sizeNote: string | null
  notes: string[]
  // Bare ids, unlike the expanded ImageRefs on reads.
  mainImage: ImageId | null
  images: ImageId[]
  sections: CreateSection[]
  // Only sent with an import's values on create. Absent on PUT = the server keeps its value, null clears it.
  nutrition?: Nutrition | null
}

// PUT only (#557): the `updatedAt` the client last got for this recipe. A different one on the server is 409
// STALE_RECIPE and nothing is written; absent = last write wins.
export type UpdateRecipe = CreateRecipe & { baseUpdatedAt?: string }

// `ingredients` and `steps` have no serde default server-side — both keys must
// be present, even when empty.
export type CreateSection = {
  name: string | null
  ingredients: CreateRecipeIngredient[]
  steps: string[]
}

// `ingredient` is the bare id here, unlike the expanded IngredientRef on reads.
export type CreateRecipeIngredient = {
  ingredient: IngredientId | null
  text: string | null
  amount: string | null
  amountPrefix: string | null
  unit: string | null
  // Only an alias of the line's ingredient, anything else is 422 INVALID_DISPLAY_NAME.
  displayName: string | null
}

export type UploadedImage = ImageRef

// Text recognised on a recipe photo (Backend #28, B17). Placeholder shape: the backend plans a CreateRecipe-like
// draft plus the raw lines; the review view only needs these three for now.
export type RecognizedRecipe = { name: string; ingredients: string[]; steps: string[] }

// --- Planer (Backend #658, spec B-P) -------------------------------------

export type Meal = 'breakfast' | 'lunch' | 'dinner'
export type MealPlanEntryId = number
export type MealSlotId = number
// A row of the day in one plan (#841). Every plan has 1 to 12 of its own, `groupId` null = the personal plan. `name` is
// unique in the plan whatever the case, `icon` a reference like `lucide:coffee`, `color` `#rrggbb`, `time` a local
// `HH:MM`. `entryCount` counts all its entries, past ones too.
export type MealSlot = {
  id: MealSlotId
  groupId: GroupId | null
  name: string
  icon: string
  color: string
  position: number
  time: string | null
  defaultServings: number | null
  entryCount: number
}
// POST /meal-plan/slots. With a `time` the slot goes before the first one with a later time, else to the end.
export type MealSlotInput = {
  groupId?: GroupId
  name: string
  icon: string
  color: string
  time?: string | null
  defaultServings?: number | null
}
// PATCH /meal-plan/slots/:id: absent fields stay, null clears. Only a new `time` moves the slot, once.
export type MealSlotPatch = Partial<Omit<MealSlotInput, 'groupId'>>
// DELETE /meal-plan/slots/:id: what happens to its entries. Without it a slot with entries answers 409 SLOT_NOT_EMPTY.
export type MealSlotRemoval = { moveTo: MealSlotId } | { entries: 'delete' }
// `date` is the user's local calendar day, `YYYY-MM-DD`. `groupId` null = the personal plan. Exactly one of `recipe`
// and `text` is set. `recipe.name` null: the caller can no longer see the recipe („Kein Zugriff“). `servings` only on
// recipe entries, 0.01–9999.99 with two decimals. `createdBy` null: that user was deleted. `slotId` null: planned for
// the day without a slot („Überlegung“, #778). `meal` is always set, for apps from before the slots.
export type MealPlanEntry = {
  id: MealPlanEntryId
  groupId: GroupId | null
  date: string
  slotId: MealSlotId | null
  meal: Meal
  position: number
  servings: number | null
  text: string | null
  createdBy: UserId | null
  recipe: { id: RecipeId; name: string | null; mainImage: ImageRef | null } | null
}
// Both days inclusive, at most 62 days (422 beyond).
export type MealPlanRange = { from: string; to: string }
// POST /meal-plan/entries: a recipe or a free text (1–120 characters). Without `groupId` the entry is personal. A recipe
// the plan may not hold answers 422 RECIPE_NOT_VISIBLE (personal) or RECIPE_NOT_VISIBLE_TO_GROUP, another plan's slot
// 422 SLOT_NOT_IN_PLAN.
export type MealPlanEntryInput = {
  groupId?: GroupId
  date: string
  slotId: MealSlotId | null
  servings?: number | null
} & ({ recipeId: RecipeId; text?: never } | { text: string; recipeId?: never })
// PATCH /meal-plan/entries/:id. A new date or slot moves the entry to the end of that slot; `text` only for free text.
export type MealPlanEntryPatch = {
  date?: string
  slotId?: MealSlotId | null
  servings?: number | null
  text?: string
}
// POST /meal-plan/copy: `from`..`to` (inclusive, at most 31 days) of one plan, appended from `targetFrom` on.
// Into another plan (`target`, `groupId` null = the personal one) each entry goes to the slot of the same name, else to
// none. `assignments` place single entries instead, on a day of the target range.
export type MealPlanCopyInput = {
  groupId?: GroupId
  from: string
  to: string
  targetFrom: string
  target?: { groupId: GroupId | null }
  assignments?: { entryId: MealPlanEntryId; date: string; slotId: MealSlotId | null }[]
}
// `skipped`: entries whose recipe the group may no longer see (rule 4).
export type MealPlanCopyResult = { data: MealPlanEntry[]; skipped: number }

// --- Einkauf (Backend #659, spec B-E) ------------------------------------

export type ShoppingListId = number
export type ShoppingItemId = number
// `groupId` null = the caller's personal list. `version` grows (by one or more) with every change of the list, its
// items or their sources; it is the list's ETag.
export type ShoppingListSummary = {
  id: ShoppingListId
  groupId: GroupId | null
  name: string
  openCount: number
  totalCount: number
  version: number
  updatedAt: string
}
// Answer of GET /shopping-lists/:id and of every write except the deletes. `items` by `position`, then `id`.
export type ShoppingList = {
  id: ShoppingListId
  groupId: GroupId | null
  name: string
  version: number
  createdBy: UserId | null // null: that user was deleted (like checkedBy, createdBy below)
  updatedAt: string
  // The order of the areas: every category once, the list's own order or the catalog's (#857). Missing only in copies kept
  // on the device before; read it with `categoryOrder` (shopping/items.ts).
  categoryOrder?: IngredientCategory[]
  items: ShoppingItem[]
}
export type ShoppingItem = {
  id: ShoppingItemId
  position: number
  name: string
  ingredientId: IngredientId | null
  category: IngredientCategory // the list's choice for the ingredient, else the default (#858)
  // The catalog entry's, `sonstiges` without one. Missing only in copies kept on the device before #858.
  defaultCategory?: IngredientCategory
  amount: number | null // up to three decimals
  unit: string | null
  note: string | null
  checked: boolean
  checkedBy: UserId | null
  checkedAt: string | null
  createdBy: UserId | null
  createdAt: string
  manual?: boolean // something without a recipe went into it (Backend for #886); missing in copies kept before
  sources: ShoppingItemSource[]
}
// A recipe (and plan entry) the item was added for; `recipeName` null without access to the recipe.
export type ShoppingItemSource = {
  recipeId: RecipeId
  recipeName: string | null
  mealPlanEntryId: MealPlanEntryId | null
  // The recipe's share of the item, up to three decimals. `amount` null: without one, or unknown (added before #886, or
  // parts that don't add up). Missing in copies kept before.
  amount?: number | null
  unit?: string | null
}
// Without `groupId` the list is personal; that can't be changed later. `name` 1–60 characters.
export type ShoppingListInput = { name: string; groupId?: GroupId }
// POST /shopping-lists/:id/items, 1–200 per call. `mealPlanEntryId` needs the entry's `recipeId`. The server merges an
// item into an open one with the same ingredient if the units match or convert; that one's name and note stay.
export type ShoppingItemInput = {
  name: string
  ingredientId?: IngredientId
  amount?: number | null
  unit?: string | null
  note?: string | null
  recipeId?: RecipeId
  mealPlanEntryId?: MealPlanEntryId
}
// PATCH /shopping-lists/:id/items/:itemId: absent fields stay, null clears amount, unit and note. `checked` sets the
// value, it never toggles. `position` is the item's new index in the list. `category` applies to the ingredient (free
// text: the name) in this list: to all its items, and to those added later; null goes back to the default.
export type ShoppingItemPatch = {
  checked?: boolean
  name?: string
  amount?: number | null
  unit?: string | null
  note?: string | null
  category?: IngredientCategory | null
  position?: number
}

// --- Admin (/admin/*, Backend #602, FE #603). Every route answers 403 ADMIN_ONLY to anyone else.

export type AdminUser = {
  id: UserId
  name: string
  email: string
  createdAt: string
  disabledAt: string | null
  recipeCount: number
  groupCount: number
  isAdmin: boolean
}
export type AdminUserPatch = { name?: string; email?: string }

// `memberIds` without the owner; `recipeCount` = recipes shared with the group.
export type AdminGroup = { id: GroupId; name: string; ownerId: UserId; memberIds: UserId[]; recipeCount: number }

// `usedBy`/`usedAt` null while unused; `usedBy` also null once that user is gone.
export type AdminInvite = {
  code: string
  note: string | null
  createdAt: string
  usedBy: UserId | null
  usedAt: string | null
}
export type AdminInviteInput = { count: number; note?: string }

// GET /admin/ingredient-texts (Backend #703, FE #529): free-text lines grouped by `key`, the backend's match key
// (`lower(regexp_replace(btrim(text), '\s+', ' ', 'g'))`). The FE never computes it, it passes it on unchanged.
export type AdminIngredientText = {
  key: string
  // the most frequent spelling within the key
  text: string
  lines: number
  // distinct recipes among those lines
  recipes: number
  // the three most used units by lines, normalised like `normalizeUnit`; `null` is "no unit"
  units: { unit: string | null; lines: number }[]
}

// GET /admin/ingredient-usage: only catalog entries with lines > 0.
export type AdminIngredientUsage = { ingredientId: IngredientId; lines: number; recipes: number }
