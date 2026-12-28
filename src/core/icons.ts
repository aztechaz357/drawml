// AWS と Azure のアイコンと、電気記号。名前と、Draw.io のスタイルとの対応
import { ELECTRICAL_ALIASES, ELECTRICAL_ICONS, electricalName } from './electrical.ts';
import { AWS, AZURE } from './icons.data.ts';
import {
  COLLAPSED,
  COUNTS,
  type Count,
  type IconShape,
  KINDS,
  SHAPES,
  type Shape,
} from './model.ts';

export interface Icon {
  name: IconShape;
  /** サービスの正式な名前。 */
  title: string;
  width: number;
  height: number;
  style: string;
  /** 読むだけの略称。 */
  aliases: string[];
}

/** Draw.io の中の名前より、ふだん使われる名前を優先するもの。 */
const PREFERRED: Record<string, string> = {
  auto_scaling3: 'auto_scaling',
  cloudsearch2: 'cloudsearch',
  documentdb_with_mongodb_compatibility: 'documentdb',
  elasticsearch_service: 'opensearch',
  identity_and_access_management: 'iam',
  key_management_service: 'kms',
  managed_streaming_for_kafka: 'msk',
  memorydb_for_redis: 'memorydb',
  nova2: 'nova',
};
/** 略称。出すときは使わず、読むだけ。 */
const ALIASES: Record<string, IconShape> = {
  'aws.acm': 'aws.certificate_manager',
  'aws.beanstalk': 'aws.elastic_beanstalk',
  'aws.dms': 'aws.database_migration_service',
  'aws.ebs': 'aws.elastic_block_store',
  'aws.efs': 'aws.elastic_file_system',
  'aws.elb': 'aws.elastic_load_balancing',
  'aws.firehose': 'aws.kinesis_data_firehose',
  'aws.load_balancer': 'aws.elastic_load_balancing',
  'aws.mwaa': 'aws.managed_workflows_for_apache_airflow',
  'aws.ses': 'aws.simple_email_service',
  'aws.simple_storage_service': 'aws.s3',
  'aws.sso': 'aws.single_sign_on',
  'aws.vpn': 'aws.site_to_site_vpn',
  'azure.acr': 'azure.container_registries',
  'azure.aks': 'azure.kubernetes_services',
  'azure.api_management': 'azure.api_management_services',
  'azure.apim': 'azure.api_management_services',
  'azure.container_registry': 'azure.container_registries',
  'azure.entra_id': 'azure.active_directory',
  'azure.functions': 'azure.function_apps',
  'azure.redis': 'azure.cache_redis',
  'azure.storage': 'azure.storage_accounts',
  'azure.vm': 'azure.virtual_machine',
  'azure.vnet': 'azure.virtual_networks',
  ...ELECTRICAL_ALIASES,
};

const aliasesOf = (name: string) => Object.keys(ALIASES).filter((a) => ALIASES[a] === name);

const AWS_POINTS =
  '[[0,0,0],[0.25,0,0],[0.5,0,0],[0.75,0,0],[1,0,0],[0,1,0],[0.25,1,0],[0.5,1,0],[0.75,1,0],[1,1,0],[0,0.25,0],[0,0.5,0],[0,0.75,0],[1,0.25,0],[1,0.5,0],[1,0.75,0]]';
const AWS_STYLE = `sketch=0;points=${AWS_POINTS};outlineConnect=0;fontColor=#232F3E;strokeColor=#ffffff;dashed=0;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=12;fontStyle=0;aspect=fixed;shape=mxgraph.aws4.resourceIcon;`;
const AZURE_STYLE =
  'shape=image;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=12;aspect=fixed;';

/** 番号違いの絵の番号と、Azure の頭の「azure_」は、ほかと紛れなければ省く。 */
function shorten(names: string[]): string[] {
  const all = new Set(names);
  return names.map((name) => {
    const short = PREFERRED[name] ?? name.replace(/_\d$/, '').replace(/^azure_/, '');
    return all.has(short) ? name : short;
  });
}

const awsNames = shorten(AWS.map(([icon]) => icon));
const azureNames = shorten(
  AZURE.map(([path]) =>
    (path.split('/')[1] ?? path)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/_$/, ''),
  ),
);

export const ICONS: Icon[] = [
  ...AWS.map(
    ([icon, color, title], i): Icon => ({
      name: `aws.${awsNames[i]}`,
      title: `AWS ${title}`,
      width: 78,
      height: 78,
      style: `${AWS_STYLE}resIcon=mxgraph.aws4.${icon};fillColor=${color};`,
      aliases: aliasesOf(`aws.${awsNames[i]}`),
    }),
  ),
  ...AZURE.map(
    ([path, width, height, title], i): Icon => ({
      name: `azure.${azureNames[i]}`,
      title: `Azure ${title.replace(/^Azure /, '')}`,
      width,
      height,
      style: `${AZURE_STYLE}image=img/lib/azure2/${path}.svg;`,
      aliases: aliasesOf(`azure.${azureNames[i]}`),
    }),
  ),
  ...ELECTRICAL_ICONS,
];
const byName = new Map(ICONS.map((i) => [i.name as string, i]));

export function iconOf(shape: Shape | undefined): Icon | undefined {
  return byName.get(shape ?? '');
}

/** 大文字・小文字、区切り、末尾の複数形の違いを無視した名前。 */
const loose = (name: string) => name.toLowerCase().replace(/[_-]/g, '').replace(/s$/, '');
const byLoose = new Map<string, Shape>();
const remember = (name: string, shape: Shape) => {
  if (!byLoose.has(loose(name))) byLoose.set(loose(name), shape);
};
for (const shape of SHAPES) remember(shape, shape);
for (const { name } of ICONS) remember(name, name);
for (const [alias, name] of Object.entries(ALIASES)) remember(alias, name);
AWS.forEach(([icon], i) => {
  remember(`aws.${icon}`, `aws.${awsNames[i]}`);
});
AZURE.forEach(([path], i) => {
  remember(`azure.${path.split('/')[1]}`, `azure.${azureNames[i]}`);
});

/** テキストに書かれた形の名前を、決まった 1 つの名前にする。なければ undefined。 */
// @trace SPEC-DSL-008 SPEC-DSL-026
export function resolveShape(written: string): Shape | undefined {
  if ((SHAPES as readonly string[]).includes(written)) return written as Shape;
  if (byName.has(written)) return written as Shape;
  return written.includes('.') ? byLoose.get(loose(written)) : undefined;
}

/** 形の、よくある別の言い方。loose でそろえた形で引く。 */
const SHAPE_SYNONYMS = new Map<string, Shape>([
  ['begin', 'start'],
  ['initial', 'start'],
  ['startstate', 'start'],
  ['stop', 'end'],
  ['final', 'end'],
  ['endstate', 'end'],
  ['folder', 'package'],
  ['module', 'component'],
  ['proces', 'subprocess'],
  ['subroutine', 'subprocess'],
  ['predefinedproces', 'subprocess'],
  ['io', 'parallelogram'],
  ['doublecircle', 'double_ellipse'],
  ['multiproces', 'double_ellipse'],
  ['datastore', 'dfd.store'],
  ['dfd.datastore', 'dfd.store'],
  ['externalentity', 'dfd.external'],
  ['dfd.externalentity', 'dfd.external'],
  ['dfd.entity', 'dfd.external'],
  ['terminator', 'dfd.start'],
  ['dfd.end', 'dfd.start'],
]);

/** 書き間違いに近い名前。似たものがなければ undefined。 */
// @trace SPEC-DSL-009
export function closestShape(written: string): Shape | undefined {
  const key = loose(written);
  const same = SHAPE_SYNONYMS.get(key);
  if (same) return same;
  let best: Shape | undefined;
  let least = Math.max(2, Math.floor(key.length / 4)) + 1;
  for (const [name, shape] of byLoose) {
    // 「lambda」のように頭を省いたときと、「azure.cosmos」のように途中までのとき
    const service = name.slice(name.indexOf('.') + 1);
    const score = service === key ? 0 : name.startsWith(key) ? 0.5 : distance(name, key, least);
    if (score < least) [best, least] = [shape, score];
  }
  return best;
}

/** 折りたたみの印を書こうとしたらしいか。 */
// @trace SPEC-DSL-023
export function isNearCollapsed(written: string): boolean {
  const key = loose(written);
  return ['collapse', 'folded', 'fold', 'closed'].includes(key) || distance(COLLAPSED, key, 3) < 3;
}

/** UML の関係の、よくある別の言い方。loose でそろえた形で引く。 */
const SYNONYMS = new Map([
  ['extend', 'inherit'],
  ['generalize', 'inherit'],
  ['implement', 'realize'],
]);

/** 書き間違いに近い、関係の種類。 */
// @trace SPEC-DSL-012 SPEC-DSL-014
export function closestRelation(written: string): string | undefined {
  const key = loose(written);
  const same = SYNONYMS.get(key);
  if (same) return same;
  const near = KINDS.map((kind) => ({ kind, score: distance(loose(kind), key, 4) }));
  near.sort((a, b) => a.score - b.score);
  return near.find(({ score }) => score < 4 && score < key.length / 2)?.kind;
}

/** 多重度の、よくある別の書き方。crow's foot の記号は Mermaid や PlantUML で使う。 */
const COUNT_NAMES: Record<string, Count> = {
  n: '*',
  m: '*',
  '0..n': '0..*',
  '0..m': '0..*',
  '1..n': '1..*',
  '1..m': '1..*',
  '||': '1..1',
  '|o': '0..1',
  'o|': '0..1',
  '}o': '0..*',
  'o{': '0..*',
  '}|': '1..*',
  '|{': '1..*',
};

/** 書き間違いに近い多重度。何も書いていなければ空文字、分からなければ undefined。 */
// @trace SPEC-DSL-016
export function closestCount(written: string): Count | '' | undefined {
  const key = written.toLowerCase();
  return key === '' ? '' : (COUNTS.find((c) => c === key) ?? COUNT_NAMES[key]);
}

/** 書き間違いに近い名前。 */
export function closestName(written: string, names: string[]): string | undefined {
  const key = written.toLowerCase();
  const near = names.map((name) => ({ name, score: distance(name.toLowerCase(), key, 4) }));
  near.sort((a, b) => a.score - b.score);
  return near.find(({ score }) => score < 4 && score < key.length / 2)?.name;
}

/** 1 文字の追加・削除・置き換えで数えた違い。limit 以上なら数えきらずに limit を返す。 */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) >= limit) return limit;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      next[j] = Math.min(
        (row[j] as number) + 1,
        (next[j - 1] as number) + 1,
        (row[j - 1] as number) + same,
      );
    }
    row = next;
  }
  return Math.min(limit, row[b.length] as number);
}

const byDrawing = new Map<string, IconShape>([
  ...AWS.map(([icon], i): [string, IconShape] => [`mxgraph.aws4.${icon}`, `aws.${awsNames[i]}`]),
  ...AZURE.map(([path], i): [string, IconShape] => [
    (path.split('/')[1] ?? '').toLowerCase(),
    `azure.${azureNames[i]}`,
  ]),
]);

/** Draw.io のスタイルから、アイコンの名前を読む。 */
// @trace SPEC-EXT-009
export function iconName(get: (key: string) => string | undefined): IconShape | undefined {
  const resIcon = get('resIcon');
  if (resIcon) return byDrawing.get(resIcon);
  const file = /img\/lib\/azure2\/[^/]+\/([^/]+)\.svg$/.exec(get('image') ?? '')?.[1];
  return file ? byDrawing.get(file.toLowerCase()) : electricalName(get);
}
