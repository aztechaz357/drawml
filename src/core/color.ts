import { isElectrical } from './electrical';
import { closestName, iconOf } from './icons';
import type { Shape } from './model';
import { isDot, shapeOf, styleValue, withoutStyles, withStyles } from './style';

/** Draw.io の色見本にある、名前で書ける色。塗りと枠線の組み合わせ。 */
// @trace SPEC-DSL-025
const PALETTE = {
  red: { fill: '#f8cecc', line: '#b85450' },
  orange: { fill: '#ffe6cc', line: '#d79b00' },
  yellow: { fill: '#fff2cc', line: '#d6b656' },
  green: { fill: '#d5e8d4', line: '#82b366' },
  blue: { fill: '#dae8fc', line: '#6c8ebf' },
  purple: { fill: '#e1d5e7', line: '#9673a6' },
  gray: { fill: '#f5f5f5', line: '#666666' },
} as const;
type ColorName = keyof typeof PALETTE;
export const COLOR_NAMES = Object.keys(PALETTE) as ColorName[];
/** 色を付けていないときと同じに見える色。テキストには出さない。 */
const WHITE = '#ffffff';

/** よくある別の言い方。 */
const SYNONYMS: Record<string, ColorName> = {
  grey: 'gray',
  silver: 'gray',
  pink: 'red',
  violet: 'purple',
};

const isName = (value: string): value is ColorName => value in PALETTE;
/** 名前か値を、#rrggbb にする。 */
export const hexOf = (fill: string): string => (isName(fill) ? PALETTE[fill].fill : fill);

/** #RGB か #RRGGBB を、色見本にあれば名前に、なければ小文字の #rrggbb にする。ほかの書き方なら undefined。 */
function canonicalHex(value: string): string | undefined {
  const digits = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)?.[1]?.toLowerCase();
  if (!digits) return undefined;
  const hex = `#${digits.length === 3 ? digits.replace(/./g, '$&$&') : digits}`;
  return COLOR_NAMES.find((name) => PALETTE[name].fill === hex) ?? hex;
}

/** @fill( ) の中に書いた色。白は、色を付けないのと同じなので null。色として読めなければ undefined。 */
export function readColor(written: string): string | null | undefined {
  const color = isName(written) ? written : canonicalHex(written);
  return color === WHITE ? null : color;
}

/** 書き間違いに近い色の名前。 */
export function closestColor(written: string): string | undefined {
  const key = written.toLowerCase();
  return SYNONYMS[key] ?? (isName(key) ? key : closestName(key, COLOR_NAMES));
}

/** 「@red」や「@color(red)」のように、色を書こうとしたらしいときの、正しい書き方。 */
export function nearFill(written: string): string | undefined {
  const inside = /^\p{L}+\((.*)\)$/u.exec(written)?.[1]?.trim() ?? written;
  const name = inside.toLowerCase();
  if (isName(name) || canonicalHex(inside)) return `@fill(${isName(name) ? name : inside})`;
  return SYNONYMS[name] && `@fill(${SYNONYMS[name]})`;
}

/** 色を付けられる形か。AWS と Azure のアイコンと、開始点・終了点は、塗りも形の一部。 */
export const isPaintable = (shape: Shape | undefined) =>
  isElectrical(shape) || !(iconOf(shape) || isDot(shape));

/** 図形の塗り。色見本にあれば名前、なければ #rrggbb。塗りがないか、1 つの値で書けなければ undefined。 */
// @trace SPEC-EXT-023
export function fillOf(style: string): string | undefined {
  if (!isPaintable(shapeOf(style))) return undefined;
  // Draw.io での「red」は、色見本の red ではなく真っ赤なので、値で書かれたものだけを読む
  const fill = canonicalHex(styleValue(style, 'fillColor') ?? '');
  return fill === WHITE ? undefined : fill;
}

/**
 * 塗りを変える。undefined なら、塗りのない元の色に戻す。
 * 枠線は、既定の色か、前の塗りと組になる色のときだけ、新しい塗りの組に合わせる。人が選んだ色は残す。
 */
// @trace SPEC-PAT-050
export function withFill(style: string, fill: string | undefined): string {
  const shape = shapeOf(style);
  const icon = iconOf(shape);
  if (icon && !isPaintable(shape)) return style;
  if (isDot(shape)) {
    return styleValue(style, 'fillColor') === 'strokeColor'
      ? style
      : withStyles(style, { fillColor: 'strokeColor' });
  }
  const now = fillOf(style);
  if (now === fill) return style;
  const line = styleValue(style, 'strokeColor');
  const isPaired =
    line === undefined || line === 'default' || (now && line.toLowerCase() === lineOf(now));
  // グラデーションの相手の色は、前の塗りに合わせたもの
  const gone = ['gradientColor', 'fillColor', ...(isPaired ? ['strokeColor'] : [])];
  const plain = withoutStyles(style, gone);
  const next: Record<string, string> = {};
  if (fill) next.fillColor = hexOf(fill);
  else if (shape === 'text') next.fillColor = 'none';
  // ダイオードなどの、塗りつぶした記号
  else if (icon && styleValue(icon.style, 'fillColor')) next.fillColor = 'strokeColor';
  const pair = fill && lineOf(fill);
  if (isPaired && pair) next.strokeColor = pair;
  return Object.keys(next).length > 0 ? withStyles(plain, next) : plain;
}

const lineOf = (fill: string) => (isName(fill) ? PALETTE[fill].line : undefined);
