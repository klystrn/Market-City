// The ordinary city's colours, kept in a plain module so they can be checked
// without loading the renderer. tests/palette.test.ts asserts every one of
// these stays clear of the green/red that encodes a company's daily move —
// a rule an earlier comment claimed but nothing enforced, while five of these
// colours in fact sat inside the encoding.
// Muted towards weathered sandstone and render, as real streets read, while
// staying clear of both the green/red move and the flat-day grey (asserted in
// tests/palette.test.ts).
export const FABRIC_COLORS = {
  walls: [
    "#c1ae8d",
    "#bfa483",
    "#a1bec9",
    "#b99c92",
    "#b6a7ae",
    "#c2ab7d",
    "#8fc2bd",
    "#bda27e",
    "#acb0ba",
  ],
  roofs: ["#ad926a", "#9c878b", "#6d878e", "#a3857c", "#6a838a", "#a8713f"],
  cars: ["#edeef0", "#7f93a8", "#d9b04a", "#4f6f8f", "#8e6fb0", "#55707a"],
  awnings: ["#bb9b67", "#6d999a", "#778d9d", "#b99b68", "#a6888f"],
} as const;
