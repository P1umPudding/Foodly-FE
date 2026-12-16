// The editor's add buttons („+ Zutat“, „Mehrere einfügen“, „+ Schritt“, „Abschnitt hinzufügen“) on `variant="outline"`,
// dashed in border-strong like the „+ Kategorie“ chip, so they read as buttons in both themes (#528). outline's own
// dark: border, fill and hover would survive the merge, hence the dark: overrides.
export const ADD_BUTTON_LOOK =
  'border-dashed border-border-strong bg-transparent text-foreground shadow-none hover:bg-hover dark:border-border-strong dark:bg-transparent dark:hover:bg-hover'
