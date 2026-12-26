import * as vscode from 'vscode';
import { alignText } from '../core/align';
import { completeId } from '../core/complete';
import { hashOf, RenameHistory, type Saved } from '../core/history';
import { ICONS } from '../core/icons';
import { type LineEdit, lineEdits } from '../core/lines';
import { t, useLanguage } from '../core/messages';
import { COLLAPSED, ID_PATTERN, LOOSE, SHAPES } from '../core/model';
import {
  checkBook,
  extractBook,
  pageAt,
  pageNames,
  patchBook,
  pullBook,
  rearrangeBook,
  rerouteBook,
  settleBook,
} from '../core/pages';
import type { ParseError } from '../core/parser';
import { type Mention, mentionAt, mentions, mentionsAt, renameColumn } from '../core/rename';
import { type SymbolItem, symbols } from '../core/symbols';
import { DIAGRAM, sibling } from './files';
import { SelectionLink } from './link';
import { RequirementList } from './requirements';

const LANGUAGE = 'drawml';

/** Draw.io Integration が、図を開くときに呼ぶ。package.json の isDrawioExtension で見つけてもらう。 */
interface Api {
  drawioExtensionV1: {
    getDrawioPlugins(context: { uri: vscode.Uri }): Promise<{ jsCode: string }[]>;
  };
}

export function activate(context: vscode.ExtensionContext): Api {
  useLanguage(vscode.env.language);
  const problems = vscode.languages.createDiagnosticCollection(LANGUAGE);
  const sync = new Sync(context.workspaceState);
  const link = new SelectionLink();
  const { renames } = sync;
  const requirements = new RequirementList(report);
  // Draw.io のアプリなど、VS Code の外での保存も拾う
  const figures = vscode.workspace.createFileSystemWatcher('**/*.{drawio,dio}', true, false, true);
  const check = (doc: vscode.TextDocument) => {
    if (doc.languageId === LANGUAGE) problems.set(doc.uri, diagnose(doc));
  };
  const opened = (doc: vscode.TextDocument) => {
    if (doc.languageId !== LANGUAGE) return;
    sync.remember(doc);
    renames.open(doc);
    check(doc);
  };

  context.subscriptions.push(
    problems,
    link,
    requirements,
    vscode.workspace.onDidOpenTextDocument(opened),
    vscode.workspace.onDidChangeTextDocument((e) => {
      check(e.document);
      renames.changed(e);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      problems.delete(doc.uri);
      renames.close(doc.uri);
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.uri.scheme !== 'file') return;
      if (doc.languageId === LANGUAGE) return report(() => sync.run(doc.uri, true));
      if (DIAGRAM.test(doc.uri.path)) return report(() => sync.run(sibling(doc.uri, '.drawml')));
    }),
    figures,
    figures.onDidChange((uri) => report(() => sync.run(sibling(uri, '.drawml')))),
    vscode.languages.registerCompletionItemProvider(
      LANGUAGE,
      { provideCompletionItems: suggestShapes },
      '@',
      '.',
    ),
    vscode.languages.registerCompletionItemProvider(
      LANGUAGE,
      { provideCompletionItems: suggestIds },
      ' ',
      '(',
      '.',
    ),
    vscode.languages.registerRenameProvider(LANGUAGE, {
      prepareRename: (doc, position) => rangeOf(findMention(doc, position)),
      provideRenameEdits: (doc, position, name) => renameId(doc, position, name, renames),
    }),
    vscode.languages.registerCodeActionsProvider(
      LANGUAGE,
      { provideCodeActions: suggestFixes },
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] },
    ),
    vscode.languages.registerDefinitionProvider(LANGUAGE, {
      provideDefinition: (doc, position) =>
        locate(doc, position).flatMap((m) => (m.isDefinition ? locationOf(doc, m) : [])),
    }),
    vscode.languages.registerReferenceProvider(LANGUAGE, {
      provideReferences: (doc, position, { includeDeclaration }) =>
        locate(doc, position).flatMap((m) =>
          m.isDefinition && !includeDeclaration ? [] : locationOf(doc, m),
        ),
    }),
    // @trace SPEC-VSC-027
    vscode.languages.registerDocumentFormattingEditProvider(LANGUAGE, {
      provideDocumentFormattingEdits: (doc) => {
        const text = doc.getText();
        return lineEdits(text, alignText(text)).map(
          (e) => new vscode.TextEdit(...replacement(doc, e)),
        );
      },
    }),
    vscode.languages.registerDocumentSymbolProvider(LANGUAGE, {
      provideDocumentSymbols: (doc) => symbols(doc.getText()).map((s) => symbolOf(doc, s)),
    }),
    vscode.commands.registerCommand('drawml.extract', (uri?: vscode.Uri) =>
      report(() => sync.extract(uri ?? activeUri())),
    ),
    vscode.commands.registerCommand('drawml.openDiagram', () => report(() => openDiagram(sync))),
    vscode.commands.registerCommand('drawml.reroute', () =>
      report(() => sync.reroute(activeUri())),
    ),
    vscode.commands.registerCommand('drawml.rearrange', () =>
      report(() => sync.rearrange(activeUri(), (figure) => link.pageOf(figure))),
    ),
    vscode.commands.registerCommand('drawml.listRequirements', () =>
      report(async () => {
        const editor = vscode.window.activeTextEditor?.document;
        const uri =
          requirements.activeUri ?? (editor?.languageId === LANGUAGE ? editor.uri : undefined);
        if (!uri) throw new Error(t().openTextFirst);
        await requirements.show(uri);
      }),
    ),
  );
  vscode.workspace.textDocuments.forEach(opened);
  return { drawioExtensionV1: { getDrawioPlugins: ({ uri }) => link.plugins(uri) } };
}

// @trace SPEC-VSC-009
function suggestShapes(
  doc: vscode.TextDocument,
  position: vscode.Position,
): vscode.CompletionItem[] {
  const before = doc.lineAt(position).text.slice(0, position.character);
  const at = /^\s*(?!#).*\]\s*(?:@\S+\s+)?(@\S*)$/.exec(before)?.[1];
  if (at === undefined || at.includes('(')) return [];
  const range = new vscode.Range(position.translate(0, -at.length), position);
  const item = (label: string, detail: string, name = label) => {
    const found = new vscode.CompletionItem(`@${label}`, vscode.CompletionItemKind.EnumMember);
    found.detail = detail;
    found.range = range;
    found.insertText = `@${name}`;
    return found;
  };
  const folded = item(COLLAPSED, t().collapsedMark);
  // 形の後ろに書けるのは、折りたたみの印だけ
  if (/\]\s*@\S+\s+@\S*$/.test(before)) return [folded];
  // グループに付けられる形はパッケージだけ
  if (/^\s*group\s+[^\s[]/.test(before)) return [item('package', ''), folded];
  const like = item('like', t().likeDetail);
  like.insertText = new vscode.SnippetString('@like($1)');
  like.command = { command: 'editor.action.triggerSuggest', title: '' };
  return [
    folded,
    like,
    ...SHAPES.map((name) => {
      const found = item(name, '');
      // 要求は欄がないと書き間違いになるので、欄ごと入れる。クラスと表も、中の書き方が分かるように入れる
      if (name === 'requirement') {
        found.insertText = new vscode.SnippetString(
          `@${name} {\n\tid: \${1:REQ-001}\n\ttext: $2\n}`,
        );
      }
      if (name === 'class') {
        found.insertText = new vscode.SnippetString(
          `@${name} {\n\t\${1:+ name: String}\n\t--\n\t$2\n}`,
        );
      }
      if (name === 'table') {
        found.insertText = new vscode.SnippetString(`@${name} {\n\tPK \${1:id}\n\t$2\n}`);
      }
      return found;
    }),
    // 略称でも探せるように並べ、選んだら正式な名前を入れる
    ...ICONS.flatMap(({ name, title, aliases }) =>
      [name, ...aliases].map((label) => item(label, title, name)),
    ),
  ];
}

// @trace SPEC-VSC-012
function suggestIds(
  doc: vscode.TextDocument,
  position: vscode.Position,
  _: vscode.CancellationToken,
  { triggerCharacter }: vscode.CompletionContext,
): vscode.CompletionItem[] {
  const { line, character } = position;
  const slot = completeId(doc.getText(), line, character, triggerCharacter === ' ');
  if (!slot) return [];
  const inserting = new vscode.Range(line, slot.start, line, character);
  const replacing = new vscode.Range(line, slot.start, line, slot.end);
  if (slot.columns) {
    return slot.columns.map(({ ref, member }, i) => {
      const item = new vscode.CompletionItem(
        { label: ref, description: member === ref ? '' : member.replace(/\s+/g, ' ') },
        vscode.CompletionItemKind.Field,
      );
      item.range = { inserting, replacing };
      item.insertText = ref;
      item.sortText = String(i).padStart(5, '0');
      return item;
    });
  }
  return slot.nodes.map(({ id, label, group }, i) => {
    const description = label.replace(/\s+/g, ' ');
    const kind = group ? vscode.CompletionItemKind.Module : vscode.CompletionItemKind.Variable;
    const item = new vscode.CompletionItem({ label: id, description }, kind);
    item.range = { inserting, replacing };
    item.insertText = id;
    // つながっていない印（?）の上でも、候補を絞り込まずに出す
    const isLoose = doc.getText(inserting) === LOOSE;
    item.filterText = `${isLoose ? LOOSE : ''}${id} ${description}`;
    item.sortText = String(i).padStart(5, '0');
    return item;
  });
}

const rangeOf = ({ id, line, start }: Mention) =>
  new vscode.Range(line, start, line, start + id.length);

// @trace SPEC-VSC-015
const locate = (doc: vscode.TextDocument, { line, character }: vscode.Position) =>
  mentionsAt(doc.getText(), line, character);
const locationOf = (doc: vscode.TextDocument, mention: Mention) =>
  new vscode.Location(doc.uri, rangeOf(mention));

function findMention(doc: vscode.TextDocument, position: vscode.Position): Mention {
  const found = mentionAt(doc.getText(), position.line, position.character);
  if (!found) throw new Error(t().notAnId);
  return found;
}

// @trace SPEC-VSC-011
function renameId(
  doc: vscode.TextDocument,
  position: vscode.Position,
  name: string,
  renames: RenameMemory,
): vscode.WorkspaceEdit {
  const columns = renameColumn(doc.getText(), position.line, position.character, name);
  if (columns) {
    if (columns.length === 0) throw new Error(t().badColumn(name));
    const edit = new vscode.WorkspaceEdit();
    for (const { line, start, end, text } of columns)
      edit.replace(doc.uri, new vscode.Range(line, start, line, end), text);
    return edit;
  }
  const { id, page } = findMention(doc, position);
  const all = mentions(doc.getText()).filter((m) => m.page === page);
  if (!new RegExp(`^${ID_PATTERN}$`, 'u').test(name)) throw new Error(t().badId(name));
  if (name !== id && all.some((m) => m.id === name)) throw new Error(t().idInUse(name));
  const edit = new vscode.WorkspaceEdit();
  const found = all.filter((m) => m.id === id);
  for (const m of found) edit.replace(doc.uri, rangeOf(m), name);
  if (name !== id) renames.of(doc).ask(plain(doc.getText()), found, name);
  return edit;
}

const SYMBOL_KINDS = {
  page: vscode.SymbolKind.File,
  group: vscode.SymbolKind.Module,
  node: vscode.SymbolKind.Variable,
};

// @trace SPEC-VSC-014
function symbolOf(doc: vscode.TextDocument, item: SymbolItem): vscode.DocumentSymbol {
  const { kind, name, id, line, start, end, lastLine, children } = item;
  const symbol = new vscode.DocumentSymbol(
    name,
    id === undefined || id === name ? '' : id,
    SYMBOL_KINDS[kind],
    new vscode.Range(line, 0, lastLine, doc.lineAt(lastLine).text.length),
    new vscode.Range(line, start, line, end),
  );
  symbol.children = children.map((c) => symbolOf(doc, c));
  return symbol;
}

const rangeOfError = ({ line, start, end }: ParseError) =>
  new vscode.Range(line - 1, start, line - 1, end);

// @trace SPEC-VSC-003
function diagnose(doc: vscode.TextDocument): vscode.Diagnostic[] {
  return checkBook(doc.getText()).map((e) => {
    const found = new vscode.Diagnostic(
      rangeOfError(e),
      e.message,
      vscode.DiagnosticSeverity.Error,
    );
    found.source = LANGUAGE;
    return found;
  });
}

// @trace SPEC-VSC-016
function suggestFixes(
  doc: vscode.TextDocument,
  selected: vscode.Range,
  { diagnostics }: vscode.CodeActionContext,
): vscode.CodeAction[] {
  return checkBook(doc.getText()).flatMap((e) => {
    const range = rangeOfError(e);
    if (e.fix === undefined || !range.intersection(selected)) return [];
    const action = new vscode.CodeAction(t().changeTo(e.fix), vscode.CodeActionKind.QuickFix);
    action.edit = new vscode.WorkspaceEdit();
    action.edit.replace(doc.uri, range, e.fix);
    action.diagnostics = diagnostics.filter((d) => d.range.isEqual(range));
    action.isPreferred = true;
    return [action];
  });
}

async function report(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (e) {
    console.error('drawml:', e);
    vscode.window.showErrorMessage(`drawml: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 今開いているタブのファイル。Draw.io の画面のように、文字の編集画面でないものも含む。 */
function activeUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom)
    return input.uri;
  return undefined;
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  return vscode.workspace.fs.stat(uri).then(
    () => true,
    () => false,
  );
}

async function diagramOf(text: vscode.Uri): Promise<vscode.Uri> {
  const dio = sibling(text, '.dio');
  const drawio = sibling(text, '.drawio');
  return !(await exists(drawio)) && (await exists(dio)) ? dio : drawio;
}

/** テキストか図を開いているとき、その図。 */
async function existingDiagram(active: vscode.Uri | undefined): Promise<vscode.Uri> {
  const isText = active?.path.endsWith('.drawml');
  if (!active || !(isText || DIAGRAM.test(active.path))) throw new Error(t().openEitherFirst);
  const uri = isText ? await diagramOf(active) : active;
  if (!(await exists(uri))) throw new Error(t().noDiagramYet);
  return uri;
}

/** 図を横に開く。まだなければ、保存してあるテキストから作る。 */
// @trace SPEC-VSC-021
async function openDiagram(sync: Sync): Promise<void> {
  const uri = activeUri();
  if (!uri?.path.endsWith('.drawml')) throw new Error(t().openTextFirst);
  const target = await diagramOf(uri);
  if (!(await exists(target))) {
    const doc = await vscode.workspace.openTextDocument(uri);
    if (doc.isDirty) throw new Error(t().noDiagramYet);
    if (checkBook(doc.getText()).length > 0) throw new Error(t().errorsNoDiagram);
    await sync.run(uri, true);
    if (!(await exists(target))) throw new Error(t().noDiagramYet);
  }
  await vscode.commands.executeCommand('vscode.open', target, vscode.ViewColumn.Beside);
}

/** 新しい内容のファイルを作る。あれば中身を差し替える。 */
async function writeText(uri: vscode.Uri, text: string): Promise<void> {
  if (!(await exists(uri))) {
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
    return;
  }
  const doc = await vscode.workspace.openTextDocument(uri);
  if (!(await rewrite(doc, doc.version, text))) throw new Error(cannotWrite(uri));
}

/** クラスや表が伸びて重なる図形を、下にずらすか。 */
// @trace SPEC-VSC-022
const isPushing = () => vscode.workspace.getConfiguration().get('drawml.makeRoom', true);

const cannotWrite = (uri: vscode.Uri) => t().cannotWrite(vscode.workspace.asRelativePath(uri));

/**
 * 変わった行だけを書き換えて保存する。開かれていれば、その画面にも反映される。
 * version の後に誰かが変えていたら、その変更を消さないように、何もせず false を返す。
 */
async function rewrite(
  doc: vscode.TextDocument,
  version: number,
  text: string,
  save = true,
): Promise<boolean> {
  if (doc.version !== version) return false;
  const edit = new vscode.WorkspaceEdit();
  for (const e of lineEdits(doc.getText(), text)) edit.replace(doc.uri, ...replacement(doc, e));
  if (!(await vscode.workspace.applyEdit(edit))) return false;
  if (save) {
    if (!(await doc.save())) throw new Error(cannotWrite(doc.uri));
    lastWritten.set(doc.uri.toString(), plain(text));
  }
  return true;
}

/** この拡張機能が最後に書いた内容。 */
const lastWritten = new Map<string, string>();
/** 待っても追いつかなかったときの、ディスクの内容。同じ内容を二度は待たない。 */
const gaveUp = new Map<string, string>();

const plain = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

/**
 * ファイルを開く。VS Code の外で保存された直後は、開いてある内容が古いので、追いつくのを待つ。
 *
 * 自分の保存と外での保存が重なると、VS Code は外での変更に気づかないままになる。
 * 開いてある内容が、自分が最後に書いたままなら、ディスクの方が新しいので読み直す。
 * isLatest が false なら、どちらが新しいか分からない。
 */
// @trace SPEC-VSC-006
async function openLatest(
  uri: vscode.Uri,
): Promise<{ doc: vscode.TextDocument; isLatest: boolean }> {
  const key = uri.toString();
  const doc = await vscode.workspace.openTextDocument(uri);
  let disk = '';
  for (let i = 0; i < 40; i++) {
    if (doc.isDirty) return { doc, isLatest: true };
    disk = plain(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
    if (disk === plain(doc.getText())) {
      gaveUp.delete(key);
      return { doc, isLatest: true };
    }
    if (disk === gaveUp.get(key)) return { doc, isLatest: false };
    await new Promise((r) => setTimeout(r, 50));
  }
  if (plain(doc.getText()) === lastWritten.get(key) && (await rewrite(doc, doc.version, disk))) {
    return { doc, isLatest: true };
  }
  gaveUp.set(key, disk);
  return { doc, isLatest: false };
}

function status(message: string): void {
  vscode.window.setStatusBarMessage(message, 5000);
}

/**
 * Draw.io の画面に、今の図を渡し直す。その間に図が変わったら false。
 *
 * 画面は、前回受け取った図との差だけを取り込む。画面での編集は「前回受け取った図」に入らないので、
 * そのままでは、画面で消した図形を足し直しても差がないとみなされ、画面に出ない。
 * 内容が同じままでは渡らないので、末尾に改行を足す。この改行は、続く書き込みで消える。
 */
// @trace SPEC-VSC-010
async function refreshDrawio(doc: vscode.TextDocument): Promise<boolean> {
  const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs);
  const isShown = tabs.some(
    ({ input }) =>
      input instanceof vscode.TabInputCustom && input.uri.toString() === doc.uri.toString(),
  );
  // 前回書いたままなら、画面の基準も最新
  if (!isShown || plain(doc.getText()) === lastWritten.get(doc.uri.toString())) return true;
  const edit = new vscode.WorkspaceEdit();
  edit.insert(doc.uri, doc.lineAt(doc.lineCount - 1).range.end, '\n');
  if (!(await vscode.workspace.applyEdit(edit))) return false;
  const { version } = doc;
  // 取り込みが重なると、画面が図を書き戻してしまうので、終わるのを待つ
  await new Promise((r) => setTimeout(r, 300));
  return doc.version === version;
}

/** 行の置き換えを、VS Code の範囲と文字列にする。 */
function replacement(doc: vscode.TextDocument, edit: LineEdit): [vscode.Range, string] {
  const { start, end, lines } = edit;
  if (end < doc.lineCount) {
    return [new vscode.Range(start, 0, end, 0), lines.map((l) => `${l}\n`).join('')];
  }
  // 最後の行まで置き換えるときは、直前の行の終わりから
  const last = doc.lineAt(doc.lineCount - 1).range.end;
  if (start === 0) return [new vscode.Range(new vscode.Position(0, 0), last), lines.join('\n')];
  const from = doc.lineAt(start - 1).range.end;
  return [new vscode.Range(from, last), lines.map((l) => `\n${l}`).join('')];
}

/** 開いているテキストごとの、名前の変更の記録。保存前のまま VS Code を閉じても、続きから使えるようにする。 */
// @trace SPEC-VSC-024
class RenameMemory {
  private readonly histories = new Map<string, RenameHistory>();

  constructor(private readonly memory: vscode.Memento) {}

  open(doc: vscode.TextDocument): void {
    this.of(doc);
  }

  of(doc: vscode.TextDocument): RenameHistory {
    const key = doc.uri.toString();
    const known = this.histories.get(key);
    if (known) return known;
    const text = plain(doc.getText());
    const saved = this.memory.get<{ hash: string; steps: Saved }>(`renames:${key}`);
    // 変更を捨てて開き直したときは、内容が違うので使わない
    const isSame = saved?.hash === hashOf(text);
    const history = new RenameHistory(text, isSame ? saved?.steps : undefined);
    if (saved && !isSame) void this.memory.update(`renames:${key}`, undefined);
    this.histories.set(key, history);
    return history;
  }

  changed({ document, contentChanges, reason }: vscode.TextDocumentChangeEvent): void {
    if (contentChanges.length === 0) return;
    this.histories
      .get(document.uri.toString())
      ?.changed(plain(document.getText()), reason !== undefined);
    this.save(document);
  }

  close(uri: vscode.Uri): void {
    this.histories.delete(uri.toString());
  }

  save(doc: vscode.TextDocument): void {
    const key = doc.uri.toString();
    const steps = this.histories.get(key)?.save();
    const name = `renames:${key}`;
    if (!steps && this.memory.get(name) === undefined) return;
    void this.memory.update(name, steps && { hash: hashOf(plain(doc.getText())), steps });
  }
}

class Sync {
  private queue: Promise<void> = Promise.resolve();
  private isWriting = false;
  readonly renames: RenameMemory;

  constructor(private readonly memory: vscode.Memento) {
    this.renames = new RenameMemory(memory);
  }

  /** 前回反映したテキストの記憶がなければ、開いたときの内容を使う。 */
  remember(doc: vscode.TextDocument): void {
    if (doc.isDirty || this.base(doc.uri) !== undefined || checkBook(doc.getText()).length > 0) {
      return;
    }
    void this.setBase(doc.uri, doc.getText());
  }

  /**
   * 図の変更をテキストに取り込んでから、テキストの変更を図に反映する。
   * テキストが保存前なら、取り込むだけにして、保存も反映もしない。
   */
  run(uri: vscode.Uri, isSavedByUser = false): Promise<void> {
    // 書き込み中に来た保存には、自分の保存と人の保存が混ざる。
    // 何度そろえても結果は同じなので捨てずに行い、「変更はありません」の表示だけを省く
    const isQuiet = this.isWriting;
    const next = this.queue.then(() => this.sync(uri, isSavedByUser, isQuiet));
    this.queue = next.catch(() => {});
    return next;
  }

  private async sync(uri: vscode.Uri, isSavedByUser: boolean, isQuiet: boolean): Promise<void> {
    // 書く前に編集が入ったら、読み直してやり直す
    for (let i = 0; i < 10; i++) if (await this.trySync(uri, isSavedByUser, isQuiet)) return;
    throw new Error(t().stillEditing);
  }

  /** 途中で編集が入って、やり直しが要るときは false。 */
  // @trace SPEC-VSC-002 SPEC-VSC-004 SPEC-VSC-005
  private async trySync(
    uri: vscode.Uri,
    isSavedByUser: boolean,
    isQuiet: boolean,
  ): Promise<boolean> {
    if (!(await exists(uri))) return true;
    const target = await diagramOf(uri);
    const hasFigure = await exists(target);
    if (!hasFigure && !isSavedByUser) return true;
    const opened = hasFigure ? await openLatest(target) : undefined;
    if (opened && !opened.isLatest) {
      const name = vscode.workspace.asRelativePath(target);
      throw new Error(t().changedOutside(name));
    }
    const figure = opened?.doc;
    const { doc, isLatest } = await openLatest(uri);
    // 図の編集の途中なら、図が保存されたときに取り込む
    if (figure?.isDirty && !isSavedByUser) return true;

    const version = { text: doc.version, figure: figure?.version ?? 0 };
    const text = doc.getText();
    // 保存が終わる瞬間に編集が入ると、isDirty が false のままになることがある。
    // ディスクと違えば書きかけとして扱い、勝手に保存しない
    const isDraft = doc.isDirty || !isLatest;
    if (checkBook(text).length > 0) {
      const what = isSavedByUser ? t().errorsNotApplied : t().errorsNotPulled;
      status(`$(error) drawml: ${what}`);
      return true;
    }
    const history = this.renames.of(doc);
    const [renames, mark] = [history.renames(), history.mark()];
    const source = figure?.getText() ?? '';
    // ほかのアプリが保存している途中は、空に見えることがある。書き終わればまた呼ばれる
    if (source.trim() === '' && !isSavedByUser) return true;
    const pulled =
      source.trim() === ''
        ? { text, xml: source, base: undefined, conflicts: [] }
        : pullBook(source, text, this.base(uri), isDraft, renames);
    const patched = isDraft
      ? { xml: pulled.xml, changed: false, warnings: [], pushed: 0 }
      : patchBook(pulled.xml, pulled.text, pulled.base, isPushing());
    const settled = isDraft ? pulled.text : settleBook(patched.xml, pulled.text);

    this.isWriting = true;
    try {
      // 先に図を書く。テキストを先に書いて途中で止まると、付け替える前の id をまた取り込んでしまう
      if (patched.xml !== source) {
        if (!figure) await writeText(target, patched.xml);
        else {
          if (figure.version !== version.figure || !(await refreshDrawio(figure))) return false;
          if (!(await rewrite(figure, figure.version, patched.xml))) return false;
        }
      }
      if (settled !== text) {
        if (!(await rewrite(doc, version.text, settled, !isDraft))) return false;
      }
      const synced = isDraft && pulled.base !== undefined ? pulled.base : settled;
      await this.setBase(uri, synced);
      if (!isDraft) {
        history.sync(mark);
        this.renames.save(doc);
      }
    } finally {
      this.isWriting = false;
    }

    const done = [
      settled !== text ? vscode.workspace.asRelativePath(uri) : '',
      patched.xml !== source ? vscode.workspace.asRelativePath(target) : '',
    ].filter((m) => m !== '');
    if (done.length > 0) status(`$(check) drawml: ${t().updated(done.join(', '))}`);
    else if (isSavedByUser && !isQuiet) status(`$(check) drawml: ${t().noChanges}`);
    const warnings = [...pulled.conflicts, ...patched.warnings];
    if (warnings.length > 0) vscode.window.showWarningMessage(`drawml: ${warnings.join(' / ')}`);
    // @trace SPEC-VSC-022
    if (patched.pushed > 0) {
      const unpushed = patchBook(pulled.xml, pulled.text, pulled.base).xml;
      this.offerUndo(target, t().pushedDown(patched.pushed), patched.xml, unpushed);
    }
    return true;
  }

  // @trace SPEC-VSC-001
  async extract(uri: vscode.Uri | undefined): Promise<void> {
    if (!uri || !DIAGRAM.test(uri.path)) {
      throw new Error(t().openDiagramFirst);
    }
    const source = (await vscode.workspace.openTextDocument(uri)).getText();
    const result = extractBook(source);
    const target = sibling(uri, '.drawml');
    if (await exists(target)) {
      const name = vscode.workspace.asRelativePath(target);
      const answer = await vscode.window.showWarningMessage(
        t().confirmRecreate(name),
        { modal: true },
        t().recreate,
      );
      if (answer !== t().recreate) return;
    }
    this.isWriting = true;
    try {
      if (result.xml !== source) await writeText(uri, result.xml);
      await this.setBase(target, result.text);
      await writeText(target, result.text);
    } finally {
      this.isWriting = false;
    }
    const doc = await vscode.workspace.openTextDocument(target);
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside });
    if (result.hidden > 0) {
      vscode.window.showInformationMessage(`drawml: ${t().hiddenShapes(result.hidden)}`);
    }
  }

  /** 図形の上を通っている矢印を引き直す。図が保存前なら、保存しない。 */
  // @trace SPEC-VSC-020
  async reroute(active: vscode.Uri | undefined): Promise<void> {
    const uri = await existingDiagram(active);

    let result: ReturnType<typeof rerouteBook> | undefined;
    let before = '';
    await this.change(uri, (source) => {
      before = source;
      result = rerouteBook(source);
      return result.xml;
    });
    const { moved, left, xml } = result as ReturnType<typeof rerouteBook>;
    const warning = left > 0 ? `drawml: ${t().notRerouted(left)}` : undefined;
    if (warning) vscode.window.showWarningMessage(warning);
    if (moved === 0) {
      if (!warning) vscode.window.showInformationMessage(`drawml: ${t().nothingToReroute}`);
      return;
    }
    this.offerUndo(uri, t().rerouted(moved), xml, before);
  }

  /** 開いているページの図形を並べ直す。図が保存前なら、保存しない。 */
  // @trace SPEC-VSC-023
  async rearrange(
    active: vscode.Uri | undefined,
    shownPage: (figure: vscode.Uri) => number | undefined,
  ): Promise<void> {
    const uri = await existingDiagram(active);
    const source = (await vscode.workspace.openTextDocument(uri)).getText();
    const names = pageNames(source);
    const editor = vscode.window.activeTextEditor;
    const isInText = editor?.document.uri.toString() === active?.toString();
    let page: number | undefined = names.length > 1 ? undefined : 0;
    if (page === undefined && editor && isInText && active?.path.endsWith('.drawml')) {
      page = pageAt(source, editor.document.getText(), editor.selection.active.line);
    } else page ??= shownPage(uri);
    if (page === undefined || page >= names.length) {
      const items = names.map((label, index) => ({ label, index }));
      const picked = await vscode.window.showQuickPick(items, { placeHolder: t().whichPage });
      if (!picked) return;
      page = picked.index;
    }

    const target = page;
    let [before, after] = ['', ''];
    await this.change(uri, (now) => {
      before = now;
      after = rearrangeBook(now, target);
      return after;
    });
    if (after === before) {
      vscode.window.showInformationMessage(`drawml: ${t().alreadyArranged}`);
      return;
    }
    this.offerUndo(uri, t().rearranged, after, before);
  }

  /** 図を after にしたことを知らせ、ボタンで before に戻せるようにする。その後に変わっていれば、戻さない。 */
  private offerUndo(uri: vscode.Uri, message: string, after: string, before: string): void {
    // 図の画面を開いていなくても戻せるように、ボタンを出す。押されるまで、ほかの処理は待たせない
    const answer = vscode.window.showInformationMessage(`drawml: ${message}`, t().undo);
    void answer.then((button) => {
      if (button !== t().undo) return;
      return report(() =>
        this.change(uri, (now) => {
          if (plain(now) === plain(after)) return before;
          throw new Error(t().cannotUndo(vscode.workspace.asRelativePath(uri)));
        }),
      );
    });
  }

  /** 図だけを書き換える。同期と重ならないように、順番を待つ。 */
  private change(uri: vscode.Uri, edit: (source: string) => string): Promise<void> {
    const next = this.queue.then(async () => {
      // 書く前に編集が入ったら、読み直してやり直す
      for (let i = 0; i < 10; i++) {
        const { doc, isLatest } = await openLatest(uri);
        if (!isLatest) throw new Error(t().changedOutside(vscode.workspace.asRelativePath(uri)));
        const { version, isDirty } = doc;
        const source = doc.getText();
        const xml = edit(source);
        if (xml === source) return;
        this.isWriting = true;
        try {
          if (doc.version !== version || !(await refreshDrawio(doc))) continue;
          if (await rewrite(doc, doc.version, xml, !isDirty)) return;
        } finally {
          this.isWriting = false;
        }
      }
      throw new Error(t().stillEditing);
    });
    this.queue = next.catch(() => {});
    return next;
  }

  private base(uri: vscode.Uri): string | undefined {
    return this.memory.get<string>(`base:${uri.toString()}`);
  }
  private async setBase(uri: vscode.Uri, text: string): Promise<void> {
    await this.memory.update(`base:${uri.toString()}`, text);
  }
}
