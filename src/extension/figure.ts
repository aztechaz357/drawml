import * as vscode from 'vscode';
import { draw, findApp } from '../app/draw';
import { t } from '../core/messages';
import { type Picture, pictureOf } from '../core/picture';
import { openLatest, refreshDrawio, rewrite } from './documents';

/** ある時点の図。 */
export interface Snapshot {
  /** 図のデータ。 */
  xml: string;
  /**
   * 図のデータを差し替える。読んだ後に誰かが変えていたら、何も書かずに false を返す。
   * 見た目が変わるなら（isRedrawn）、画像の絵も描き直す。描き直せなければ、何も書かずに例外にする。
   */
  write(xml: string, isRedrawn?: boolean, save?: boolean): Promise<boolean>;
}

/** 図のファイル。 */
export interface Figure {
  /** false なら、開いてある内容とディスクの、どちらが新しいか分からない。 */
  isLatest: boolean;
  isDirty(): boolean;
  read(): Snapshot;
}

export function openFigure(uri: vscode.Uri): Promise<Figure> {
  const picture = pictureOf(uri.path);
  return picture?.format === 'png' ? openPng(uri, picture) : openText(uri, picture);
}

const nameOf = (uri: vscode.Uri) => vscode.workspace.asRelativePath(uri);

/** 図のファイルの中身 raw から、図のデータを取り出す。図のデータがない画像なら例外。 */
export function xmlOf(uri: vscode.Uri, raw: string): string {
  const picture = pictureOf(uri.path);
  const xml = picture ? picture.read(raw) : raw;
  if (xml === undefined) throw new Error(t().noFigureIn(nameOf(uri)));
  return xml;
}

// @trace SPEC-PIC-002 SPEC-PIC-004
async function redraw(picture: Picture, raw: string, xml: string): Promise<string> {
  const app = findApp(vscode.workspace.getConfiguration().get<string>('drawml.drawioPath'));
  const location = vscode.ProgressLocation.Window;
  return vscode.window.withProgress({ location, title: t().drawing }, () =>
    draw(picture, raw, xml, app),
  );
}

/** .drawio と .drawio.svg。開いている画面と、同じ内容を分け合う。 */
async function openText(uri: vscode.Uri, picture?: Picture): Promise<Figure> {
  const { doc, isLatest } = await openLatest(uri);
  return {
    isLatest,
    isDirty: () => doc.isDirty,
    read() {
      const { version } = doc;
      const raw = doc.getText();
      return {
        xml: xmlOf(uri, raw),
        async write(xml, isRedrawn = true, save = true) {
          let next = xml;
          if (picture) {
            next = isRedrawn ? await redraw(picture, raw, xml) : picture.write(raw, xml);
          }
          if (doc.version !== version || !(await refreshDrawio(doc))) return false;
          return rewrite(doc, doc.version, next, save);
        },
      };
    },
  };
}

/** その PNG を開いている Draw.io の画面。 */
const screensOf = (uri: vscode.Uri) =>
  vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .flatMap((tab) => {
      const { input } = tab;
      const isShown =
        input instanceof vscode.TabInputCustom &&
        input.uri.toString() === uri.toString() &&
        input.viewType.startsWith('hediet.vscode-drawio');
      return isShown ? [{ tab, viewType: input.viewType }] : [];
    });

/**
 * .drawio.png。画面での保存前の変更は、外からは読めない。
 * 画面はファイルの変更に追いつかず、後で保存すると変更を消してしまうので、書いた後に開き直す。
 */
// @trace SPEC-PIC-006
async function openPng(uri: vscode.Uri, picture: Picture): Promise<Figure> {
  const load = async () =>
    Buffer.from(await vscode.workspace.fs.readFile(uri)).toString(picture.encoding);
  const raw = await load();
  const isDirty = () => screensOf(uri).some(({ tab }) => tab.isDirty);
  const keepEdits = () => {
    if (isDirty()) throw new Error(t().unsavedPicture(nameOf(uri)));
  };
  return {
    isLatest: true,
    isDirty,
    read: () => ({
      xml: xmlOf(uri, raw),
      async write(xml, isRedrawn = true) {
        keepEdits();
        const next = isRedrawn ? await redraw(picture, raw, xml) : picture.write(raw, xml);
        if ((await load()) !== raw) return false;
        keepEdits();
        const reopen = await closeScreens(uri);
        try {
          await vscode.workspace.fs.writeFile(uri, Buffer.from(next, picture.encoding));
        } finally {
          await reopen();
        }
        return true;
      },
    }),
  };
}

/** 画面を閉じ、同じ場所に開き直す処理を返す。 */
async function closeScreens(uri: vscode.Uri): Promise<() => Promise<void>> {
  const screens = screensOf(uri).map(({ tab, viewType }) => ({
    tab,
    viewType,
    options: {
      viewColumn: tab.group.viewColumn,
      preserveFocus: !(tab.isActive && tab.group.isActive),
      preview: tab.isPreview,
      // 後ろに隠れていた画面は、前に出さない
      background: !tab.isActive,
    },
  }));
  if (screens.length > 0) await vscode.window.tabGroups.close(screens.map((s) => s.tab));
  return async () => {
    for (const { viewType, options } of screens) {
      await vscode.commands.executeCommand('vscode.openWith', uri, viewType, options);
    }
  };
}
