// Draw.io のパレットの定義から、AWS・Azure のアイコンの一覧（src/core/icons.data.ts）と
// 電気記号の一覧（src/core/electrical.data.ts）を作る
//   node scripts/icons.ts <drawio の src/main/webapp>
// 絵そのものは持たない。名前・色・大きさだけを写し、絵は Draw.io が描く
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const root = process.argv[2];
if (!root) throw new Error('drawio の src/main/webapp を指定してください');

interface Entry {
  style: string;
  width: number;
  height: number;
  title: string;
}

/** パレットを組み立てる関数を、記録するだけの Sidebar の上で動かす。 */
function entries(file: string, build: string): Entry[] {
  const found: Entry[] = [];
  const Sidebar = () => {};
  Sidebar.prototype = {
    setCurrentSearchEntryLibrary() {},
    getTagsForStencil: () => [''],
    addPaletteFunctions() {},
    addPalette() {},
    createEdgeTemplateEntry() {},
    createVertexTemplateFromCells() {},
    createVertexTemplateEntry(
      style: string,
      width: number,
      height: number,
      _: string,
      title: string,
    ) {
      found.push({ style, width, height, title });
    },
  };
  const context = vm.createContext({
    Sidebar,
    mxConstants: {
      STYLE_SHAPE: 'shape',
      STYLE_VERTICAL_LABEL_POSITION: 'verticalLabelPosition',
      STYLE_VERTICAL_ALIGN: 'verticalAlign',
      STYLE_LABEL_POSITION: 'labelPosition',
      STYLE_ALIGN: 'align',
    },
    mxUtils: { bind: () => undefined },
  });
  vm.runInContext(
    readFileSync(join(root as string, 'js/diagramly/sidebar', file), 'utf8'),
    context,
  );
  Object.create(Sidebar.prototype)[build]();
  return found;
}

const one = (style: string, pattern: RegExp) => pattern.exec(style)?.[1];
const aws = new Map<string, string>();
for (const { style, title } of entries('Sidebar-AWS4.js', 'addAWS4Palette')) {
  const icon = one(style, /resIcon=mxgraph\.aws4\.(\w+);/);
  const color = one(style, /fillColor=(#\w{6});/);
  if (icon && color && !aws.has(icon)) aws.set(icon, JSON.stringify([icon, color, title.trim()]));
}
const azure = new Map<string, string>();
for (const { style, width, height, title } of entries('Sidebar-Azure2.js', 'addAzure2Palette')) {
  const path = one(style, /image=img\/lib\/azure2\/([^;]+)\.svg;/);
  const name = path?.split('/')[1]?.toLowerCase();
  if (!path || !name || azure.has(name)) continue;
  azure.set(name, JSON.stringify([path, Math.round(width), Math.round(height), title.trim()]));
}
writeFileSync(
  'src/core/icons.data.ts',
  `// scripts/icons.ts が Draw.io（Apache License 2.0）のパレットの定義から作る。手で直さない

/** アイコン、色、サービス名。 */
export const AWS: [icon: string, color: string, title: string][] = [
${[...aws.values()].join(',\n')},
];

/** 絵の場所、幅、高さ、サービス名。 */
export const AZURE: [path: string, width: number, height: number, title: string][] = [
${[...azure.values()].join(',\n')},
];
`,
);

/** ほとんどの電気記号に共通のスタイル。electrical.ts と同じもの。 */
const COMMON =
  'verticalLabelPosition=bottom;shadow=0;dashed=0;align=center;html=1;verticalAlign=top;';
/** 内部名のままでは、ほかと重なるか、意味が分かりにくいもの。 */
const RENAMED: Record<string, string> = {
  'thermionic_devices.diode': 'tube_diode',
  'miscellaneous.loop_antenna': 'loop_antenna_2',
  'radio.buzzer': 'buzzer_2',
  // 状態が後ろに付くので、番号がなくても重ならない
  'electro-mechanical.fuse2': 'fuse',
  'electro-mechanical.circuitBreaker2': 'circuit_breaker',
};
const styleMap = (style: string) =>
  new Map(
    style
      .split(';')
      .filter(Boolean)
      .map((item): [string, string] => {
        const [key = '', ...value] = item.split('=');
        return [key, value.join('=')];
      }),
  );
const snake = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/([a-z])(\d[A-Z])/g, '$1_$2')
    .replace(/(\d)([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

interface Symbol {
  shape: string;
  /** 分類を除いた名前。 */
  base: string;
  style: Map<string, string>;
  entry: Entry;
}
/** パレットにはあるが、Draw.io に絵がなく、ただの四角になるもの。 */
const MISSING = ['mosfets1.mosfet_ic_n_body_diode', 'mosfets1.mosfet_ic_p_body_diode'];
const symbols: Symbol[] = [];
for (const entry of entries('Sidebar-Electrical.js', 'addElectricalPalette')) {
  const style = styleMap(entry.style);
  const [, shape = '', kind = '', raw = ''] =
    /^mxgraph\.electrical\.(([^.]+)\.([\w ,/.-]+))$/.exec(style.get('shape') ?? '') ?? [];
  // 定義の誤りで、絵のない項目がある
  if (raw === '' || raw.startsWith('verticalLabelPosition') || MISSING.includes(shape)) continue;
  const base = RENAMED[shape] ?? (kind === 'iec_logic_gates' ? 'iec_' : '') + snake(raw);
  style.delete('shape');
  symbols.push({ shape, base, style, entry });
}

/** 同じ絵の、設定による違い。1 種類しかなければ空文字。 */
function variantOf({ shape, style }: Symbol): string {
  if (new Set(symbols.filter((s) => s.shape === shape).map(settingOf)).size < 2) return '';
  return settingOf({ style });
}
function settingOf({ style }: Pick<Symbol, 'style'>): string {
  const state = style.get('elSwitchState') ?? style.get('elSignalType') ?? style.get('operation');
  const words = [
    style.get('elSourceType') === 'dependent' ? 'dependent' : '',
    style.get('negating') === '1' ? 'n' : '',
    state ? snake(state).replace(/^dc_/, 'dc') : '',
  ];
  return words.join(' ').trim();
}

/** 番号違いのない絵の番号を省く。 */
const stem = (name: string) => name.replace(/_?\d+$/, '');
const bases = [...new Set(symbols.filter((s) => !(s.shape in RENAMED)).map((s) => s.base))];
const shorten = (base: string) => {
  const family = bases.filter((b) => stem(b) === stem(base));
  if (family.length === 1) return stem(base);
  return base.replace(/([a-z])(\d+)$/, '$1_$2');
};
const GATES: Record<string, string> = { 'n and': 'nand', 'n or': 'nor', 'n xor': 'xnor' };

function nameOf(symbol: Symbol): string {
  const variant = variantOf(symbol);
  const base = symbol.shape in RENAMED ? symbol.base : shorten(symbol.base);
  if (symbol.base === 'logic_gate') return GATES[variant] ?? variant;
  if (variant === 'demux') return 'demux';
  // パレットの「NC」と「NO」。同じ名前の、別の絵がある
  if (symbol.base === 'limit_switch') return `limit_switch_${variant === 'on' ? 'nc' : 'no'}`;
  if (symbol.base === 'limit_switch2') return `limit_switch_${variant}`;
  if (variant.startsWith('dependent')) {
    return ['dependent', base, variant.slice(10).trim()].filter((w) => w && w !== 'none').join('_');
  }
  return variant ? `${base}_${variant}` : base;
}

const electrical = new Map<string, string>();
const drawn = new Map<string, string>();
for (const symbol of symbols) {
  const name = nameOf(symbol);
  const { style, shape, entry } = symbol;
  const key = `${shape} ${settingOf(symbol)}`;
  if (electrical.has(name)) {
    if (drawn.get(name) !== key) throw new Error(`名前が重なっています: ${name}`);
    // 同じ絵が 2 回出てくるときは、名前に近い見出しを使う
    if (!name.startsWith(entry.title.split(' ')[0]?.toLowerCase() ?? '')) continue;
  }
  // パレットのスイッチは、ラベルが絵に重なる。ほかの記号と同じく下に出す
  if (style.has('elSwitchState')) for (const [k, v] of styleMap(COMMON)) style.set(k, v);
  const common = [...styleMap(COMMON)];
  const isCommon = common.every(([k, v]) => style.get(k) === v);
  const rest = [...style]
    .filter(([k]) => !isCommon || !common.some(([c]) => c === k))
    .map(([k, v]) => `${k}=${v};`)
    .join('');
  drawn.set(name, key);
  electrical.set(
    name,
    JSON.stringify([
      name,
      shape,
      (isCommon ? '~' : '') + rest,
      Math.round(entry.width),
      Math.round(entry.height),
      entry.title.trim(),
    ]),
  );
}
writeFileSync(
  'src/core/electrical.data.ts',
  `// scripts/icons.ts が Draw.io（Apache License 2.0）のパレットの定義から作る。手で直さない

/** 名前、絵、スタイル（~ は共通のスタイル）、幅、高さ、見出し。 */
export const ELECTRICAL: [
  name: string,
  shape: string,
  style: string,
  width: number,
  height: number,
  title: string,
][] = [
${[...electrical.values()].join(',\n')},
];
`,
);
console.log(`aws ${aws.size}, azure ${azure.size}, electrical ${electrical.size}`);
