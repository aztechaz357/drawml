// Draw.io の AWS・Azure のパレットの定義から、アイコンの一覧（src/core/icons.data.ts）を作る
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
    mxConstants: { STYLE_SHAPE: 'shape' },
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
console.log(`aws ${aws.size}, azure ${azure.size}`);
