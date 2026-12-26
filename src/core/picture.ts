import { crc32, deflateRawSync, inflateRawSync, inflateSync } from 'node:zlib';
import { decode } from './html';

/**
 * 図のデータを中に持つ画像。raw はファイルの中身の文字列で、PNG は 1 文字を 1 バイトとする。
 */
export interface Picture {
  format: 'svg' | 'png';
  /** ファイルと raw の間の文字コード。 */
  encoding: 'utf8' | 'latin1';
  /** 図のデータ。持っていなければ undefined。 */
  read(raw: string): string | undefined;
  /** 図のデータだけを差し替える。絵は変えない。 */
  write(raw: string, xml: string): string;
  /** 絵を drawn に、図のデータを xml にする。元の画像のほかの情報は残す。 */
  redraw(raw: string, drawn: string, xml: string): string;
  /** 元の画像と同じ見え方で描くための、Draw.io のアプリへの指定。 */
  options(raw: string): string[];
}

/** 画像の図なら、その読み書きのしかた。 */
export function pictureOf(path: string): Picture | undefined {
  if (/\.drawio\.svg$/i.test(path)) return SVG;
  return /\.drawio\.png$/i.test(path) ? PNG : undefined;
}

const ROOT = /<svg\b(?:"[^"]*"|'[^']*'|[^>"'])*>/;
const ATTRIBUTE = /\s([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g;
/** 人が足した説明。Draw.io は書き出さない。 */
const NOTES = /^\s*(?:<(title|desc|metadata)\b[^>]*>[\s\S]*?<\/\1>\s*)+/;

const attributes = (tag: string) =>
  new Map([...tag.matchAll(ATTRIBUTE)].map((m) => [m[1] as string, m[2] as string]));

const quote = (xml: string) => {
  const escaped: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\n': '&#10;',
    '\r': '&#13;',
    '\t': '&#9;',
  };
  return `"${xml.replace(/[&<>"\n\r\t]/g, (c) => escaped[c] as string)}"`;
};

// @trace SPEC-PIC-001 SPEC-PIC-003
const SVG: Picture = {
  format: 'svg',
  encoding: 'utf8',
  read(raw) {
    const content = attributes(ROOT.exec(raw)?.[0] ?? '').get('content');
    if (content === undefined) return undefined;
    const xml = decode(content.slice(1, -1));
    return xml.startsWith('%3C') ? decodeURIComponent(xml) : xml;
  },
  write(raw, xml) {
    return raw.replace(ROOT, (tag) => {
      const written = ` content=${quote(xml)}`;
      let isDone = false;
      const next = tag.replace(ATTRIBUTE, (whole, name) => {
        if (name !== 'content') return whole;
        isDone = true;
        return written;
      });
      return isDone ? next : tag.replace(/^<svg/, () => `<svg${written}`);
    });
  },
  redraw(raw, drawn, xml) {
    const before = ROOT.exec(raw);
    const bare = drawn.replace(ROOT, (tag) => {
      const known = attributes(tag);
      const lost = [...attributes(before?.[0] ?? '')].filter(([name]) => !known.has(name));
      const notes = NOTES.exec(raw.slice((before?.index ?? 0) + (before?.[0].length ?? 0)));
      const added = lost.map(([name, value]) => ` ${name}=${value}`).join('');
      return `${tag.slice(0, -1)}${added}>${notes?.[0].trim() ?? ''}`;
    });
    return SVG.write(bare, xml);
  },
  options(raw) {
    const style = attributes(ROOT.exec(raw)?.[0] ?? '').get('style') ?? '';
    const scheme = /color-scheme:\s*([a-z ]+)/.exec(style)?.[1]?.trim();
    const theme = scheme === 'light dark' ? 'auto' : scheme === 'dark' ? 'dark' : 'light';
    // 埋め込まないと、アイコンの絵がこのパソコンの中の場所を指し、ほかの人には見えない
    return ['--embed-svg-images', '--svg-theme', theme];
  },
};

interface Chunk {
  type: string;
  data: Buffer;
}
const SIGNATURE = '\x89PNG\r\n\x1a\n';
/** 絵ではない情報。元の画像のものを残す。 */
const NOT_DRAWN = ['tEXt', 'zTXt', 'iTXt', 'tIME', 'eXIf'];

/** PNG の部品。PNG でなければ空。Draw.io のアプリは、途中で切れた PNG を書くことがある。 */
function chunksOf(raw: string): Chunk[] {
  if (!raw.startsWith(SIGNATURE)) return [];
  const bytes = Buffer.from(raw, 'latin1');
  const chunks: Chunk[] = [];
  for (let at = SIGNATURE.length; at + 8 <= bytes.length; ) {
    const end = at + 8 + bytes.readUInt32BE(at);
    if (end > bytes.length) break;
    chunks.push({
      type: bytes.toString('latin1', at + 4, at + 8),
      data: bytes.subarray(at + 8, end),
    });
    at = end + 4;
  }
  return chunks;
}

function join(chunks: Chunk[]): string {
  const whole =
    chunks.at(-1)?.type === 'IEND' ? chunks : [...chunks, { type: 'IEND', data: Buffer.alloc(0) }];
  const parts = whole.map(({ type, data }) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  });
  return SIGNATURE + Buffer.concat(parts).toString('latin1');
}

const keyOf = ({ data }: Chunk) => data.toString('latin1', 0, data.indexOf(0));
/** 名前は書き出し方で違う。どちらも、中身は同じ形の図。 */
const isDiagram = (c: Chunk) =>
  /^(tEXt|zTXt)$/.test(c.type) && ['mxfile', 'mxGraphModel'].includes(keyOf(c));

/** 図のデータの入れ物を作る。種類と名前は、元と同じにする。 */
function packed(old: Chunk, xml: string): Chunk {
  const { type } = old;
  const text = Buffer.from(encodeURIComponent(xml), 'latin1');
  const isText = type === 'tEXt';
  const head = Buffer.from(`${keyOf(old)}${isText ? '\0' : '\0\0'}`, 'latin1');
  return { type, data: Buffer.concat([head, isText ? text : deflateRawSync(text)]) };
}

// @trace SPEC-PIC-001 SPEC-PIC-003
const PNG: Picture = {
  format: 'png',
  encoding: 'latin1',
  read(raw) {
    const chunk = chunksOf(raw).find(isDiagram);
    if (!chunk) return undefined;
    const body = chunk.data.subarray(keyOf(chunk).length + 1);
    if (chunk.type === 'tEXt') return decodeURIComponent(body.toString('latin1'));
    const rest = body.subarray(1);
    let text: Buffer;
    try {
      text = inflateRawSync(rest); // Draw.io の書き方
    } catch {
      text = inflateSync(rest); // PNG の決まりどおりの書き方
    }
    return decodeURIComponent(text.toString('utf8'));
  },
  write(raw, xml) {
    return join(chunksOf(raw).map((c) => (isDiagram(c) ? packed(c, xml) : c)));
  },
  redraw(raw, drawn, xml) {
    const [header, ...rest] = chunksOf(drawn).filter((c) => !NOT_DRAWN.includes(c.type));
    const kept = chunksOf(raw).filter((c) => NOT_DRAWN.includes(c.type));
    return PNG.write(join([header as Chunk, ...kept, ...rest]), xml);
  },
  options(raw) {
    const color = chunksOf(raw)[0]?.data[9];
    return color === 4 || color === 6 ? ['--transparent'] : [];
  },
};
