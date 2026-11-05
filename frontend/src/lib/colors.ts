// Preset colour pairs for categories (_script/temp/change.txt). A chip uses `highlight`
// as its background and `main` for the dot, like the Figma category-item (#ffcccc + red).
export interface ColorPair {
  main: string
  highlight: string
}

export const CATEGORY_COLORS: readonly ColorPair[] = [
  { main: '#ff0000', highlight: '#ffcccc' }, // red (the Figma draft)
  { main: '#f97316', highlight: '#ffe2cc' }, // orange
  { main: '#eab308', highlight: '#fdf3c4' }, // yellow
  { main: '#84cc16', highlight: '#e8f8cc' }, // lime
  { main: '#16a34a', highlight: '#cdf0d9' }, // green
  { main: '#14b8a6', highlight: '#cbf3ee' }, // teal
  { main: '#06b6d4', highlight: '#cbf1f8' }, // cyan
  { main: '#3b82f6', highlight: '#d6e5fd' }, // blue
  { main: '#6366f1', highlight: '#dfe0fc' }, // indigo
  { main: '#a855f7', highlight: '#eedcfd' }, // purple
  { main: '#ec4899', highlight: '#fbd9ea' }, // pink
  { main: '#78716c', highlight: '#e7e5e4' }, // stone
]
