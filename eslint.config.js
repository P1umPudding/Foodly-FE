// Lint = conventions from CLAUDE.md / docs/architecture.md that tooling can check, plus promise
// and hook bugs. No style rules: Prettier owns formatting. Existing violations are counted in
// eslint-suppressions.json (bulk suppressions); new code must be clean. Run: npm run lint
import importX from 'eslint-plugin-import-x'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const TEST_FILES = ['src/**/*.test.{ts,tsx}', 'src/test/**']
const CONFIG_FILES = ['*.config.{js,cjs,ts}']
const NATIVE_FILES = ['src/native/**']
const CAPACITOR_IMPORTS = {
  group: ['@capacitor/*', '@capacitor-community/*', '@capgo/*'],
  message: 'Capacitor is only used in src/native/ (docs/decisions/0005-native-shell.md).',
}
// No tooltips on touch (#519): every tooltip goes through the wrapper, which knows the pointer.
const TOOLTIP_WRAPPER = 'src/components/Tooltip.tsx'
const TOOLTIP_IMPORTS = {
  name: '@postxl/ui-components',
  importNames: ['Tooltip', 'TooltipTrigger', 'TooltipContent'],
  message:
    'Import Tooltip, TooltipTrigger and TooltipContent from src/components/Tooltip (no tooltips on touch, #519).',
}

// Shared by src/** and the tests (the tests lift only the UI conventions below, not these).
const RESTRICTED_SYNTAX = [
  {
    selector: "TSAsExpression[typeAnnotation.typeName.name='Error']",
    message: '`as Error` hides non-Error throws; read the message through a shared helper instead.',
  },
  {
    // Whatever an expression-bodied effect callback evaluates to goes to React as its cleanup (#211).
    selector:
      "CallExpression:matches([callee.name=/^use(Layout|Insertion)?Effect$/], [callee.property.name=/^use(Layout|Insertion)?Effect$/]) > ArrowFunctionExpression[body.type!='BlockStatement']",
    message:
      'An expression-bodied effect callback hands its value to React as the cleanup; use a block body (and an explicit `return` for a real cleanup).',
  },
  {
    // Without it React Router 7 runs navigations in startTransition (no lazy-route skeleton, lagging
    // re-renders); tests must match the app (#297).
    selector:
      "JSXOpeningElement[name.name=/^(Browser|Memory)Router$/]:not(:has(JSXAttribute[name.name='useTransitions'][value.expression.value=false]))",
    message: 'Set useTransitions={false} on every router, like src/main.tsx (keeps the v6 navigation behaviour).',
  },
]
// CLAUDE.md UI conventions, formerly eslint-plugin-react's forbid-dom-props / forbid-elements (#750: the plugin has no
// ESLint 10 support). Same reach: props only on DOM elements (lower-case tags, not components; a spread like the
// --cat-* helper is not seen), elements as JSX and as React's createElement('…'), not document.createElement. Same messages.
const DOM_PROPS = ['style', 'title']
const FORBIDDEN_ELEMENTS = ['button', 'input', 'select', 'textarea', 'dialog']
const UI_CONVENTIONS = [
  // Tailwind instead of inline styles, the Tooltip wrapper instead of title="".
  ...DOM_PROPS.map((prop) => ({
    selector: `JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^[a-z]/] > JSXAttribute[name.name='${prop}']`,
    message: `Prop "${prop}" is forbidden on DOM Nodes`,
  })),
  // Interactive UI comes from @postxl/ui-components.
  ...FORBIDDEN_ELEMENTS.flatMap((element) => {
    const message = `<${element}> is forbidden, use the @postxl/ui-components equivalent (CLAUDE.md, UI / styling conventions)`
    return [
      { selector: `JSXOpeningElement > JSXIdentifier.name[name='${element}']`, message },
      {
        selector: `CallExpression:matches([callee.name='createElement'], [callee.object.name='React'][callee.property.name='createElement']) > Literal.arguments:first-child[value='${element}']`,
        message,
      },
    ]
  }),
]

export default tseslint.config(
  // android/ and ios/ are generated Capacitor projects, plus the web build copied in by `cap sync`.
  { ignores: ['dist/', 'node_modules/', 'android/', 'ios/'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },

  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: globals.browser,
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
      'react-hooks': reactHooks,
      'import-x': importX,
    },
    settings: {
      // Lets import-x resolve extensionless .ts/.tsx imports (no-restricted-paths needs the resolved file).
      'import-x/resolver': { node: { extensions: ['.ts', '.tsx', '.js'] } },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      // Every import must be declared in package.json; devDependencies only in tests.
      'import-x/no-extraneous-dependencies': ['error', { devDependencies: false }],
      // Logic layers stay UI-free: they must not import from src/components (architecture §6).
      'import-x/no-restricted-paths': [
        'error',
        {
          zones: ['src/lib', 'src/api', 'src/list', 'src/import', 'src/nutrition'].map((target) => ({
            target,
            from: 'src/components',
            message: 'logic modules must not depend on UI; move the shared code to src/lib (docs/architecture.md §6).',
          })),
        },
      ],
      // ADR 0005: native APIs only behind the adapters in src/native/ (static imports; dynamic import() by convention).
      'no-restricted-imports': [
        'error',
        {
          patterns: [CAPACITOR_IMPORTS],
          paths: [TOOLTIP_IMPORTS],
        },
      ],
      'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX, ...UI_CONVENTIONS],
    },
  },

  {
    files: TEST_FILES,
    rules: {
      'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
      // No UI conventions in tests (raw elements, style props); the other syntax rules stay.
      'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX],
      // Integration tests next to logic (e.g. list state + filter UI) may render components.
      'import-x/no-restricted-paths': 'off',
    },
  },

  {
    files: NATIVE_FILES,
    // Lifts the Capacitor patterns; every other restriction for src/** must be repeated here.
    rules: { 'no-restricted-imports': ['error', { paths: [TOOLTIP_IMPORTS] }] },
  },

  {
    files: [TOOLTIP_WRAPPER],
    // Lifts the tooltip names; every other restriction for src/** must be repeated here.
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [CAPACITOR_IMPORTS],
        },
      ],
    },
  },

  {
    files: CONFIG_FILES,
    languageOptions: { parser: tseslint.parser, globals: globals.node },
    plugins: { 'import-x': importX },
    rules: { 'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }] },
  },
)
