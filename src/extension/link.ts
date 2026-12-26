import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as vscode from 'vscode';
import { DIAGRAM } from '../core/files';
import { cellsAt, findLinks, type Link, linesOf } from '../core/links';
import { pictureOf } from '../core/picture';
import { xmlOf } from './figure';
import { sibling } from './files';
import { type Marks, type Picked, pluginCode } from './screen';

const MAX_BODY = 1_000_000;
const SETTING = 'drawml.linkSelection';

// @trace SPEC-VSC-019
const isOn = () => vscode.workspace.getConfiguration().get(SETTING, true);

/**
 * テキストと、開いている Draw.io の画面とで、選んでいるところを連動させる。
 *
 * Draw.io Integration には選択をやり取りする口がない。画面の中で動くプログラムを渡し、
 * このパソコンの中だけに開いたサーバーを通してやり取りする。つながらなければ、連動しないだけになる。
 */
// @trace SPEC-VSC-017 SPEC-VSC-018
export class SelectionLink implements vscode.Disposable {
  private readonly token = randomUUID();
  private readonly server = createServer((req, res) => this.answer(req, res));
  private address: Promise<string> | undefined;
  /** 図ごとの、つながっている画面。 */
  private readonly screens = new Map<string, Set<ServerResponse>>();
  /** 図ごとの、画面で見ているページ（0 から）。 */
  private readonly pages = new Map<string, number>();
  /** 最後にカーソルのあったテキスト。 */
  private editor: vscode.TextEditor | undefined;
  /** 最後に選んだのが図なら、テキストからの印は出さない。 */
  private isPickedInDiagram = false;
  private timer: NodeJS.Timeout | undefined;
  private readonly found = new Map<string, { version: string; links: Link[] }>();
  private readonly highlight = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.findMatchForeground'),
  });
  private readonly listeners = [
    vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => {
      // 図の変更を取り込んでカーソルがずれたときは、人が選んだのではない
      if (textEditor === vscode.window.activeTextEditor) this.selected(textEditor);
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => editor && this.selected(editor)),
    vscode.window.onDidChangeVisibleTextEditors(() => this.refresh()),
    vscode.workspace.onDidChangeTextDocument(({ document }) => {
      if (this.screens.size === 0) return;
      if (document.languageId === 'drawml' || DIAGRAM.test(document.uri.path)) this.refresh();
    }),
    vscode.workspace.onDidCloseTextDocument(({ uri }) => this.found.delete(uri.toString())),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration(SETTING)) return;
      for (const editor of vscode.window.visibleTextEditors) {
        editor.setDecorations(this.highlight, []);
      }
      this.refresh();
    }),
  ];

  constructor() {
    if (vscode.window.activeTextEditor) this.selected(vscode.window.activeTextEditor);
  }

  /** その図を開く画面に渡すプログラム。 */
  async plugins(uri: vscode.Uri): Promise<{ jsCode: string }[]> {
    if (!isOn() || !DIAGRAM.test(uri.path)) return [];
    try {
      this.address ??= this.listen();
      const address = await this.address;
      const query = `token=${this.token}&figure=${encodeURIComponent(uri.toString())}`;
      const to = (path: string) => `${address}/${path}?${query}`;
      return [
        { jsCode: pluginCode({ marks: to('marks'), picked: to('picked'), page: to('page') }) },
      ];
    } catch (e) {
      console.error('drawml:', e);
      this.address = undefined;
      return [];
    }
  }

  /** 開いている画面で見ているページ（0 から）。分からなければ undefined。 */
  // @trace SPEC-VSC-023
  pageOf(figure: vscode.Uri): number | undefined {
    return this.pages.get(figure.toString());
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const listener of this.listeners) listener.dispose();
    this.highlight.dispose();
    this.server.close();
    this.server.closeAllConnections();
  }

  private async listen(): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        this.server.off('error', reject);
        resolve();
      });
    });
    const { port } = this.server.address() as AddressInfo;
    const uri = await vscode.env.asExternalUri(vscode.Uri.parse(`http://127.0.0.1:${port}`));
    return uri.toString(true).replace(/\/$/, '');
  }

  private answer(req: IncomingMessage, res: ServerResponse): void {
    const { pathname, searchParams } = new URL(req.url ?? '', 'http://127.0.0.1');
    const figure = searchParams.get('figure');
    if (searchParams.get('token') !== this.token || !figure) {
      res.writeHead(403).end();
      return;
    }
    // 画面のアドレスは開くたびに変わる。知らない相手は、合言葉で断っている
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'GET' && pathname === '/marks') this.connect(figure, res);
    else if (req.method === 'POST' && pathname === '/picked') {
      this.receive(req, res, (body) => this.picked(vscode.Uri.parse(figure), body as Picked));
    } else if (req.method === 'POST' && pathname === '/page') {
      this.receive(req, res, (body) => this.pages.set(figure, Number(body)));
    } else res.writeHead(404).end();
  }

  private connect(figure: string, res: ServerResponse): void {
    const screens = this.screens.get(figure) ?? new Set();
    this.screens.set(figure, screens.add(res));
    res.on('close', () => {
      screens.delete(res);
      if (screens.size > 0) return;
      this.screens.delete(figure);
      this.pages.delete(figure);
      // 画面を閉じたら、そこで選んでいたものの印も消す
      this.showLines(vscode.Uri.parse(figure), []);
    });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write('\n');
    this.refresh();
  }

  private receive(
    req: IncomingMessage,
    res: ServerResponse,
    accept: (body: unknown) => void,
  ): void {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) req.destroy();
      else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        accept(JSON.parse(Buffer.concat(chunks).toString()));
        res.end();
      } catch (e) {
        console.error('drawml:', e);
        res.writeHead(400).end();
      }
    });
  }

  /** テキストで選んだとき。 */
  private selected(editor: vscode.TextEditor): void {
    if (editor.document.languageId !== 'drawml') return;
    this.editor = editor;
    this.isPickedInDiagram = false;
    editor.setDecorations(this.highlight, []);
    this.refresh();
  }

  /** 図で選んだとき。 */
  private picked(figure: vscode.Uri, { page, ids }: Picked): void {
    if (!isOn()) return;
    if (ids.length > 0) {
      this.isPickedInDiagram = true;
      this.refresh();
    }
    this.showLines(figure, linesOf(this.links(figure), page, ids));
  }

  private showLines(figure: vscode.Uri, lines: { line: number; lastLine: number }[]): void {
    const uri = sibling(figure, '.drawml').toString();
    const ranges = lines.map(({ line, lastLine }) => new vscode.Range(line, 0, lastLine, 0));
    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document.uri.toString() !== uri) continue;
      editor.setDecorations(this.highlight, ranges);
      const isInView = ranges.some((r) => editor.visibleRanges.some((v) => v.contains(r.start)));
      if (ranges[0] && !isInView) {
        editor.revealRange(ranges[0], vscode.TextEditorRevealType.InCenter);
      }
    }
  }

  /** 画面の印を、今の選択に合わせる。続けて変わったときは、まとめて 1 回にする。 */
  private refresh(): void {
    if (this.screens.size === 0) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      for (const [figure, screens] of this.screens) {
        const data = JSON.stringify(this.marks(vscode.Uri.parse(figure)));
        for (const screen of screens) screen.write(`data: ${data}\n\n`);
      }
    }, 30);
  }

  private marks(figure: vscode.Uri): Marks {
    const { editor } = this;
    if (!isOn() || !editor || this.isPickedInDiagram) return [];
    if (!vscode.window.visibleTextEditors.includes(editor)) return [];
    if (editor.document.uri.toString() !== sibling(figure, '.drawml').toString()) return [];
    const selected = editor.selections.map(({ start, end }) => ({
      start: start.line,
      // 行の頭までの選択は、その行を含まない
      end: end.character === 0 && end.line > start.line ? end.line - 1 : end.line,
    }));
    return cellsAt(this.links(figure), selected);
  }

  private links(figure: vscode.Uri): Link[] {
    const docOf = (uri: vscode.Uri) =>
      vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
    const doc = docOf(figure);
    const source = doc ? { version: doc.version, read: () => doc.getText() } : pngOf(figure);
    const text = docOf(sibling(figure, '.drawml'));
    if (!source || !text) return [];
    const key = figure.toString();
    const version = `${source.version} ${text.version}`;
    const known = this.found.get(key);
    if (known?.version === version) return known.links;
    let links: Link[] = [];
    try {
      links = findLinks(xmlOf(figure, source.read()), text.getText());
    } catch {
      // 読めない図とは連動しない。理由は、保存したときに知らせる
    }
    this.found.set(key, { version, links });
    return links;
  }
}

/** PNG は文字のファイルとして開かれないので、ディスクから読む。 */
function pngOf(uri: vscode.Uri): { version: number; read(): string } | undefined {
  const picture = pictureOf(uri.path);
  if (picture?.format !== 'png' || uri.scheme !== 'file') return undefined;
  const version = statSync(uri.fsPath, { throwIfNoEntry: false })?.mtimeMs;
  if (version === undefined) return undefined;
  return { version, read: () => readFileSync(uri.fsPath, picture.encoding) };
}
