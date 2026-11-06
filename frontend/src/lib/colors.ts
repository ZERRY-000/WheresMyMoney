// Preset colour pairs for categories (_script/temp/change.txt). A chip uses `highlight`
// (light) as its background and `main` (dark) for the dot, like the Figma category-item
// (#ffcccc + red).
//
// The API stores only the key (`color: "red"`) and accepts no other value, so keep these
// keys the same as model.CategoryColors in the backend and the CHECK in its migration
// 000009_category_color. Shades can change here freely; existing categories follow.
export interface ColorPair {
  main: string
  highlight: string
}

export const CATEGORY_COLORS = {
  red: { main: '#ff0000', highlight: '#ffcccc' }, // the Figma draft
  orange: { main: '#f97316', highlight: '#ffe2cc' },
  yellow: { main: '#eab308', highlight: '#fdf3c4' },
  lime: { main: '#84cc16', highlight: '#e8f8cc' },
  green: { main: '#16a34a', highlight: '#cdf0d9' },
  teal: { main: '#14b8a6', highlight: '#cbf3ee' },
  cyan: { main: '#06b6d4', highlight: '#cbf1f8' },
  blue: { main: '#3b82f6', highlight: '#d6e5fd' },
  indigo: { main: '#6366f1', highlight: '#dfe0fc' },
  purple: { main: '#a855f7', highlight: '#eedcfd' },
  pink: { main: '#ec4899', highlight: '#fbd9ea' },
  stone: { main: '#78716c', highlight: '#e7e5e4' },
} as const satisfies Record<string, ColorPair>

export type CategoryColor = keyof typeof CATEGORY_COLORS

/** The keys in palette order, e.g. for a colour picker. */
export const CATEGORY_COLOR_NAMES = Object.keys(CATEGORY_COLORS) as CategoryColor[]
