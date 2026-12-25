/** Draw.io の画面とのやり取り。page は図の何番目のページか（0 から）。 */
export type Marks = { page: number; ids: string[] }[];
export interface Picked {
  page: number;
  ids: string[];
}

export interface ScreenConfig {
  /** 目立たせるものを受け取るアドレス。 */
  marks: string;
  /** 選んだものを送るアドレス。 */
  picked: string;
  /** 見ているページを送るアドレス。 */
  page: string;
}

/** 画面の中にあるもののうち、使うところだけ。 */
interface Listenable {
  addListener(event: string, listener: () => void): void;
}
interface Graph {
  model: Listenable & { getCell(id: string): unknown };
  view: { getState(cell: unknown): unknown };
  getSelectionModel(): Listenable;
  getSelectionCells(): { id: string }[];
}
interface EditorUi {
  editor: Listenable & { graph: Graph };
  pages: unknown[] | null;
  currentPage: unknown;
}
declare const Draw: { loadPlugin(run: (ui: EditorUi) => void): void };
declare const mxEvent: { CHANGE: string };
declare const mxCellHighlight: new (
  graph: Graph,
  color: string,
  width: number,
) => { highlight(state: unknown): void; destroy(): void };
declare const document: { hasFocus(): boolean };
declare const EventSource: new (
  url: string,
) => { onmessage: ((event: { data: string }) => void) | null };

/** Draw.io の画面の中で動く。文字列にして渡すので、外にあるものは使えない。 */
function plugin({ marks, picked, page }: ScreenConfig): void {
  Draw.loadPlugin((ui) => {
    const { graph } = ui.editor;
    let wanted: Marks = [];
    let shown: { destroy(): void }[] = [];
    let isWaiting = false;
    const pageNow = () => Math.max(0, (ui.pages ?? []).indexOf(ui.currentPage));

    let told = -1;
    const tellPage = () => {
      const now = pageNow();
      if (now === told) return;
      told = now;
      fetch(page, { method: 'POST', body: JSON.stringify(now) }).catch(() => {
        told = -1;
      });
    };

    const draw = () => {
      isWaiting = false;
      tellPage();
      for (const mark of shown) mark.destroy();
      shown = [];
      for (const id of wanted.find((m) => m.page === pageNow())?.ids ?? []) {
        // 隠れているものと、もうないものには、状態がない
        const state = graph.view.getState(graph.model.getCell(id));
        if (!state) continue;
        const mark = new mxCellHighlight(graph, '#ff8800', 4);
        mark.highlight(state);
        shown.push(mark);
      }
    };
    // 図やページが変わったら、描き終わるのを待って付け直す
    const drawLater = () => {
      if (isWaiting) return;
      isWaiting = true;
      setTimeout(draw, 0);
    };
    graph.model.addListener(mxEvent.CHANGE, drawLater);
    ui.editor.addListener('pageSelected', drawLater);
    new EventSource(marks).onmessage = ({ data }) => {
      wanted = JSON.parse(data);
      drawLater();
    };

    graph.getSelectionModel().addListener(mxEvent.CHANGE, () => {
      // テキストの変更を取り込んだときにも変わるので、人がこの画面で選んだときだけ伝える
      if (!document.hasFocus()) return;
      const body = JSON.stringify({
        page: pageNow(),
        ids: graph.getSelectionCells().map((c) => c.id),
      });
      fetch(picked, { method: 'POST', body }).catch(() => {});
    });
  });
}

/** Draw.io Integration に渡すプログラム。 */
export const pluginCode = (config: ScreenConfig) =>
  // ページの <script> の中に置かれるので、< を残さない
  `(${plugin})(${JSON.stringify(config).replace(/</g, '\\u003c')});`;
