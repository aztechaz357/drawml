// 電気記号。名前と、Draw.io のスタイルとの対応
import { ELECTRICAL } from './electrical.data.ts';
import type { Icon } from './icons.ts';
import type { IconShape, Shape } from './model.ts';

/** ほとんどの記号に共通のスタイル。一覧では ~ と書く。scripts/icons.ts と同じもの。 */
const COMMON =
  'verticalLabelPosition=bottom;shadow=0;dashed=0;align=center;html=1;verticalAlign=top;';
const PREFIX = 'mxgraph.electrical.';

/** 同じ絵の中での違いを決める設定。 */
export const SETTING_KEYS = [
  ...['operation', 'negating', 'negSize', 'numInputs'],
  ...['elSwitchState', 'elSignalType', 'elSourceType'],
];

export const isElectrical = (shape: Shape | undefined) => Boolean(shape?.startsWith('electrical.'));

type Get = (key: string) => string | undefined;

/** 番号を省いた名前と、よく使われる言い方。出すときは使わず、読むだけ。 */
export const ELECTRICAL_ALIASES: Record<string, IconShape> = {
  'electrical.battery': 'electrical.monocell_battery',
  'electrical.capacitor': 'electrical.capacitor_1',
  'electrical.ground': 'electrical.signal_ground',
  'electrical.led': 'electrical.led_1',
  'electrical.not': 'electrical.inverter',
  'electrical.npn': 'electrical.npn_transistor_1',
  'electrical.op_amp': 'electrical.operational_amp_1',
  'electrical.pnp': 'electrical.pnp_transistor_1',
  'electrical.potentiometer': 'electrical.potentiometer_1',
  'electrical.resistor': 'electrical.resistor_1',
  'electrical.speaker': 'electrical.loudspeaker',
  'electrical.switch': 'electrical.single_switch_off',
};

export const ELECTRICAL_ICONS: Icon[] = ELECTRICAL.map(
  ([name, shape, style, width, height, title]) => ({
    name: `electrical.${name}`,
    title: `Electrical ${title}`,
    width,
    height,
    style: `${style.replace(/^~/, COMMON)}shape=${PREFIX}${shape};`,
    aliases: Object.keys(ELECTRICAL_ALIASES).filter(
      (alias) => ELECTRICAL_ALIASES[alias] === `electrical.${name}`,
    ),
  }),
);

/** 書いていない設定は補わない。Draw.io の既定値は、絵によって違う。 */
const settingOf = (get: Get) =>
  [
    get('operation'),
    get('negating') === '1',
    get('elSwitchState'),
    get('elSignalType'),
    get('elSourceType') === 'dependent',
  ].join(' ');

/** 絵ごとの、設定と名前。 */
const byShape = new Map<string, Map<string, IconShape>>();
for (const [name, shape, style] of ELECTRICAL) {
  const get: Get = (key) => new RegExp(`(?:^~?|;)${key}=([^;]*)`).exec(style)?.[1];
  const names = byShape.get(shape) ?? new Map<string, IconShape>();
  byShape.set(shape, names.set(settingOf(get), `electrical.${name}`));
}

/** スタイルから、電気記号の名前を読む。 */
// @trace SPEC-EXT-025
export function electricalName(get: Get): IconShape | undefined {
  const shape = get('shape');
  if (!shape?.startsWith(PREFIX)) return undefined;
  const names = byShape.get(shape.slice(PREFIX.length));
  // 1 種類しかなければ、設定が違っても同じ記号
  if (names?.size === 1) return [...names.values()][0];
  return names?.get(settingOf(get));
}
