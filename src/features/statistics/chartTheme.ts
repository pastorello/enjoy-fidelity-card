// The colors of the Statistiche charts. ECharts draws SVG attributes, which cannot read CSS custom
// properties, so the values of src/styles/tokens.css are repeated here (keep them in step).
// The categorical order green → ochre → plum passes the dataviz validator on the paper surface
// (lightness, chroma, CVD and normal-vision separation, 3:1 contrast); a fourth series folds into
// the neutral "Altro".

export const INK = '#000000';
export const INK_MUTED = '#595959';
export const PAPER = '#faf5f1';
export const CREAM = '#eaddcd';
export const DIVIDER = '#c9c08f';
/** Gridlines: lighter than the divider, so the grid stays recessive. */
export const GRID = '#e6dfcf';
export const FONT = '"Texturina", Georgia, serif';

/** Takings, cash, the main series. */
export const GREEN = '#00603a';
/** Expenses (and suppliers among them). */
export const OCHRE = '#a37e2c';
/** A third category: card payments, the bar's people. */
export const PLUM = '#8a5a9e';
/** "Altro": the folded, neutral category. */
export const NEUTRAL = '#8c8577';
/** Heatmap ramp: one hue, light to dark. */
export const RAMP = ['#eef3e6', '#9eca9e', '#3f8f5f', '#00603a'];
