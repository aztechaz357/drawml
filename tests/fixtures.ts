import { deflateRawSync } from 'node:zlib';

export const wrap = (cells: string, attrs = '') =>
  `<mxfile host="app.diagrams.net">
  <diagram name="Page-1" id="p1">
    <mxGraphModel dx="800" dy="600" grid="1"${attrs}>
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
${cells}
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function box(
  id: string,
  label: string,
  at: [number, number, number?, number?] = [0, 0],
  style = 'rounded=0;whiteSpace=wrap;html=1;',
  parent = '1',
): string {
  const [x, y, w = 120, h = 60] = at;
  return `        <mxCell id="${id}" value="${xml(label)}" style="${style}" parent="${parent}" vertex="1">
          <mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry" />
        </mxCell>`;
}

export function line(
  id: string,
  source: string,
  target: string,
  label = '',
  style = 'edgeStyle=orthogonalEdgeStyle;html=1;strokeColor=#FF0000;',
): string {
  return `        <mxCell id="${id}" value="${xml(label)}" style="${style}" parent="1" source="${source}" target="${target}" edge="1">
          <mxGeometry relative="1" as="geometry">
            <Array as="points">
              <mxPoint x="300" y="200" />
            </Array>
          </mxGeometry>
        </mxCell>`;
}

/** Draw.io の圧縮保存と同じ形にする。 */
export function compress(file: string): string {
  const model = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(file)?.[0] as string;
  const packed = deflateRawSync(Buffer.from(encodeURIComponent(model))).toString('base64');
  return `<mxfile compressed="true"><diagram id="p1" name="Page-1">${packed}</diagram></mxfile>`;
}

export const SWIMLANE = 'swimlane;whiteSpace=wrap;html=1;startSize=30;fillColor=#dae8fc;';

/** client → backend{ api → db } の、色と線の曲がりを持つ図。 */
export const SAMPLE = wrap(
  [
    box('client', 'Web Browser', [40, 100]),
    box('backend', 'Backend', [280, 40, 400, 200], SWIMLANE),
    box('api', 'API', [20, 60], 'rounded=1;html=1;fillColor=#d5e8d4;', 'backend'),
    box('db', 'DB', [240, 60], 'shape=cylinder3;html=1;size=15;fillColor=#fff2cc;', 'backend'),
    line('e1', 'client', 'api', 'HTTPS'),
    line('e2', 'api', 'db', 'SQL', 'dashed=1;html=1;strokeColor=#00FF00;'),
  ].join('\n'),
);
