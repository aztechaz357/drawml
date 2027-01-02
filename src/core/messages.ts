/** 両方で変わったところ。 */
export type Part =
  | 'source'
  | 'target'
  | 'arrow'
  | 'label'
  | 'shape'
  | 'fill'
  | 'collapsed'
  | 'parent'
  | 'id'
  | 'text'
  | 'members'
  | 'columns'
  | 'sourceLabel'
  | 'targetLabel';

const PARTS_EN: Record<Part, string> = {
  source: 'source',
  target: 'target',
  arrow: 'arrow type',
  label: 'label',
  shape: 'shape',
  fill: 'fill color',
  collapsed: 'collapsed state',
  parent: 'group',
  id: 'requirement id',
  text: 'requirement text',
  members: 'attributes and operations',
  columns: 'columns',
  sourceLabel: 'label at the start',
  targetLabel: 'label at the end',
};
const PARTS_JA: Record<Part, string> = {
  source: '元',
  target: '先',
  arrow: '矢印の形',
  label: 'ラベル',
  shape: '形',
  fill: '塗りの色',
  collapsed: '折りたたみ',
  parent: '所属',
  id: '要求の id',
  text: '要求の本文',
  members: '属性と操作',
  columns: '列',
  sourceLabel: '始点のラベル',
  targetLabel: '終点のラベル',
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const en = {
  // 書き間違い
  requirementBody: 'Use @requirement { with one id and one text field, then close with }',
  rowsBody: (shape: string) => `Close @${shape} { with }`,
  tableDivider: 'A table has no dividing lines. Write one column per line',
  requirementField: 'Write each field once, as id: value or text: value',
  alreadyDefined: (id: string, line: number) => `"${id}" is already defined on line ${line}`,
  unmatchedBrace: 'No matching {',
  unknownShape: (shape: string, close: string | undefined) =>
    `Unknown shape "@${shape}"${close ? `. Did you mean ${close}?` : ''}`,
  unknownRelation: (kind: string, close: string | undefined, all: string) =>
    `Unknown relationship "-${kind}->". ${close ? `Did you mean -${close}->?` : `Use one of: ${all}`}`,
  unknownCount: (written: string, close: string | undefined, all: string) =>
    `Cannot read the multiplicity in "${written}". ${close ? `Did you mean ${close}?` : `Write one of these at each end: ${all}`}`,
  groupShape: (shape: string) =>
    `A group cannot be "@${shape}". Use @package, with @fill(color) and @collapsed after it`,
  collapsedMark: 'Collapsed in the diagram',
  unknownMark: (mark: string) =>
    `Cannot read "@${mark}". Only @fill(color) and then @collapsed can follow the shape`,
  markOrder: (right: string) => `Write the marks in this order: ${right}`,
  fillDetail: 'Fill color',
  fillForm: 'Write @fill(red) or @fill(#0f62fe), with the fill color',
  unknownColor: (color: string, close: string | undefined, all: string) =>
    `Unknown color "${color}". ${close ? `Did you mean ${close}?` : `Use ${all}, or a value such as #0f62fe`}`,
  notPaintable: (shape: string) =>
    `@${shape} cannot have a fill color: its color is part of the shape`,
  changeTo: (fix: string) => `Change to ${fix}`,
  relationLabel: 'A relationship such as -satisfy-> cannot have a label',
  looseJoint: 'Both ends of an interface connection (-(o-) must be attached to a shape',
  jointEndLabel: 'An interface connection (-(o-) cannot have labels at its ends',
  jointColumn: 'An interface connection (-(o-) cannot be attached to a column',
  notTable: (id: string) => `"${id}" is not a table. Only a @table has columns`,
  undefinedColumn: (column: string, table: string, close: string | undefined) =>
    `Table "${table}" has no column ${column}${close ? `. Did you mean ${close}?` : ''}`,
  badColumn: (name: string) => `"${name}" cannot be used as a column name`,
  outsidePage: 'Write this under a page heading (=== Name)',
  idOutsideGroup: 'A line with only an id must be inside a group',
  unreadableLine: 'Cannot understand this line',
  unclosedGroup: (id: string) => `Group "${id}" is not closed (missing })`,
  notAnId: 'Put the cursor on an id to rename it',
  badId: (id: string) =>
    `"${id}" cannot be used as an id. Use letters, digits, underscores and single hyphens`,
  idInUse: (id: string) => `"${id}" is already used`,
  undefinedId: (id: string) => `"${id}" is not defined`,
  likeDetail: 'Copy the look of another shape',
  likeForm: 'Write @like(id), with the id of the shape to copy',
  likeKind: (id: string) =>
    `"${id}" cannot be copied with @like: groups, requirements, classes and tables are not supported`,
  likeItself: (id: string) => `"${id}" would be a copy of itself`,
  groupInItself: (id: string) => `Group "${id}" cannot be inside itself`,
  alreadyInGroup: (id: string, group: string) => `"${id}" is already in group "${group}"`,

  // 図の読み込み
  notDrawio: 'Not a Draw.io diagram (no mxfile element)',
  noPage: 'The diagram has no pages',
  noLayer: 'The diagram has no layers',
  notXml: 'The file is not valid XML',
  noRoot: 'The diagram has no content (no root element)',
  cannotInflate: 'Cannot decompress the diagram',

  // 図のデータを持つ画像
  noFigureIn: (file: string) =>
    `${file} has no Draw.io diagram inside, only a picture. Export it from Draw.io again with "Include a copy of my diagram"`,
  needApp:
    'Updating an SVG or PNG diagram needs the Draw.io desktop app to redraw the picture, and it was not found. Nothing was written. Install it, or set where it is (setting drawml.drawioPath, or DRAWML_DRAWIO for the command)',
  noAppAt: (path: string) =>
    `There is no Draw.io app at ${path}. Nothing was written. Check the setting drawml.drawioPath, or DRAWML_DRAWIO for the command`,
  cannotDraw: (reason: string) =>
    `The Draw.io app could not redraw the picture, so nothing was written: ${reason}`,
  drawing: 'drawml: Redrawing the picture',
  unsavedPicture: (file: string) =>
    `${file} has unsaved changes in the Draw.io editor, so it was not updated. Save it, and both changes will be combined`,
  otherDiagram: (file: string, used: string) =>
    `The text would be synced with ${used}, not ${file}. Move or rename one of them first`,

  // テキスト → 図
  idOfEdge: (id: string) =>
    `"${id}" was not added: a connector in the diagram already uses this id`,
  cardConflict: (id: string) =>
    `Cannot safely update "${id}". Check the shape and its parts in the diagram`,
  idOfJoint: (id: string) =>
    `"${id}" was not added: the circle of an interface connection in the diagram already uses this id`,
  idOfLayer: (id: string) => `"${id}" was not added: a layer in the diagram already uses this id`,
  sampleMissing: (id: string, sample: string) =>
    `The look of "${id}" was not copied: "${sample}" is not a single shape in the diagram`,
  deletedInDiagram: (name: string) => `"${name}" was not updated: it was deleted in Draw.io`,
  endMissing: (name: string) =>
    `"${name}" was not added: a shape it connects is not in the diagram`,
  lostFormat: (name: string) =>
    `Formatting on part of the label of "${name}" (bold, color, etc.) was lost`,
  keptUnknown: (n: number) =>
    `The diagram has ${count(n, 'item')} not in the text. Kept, because the previous text is unknown`,

  // 図 → テキスト
  keptPage: (name: string) =>
    `Page "${name}" was removed from the text but changed in the diagram, so it was kept`,
  bothRenamed: (name: string) =>
    `The page was renamed in both the text and the diagram ("${name}"). The text was kept`,
  bothReordered:
    'The pages were reordered in both the text and the diagram. The order in the text was kept',
  pageHasMore: (name: string) =>
    `Page "${name}" was not deleted: it has items not shown in the text. Delete it in Draw.io`,
  cannotExpress: 'The changes in the diagram cannot be written as text, so they were not applied',
  keptChanged: (name: string) =>
    `"${name}" was deleted in the diagram but changed in the text, so it was kept`,
  keptUsed: (name: string) =>
    `"${name}" was deleted in the diagram but is still used in the text, so it was kept`,
  bothChanged: (name: string, part: Part) =>
    `The ${PARTS_EN[part]} of "${name}" changed in both the text and the diagram. Using the text`,

  // VS Code
  openTextFirst: 'Open a .drawml file first',
  noDiagramYet: 'There is no diagram yet. Save the .drawml file to create it',
  errorsNoDiagram:
    'The diagram cannot be created because the text has errors. Fix the underlined parts and save',
  cannotWrite: (file: string) => `Could not write to ${file}`,
  stillEditing: 'Could not sync because the files kept changing. Save again',
  changedOutside: (file: string) =>
    `${file} was changed outside VS Code. Nothing was written, to keep those changes. Reopen ${file}, then save again`,
  errorsNotApplied: 'The text has errors, so the diagram was not updated',
  errorsNotPulled: 'The text has errors, so changes in the diagram were not applied to it',
  updated: (file: string) => `Updated ${file}`,
  noChanges: 'No changes to the diagram',
  openDiagramFirst:
    'Open a .drawio, .drawio.svg or .drawio.png file, or right-click one in the Explorer',
  confirmRecreate: (file: string) =>
    `Recreate ${file} from the diagram? Comments in it will be lost.`,
  recreate: 'Recreate',
  openEitherFirst: 'Open a .drawml file or a diagram first',
  rerouted: (n: number) => `Rerouted ${count(n, 'arrow')} around shapes`,
  notRerouted: (n: number) =>
    `${count(n, 'arrow')} still ${n === 1 ? 'crosses' : 'cross'} a shape: there is no way around, or the line is curved or of a type that cannot be rerouted`,
  nothingToReroute: 'No arrows cross a shape',
  rearranged: 'Rearranged the shapes on the page',
  alreadyArranged: 'The shapes on the page are already arranged',
  whichPage: 'Page to rearrange',
  pushedDown: (n: number) => `Moved ${count(n, 'shape')} down to make room`,
  undo: 'Undo',
  cannotUndo: (file: string) => `Not undone, because ${file} has changed since then`,
  hiddenShapes: (n: number) =>
    `${count(n, 'item')} not shown in the text, such as lines attached to other lines, empty table cells or extra arrow labels`,
  errorsNoTrace: 'The requirements cannot be listed because the text has errors',
  noRequirements: 'There are no requirements (@requirement) in the text',
  requirementGone: (name: string) =>
    `"${name}" is no longer in the text. Run List Requirements again`,
  listTitle: 'Requirements',
  listFile: 'File',
  listPage: 'Page',
  listNumber: 'Requirement id',
  listName: 'Name',
  listNone: 'None',
  listNote:
    'Only relationships written directly in the diagram are listed. After editing the text, run the command again to update this list.',

  // コマンドライン
  usage: `Usage:
  drawml extract <file.drawio>...   Create text (.drawml) from diagrams
                                    (.drawio.svg and .drawio.png also work)
  drawml apply <file.drawml>...     Sync text and diagrams: bring in edits made in
                                    Draw.io, then write edits made in the text
  drawml watch [file or folder]...  Do the same each time a file is saved
                                    (current folder by default, Ctrl+C to stop)
  drawml check [file or folder]...  Report errors in text and differences from the
                                    diagrams, without writing anything
  drawml requirements [file or folder]...
                                    Print a Markdown table of what satisfies and
                                    verifies each SysML requirement in diagrams
                                    or text, without writing anything
  drawml reroute <file>...          Reroute only the arrows that cross a shape
  drawml arrange <file>...          Lay out the shapes of one page again, by the same
                                    rules as a new diagram
  drawml undo <file>...             Undo the last reroute or arrange
                                    (for these three, <file> is a .drawio, or the
                                    .drawml next to it)

Options:
  --force          extract: replace existing text. Comments in it are lost
  --no-make-room   apply, watch: do not move shapes below a class or table that grew
  --page <name>    arrange: the page to lay out, by name or number. Needed if the
                   diagram has two or more pages
  --require <kind> requirements: exit with 1 if a requirement has no satisfy or
                   verify. Repeat the option to require both
  -h, --help       Show this help
  -v, --version    Show the version`,
  unknownCommand: (name: string) => `Unknown command "${name}"`,
  noFiles: (command: string) => `Name the files, as in: drawml ${command} <file>`,
  wrongOption: (option: string, command: string) =>
    `${option} cannot be used with drawml ${command}`,
  wrongKind: (kind: string) => `--require takes satisfy or verify, not "${kind}"`,
  noRequirementsIn: (paths: string) => `There are no requirements (@requirement) in ${paths}`,
  noPartner: (name: string, kind: string) => `"${name}" has no ${kind}`,
  partnersMissing: (bad: number, all: number) =>
    `${bad} of ${count(all, 'requirement')} ${bad === 1 ? 'lacks' : 'lack'} a required relationship`,
  needEither: (file: string) =>
    `${file} is not a .drawio, .dio, .drawio.svg, .drawio.png or .drawml file`,
  choosePage: (wanted?: string) =>
    `${wanted === undefined ? 'There are two or more pages' : `"${wanted}" does not name one page`}. Choose one with --page, by name or number`,
  howToUndo: (file: string) => `To undo: drawml undo "${file}"`,
  undone: (file: string) => `Restored ${file}`,
  nothingToUndo: (file: string) => `There is no reroute or arrange to undo for ${file}`,
  needDiagram: (file: string) => `${file} is not a .drawio, .dio, .drawio.svg or .drawio.png file`,
  needText: (file: string) => `${file} is not a .drawml file`,
  notFound: (file: string) => `${file} does not exist`,
  textExists: (file: string) =>
    `${file} already exists. Use "drawml apply" to bring in the changes, or --force to replace it. Comments in it will be lost`,
  created: (file: string) => `Created ${file}`,
  upToDate: (file: string) => `${file} is up to date`,
  keepsChanging: (file: string) => `${file} kept changing, so it was not synced. Try again`,
  watching: (what: string) => `Watching ${what}. Press Ctrl+C to stop`,
  onlyInText: (name: string) => `Only in the text: ${name}`,
  onlyInDiagram: (name: string) => `Only in the diagram: ${name}`,
  different: (name: string, part: Part, text: string, diagram: string) =>
    `The ${PARTS_EN[part]} of "${name}" differs: text "${text}", diagram "${diagram}"`,
  pageOf: (name: string) => `page "${name}"`,
  differentPageName: (text: string, diagram: string) =>
    `The name of the page differs: text "${text}", diagram "${diagram}"`,
  differentPageOrder: 'The order of the pages differs',
  noDiagram: (file: string) => `There is no ${file}. Create it with "drawml apply"`,
  noTexts: (folder: string) => `There are no .drawml files in ${folder}`,
  allInStep: (n: number) =>
    `${count(n, 'text')} checked. ${n === 1 ? 'It matches its diagram' : 'All match their diagrams'}`,
  notInStep: (bad: number, n: number) =>
    `${bad} of ${count(n, 'text')} ${bad === 1 ? 'has' : 'have'} errors or ${bad === 1 ? 'does' : 'do'} not match the diagram`,
};

const ja: typeof en = {
  requirementBody: '@requirement { の中に id と text を一つずつ書き、} で閉じてください',
  rowsBody: (shape) => `@${shape} { を } で閉じてください`,
  tableDivider: '表に区切り線は書けません。1 行に 1 列を書いてください',
  requirementField: '「id: 値」「text: 値」を一行ずつ、重複せずに書いてください',
  alreadyDefined: (id, line) => `「${id}」は ${line} 行目で定義済みです`,
  unmatchedBrace: '対応する { がありません',
  unknownShape: (shape, close) =>
    `「@${shape}」という形はありません${close ? `。${close} のことですか？` : ''}`,
  unknownRelation: (kind, close, all) =>
    `「-${kind}->」という関係はありません。${close ? `「-${close}->」のことですか？` : `使える種類: ${all}`}`,
  unknownCount: (written, close, all) =>
    `「${written}」の多重度を読み取れません。${close ? `「${close}」のことですか？` : `端に書けるもの: ${all}`}`,
  groupShape: (shape) =>
    `グループに「@${shape}」は付けられません。使えるのは @package と、その後ろの @fill(色) と @collapsed だけです`,
  collapsedMark: '図で折りたたむ',
  unknownMark: (mark) =>
    `「@${mark}」は読み取れません。形の後ろに書けるのは、@fill(色) と @collapsed の順です`,
  markOrder: (right) => `${right} の順に書いてください`,
  fillDetail: '塗りの色',
  fillForm: '@fill(red) か @fill(#0f62fe) のように、塗りの色を書いてください',
  unknownColor: (color, close, all) =>
    `「${color}」という色はありません。${close ? `${close} のことですか？` : `使えるのは ${all} と、#0f62fe のような値です`}`,
  notPaintable: (shape) => `@${shape} は、色も形の一部なので、塗りの色を付けられません`,
  changeTo: (fix) => `${fix} に直す`,
  relationLabel: '「-satisfy->」などの関係には、ラベルを付けられません',
  looseJoint: '「-(o-」の接続は、両端を図形につないで書きます',
  jointEndLabel: '「-(o-」の接続には、端のラベルを付けられません',
  jointColumn: '「-(o-」の接続は、表の列にはつなげません',
  notTable: (id) => `「${id}」は表ではありません。列を書けるのは @table だけです`,
  undefinedColumn: (column, table, close) =>
    `表「${table}」に「${column}」という列はありません${close ? `。「${close}」のことですか？` : ''}`,
  badColumn: (name) => `「${name}」は列の名前に使えません`,
  outsidePage: 'ページの見出し（=== 名前）の下に書いてください',
  idOutsideGroup: 'id だけの行は、グループの中で使います',
  unreadableLine: '読み取れない行です',
  unclosedGroup: (id) => `グループ「${id}」が閉じられていません（} がありません）`,
  notAnId: '名前を変えるには、id の上にカーソルを置いてください',
  badId: (id) => `「${id}」は id に使えません。文字・数字・_ と、途中のハイフンが使えます`,
  idInUse: (id) => `「${id}」はすでに使われています`,
  undefinedId: (id) => `「${id}」は定義されていません`,
  likeDetail: 'ほかの図形と同じ見た目にする',
  likeForm: '@like(id) のように、見本にする図形の id を書いてください',
  likeKind: (id) =>
    `「${id}」は @like の見本にできません。グループ・要求・クラス・表には使えません`,
  likeItself: (id) => `「${id}」の見本をたどると、自分に戻ります`,
  groupInItself: (id) => `グループ「${id}」を、自分の中に入れています`,
  alreadyInGroup: (id, group) => `「${id}」はすでにグループ「${group}」に入っています`,

  notDrawio: 'Draw.io の図ではありません（mxfile がありません）',
  noPage: '図にページがありません',
  noLayer: '図にレイヤーがありません',
  notXml: 'XML として読めません',
  noRoot: '図の中身（root）がありません',
  cannotInflate: '圧縮された図を展開できません',

  noFigureIn: (file) =>
    `${file} は絵だけで、中に Draw.io の図がありません。Draw.io で「ダイアグラムのコピーを含める」を選んで、書き出し直してください`,
  needApp:
    'SVG や PNG の図を書き換えるには、絵を描き直すために Draw.io のデスクトップアプリが要りますが、見つかりません。何も書き換えていません。アプリを入れるか、場所を指定してください（設定 drawml.drawioPath、コマンドでは環境変数 DRAWML_DRAWIO）',
  noAppAt: (path) =>
    `${path} に Draw.io のアプリがありません。何も書き換えていません。設定 drawml.drawioPath（コマンドでは環境変数 DRAWML_DRAWIO）を確かめてください`,
  cannotDraw: (reason) =>
    `Draw.io のアプリで絵を描き直せなかったため、何も書き換えていません: ${reason}`,
  drawing: 'drawml: 絵を描き直しています',
  unsavedPicture: (file) =>
    `${file} は Draw.io の画面に保存前の変更があるため、書き換えていません。図を保存すると、両方の変更を合わせます`,
  otherDiagram: (file, used) =>
    `テキストは ${file} ではなく ${used} とそろいます。先に、どちらかを移すか名前を変えてください`,

  idOfEdge: (id) => `「${id}」は図の中で線の id に使われているため、反映しませんでした`,
  cardConflict: (id) =>
    `「${id}」を安全に反映できません。図の中の、この図形と部品を確認してください`,
  idOfJoint: (id) =>
    `「${id}」は図の中でインターフェースの丸の id に使われているため、反映しませんでした`,
  idOfLayer: (id) => `「${id}」は図の中でレイヤーの id に使われているため、反映しませんでした`,
  sampleMissing: (id, sample) =>
    `「${sample}」が図で 1 つの図形になっていないため、「${id}」の見た目を合わせられませんでした`,
  deletedInDiagram: (name) => `「${name}」は Draw.io 側で消されているため、反映しませんでした`,
  endMissing: (name) => `「${name}」は、つなぐ相手が図にないため、反映しませんでした`,
  lostFormat: (name) => `「${name}」のラベルの、一部だけの装飾（太字・色など）が消えました`,
  keptUnknown: (n) =>
    `テキストにないものが図に ${n} 個あります。前回の内容が分からないため、消さずに残しました`,

  keptPage: (name) => `ページ「${name}」はテキストで消されていますが、図で変えているため残します`,
  bothRenamed: (name) =>
    `ページの名前を、テキストと図（「${name}」）の両方で変えています。テキスト側を残しました`,
  bothReordered: 'ページを、テキストと図の両方で並べ替えています。テキスト側の順を残しました',
  pageHasMore: (name) =>
    `ページ「${name}」には、テキストに出ていないものがあるため、消しませんでした。Draw.io で消してください`,
  cannotExpress: '図の変更をテキストの書き方で表せないため、取り込みませんでした',
  keptChanged: (name) => `「${name}」は図で消されていますが、テキスト側で変えているため残します`,
  keptUsed: (name) => `「${name}」は図で消されていますが、テキスト側で使っているため残します`,
  bothChanged: (name, part) =>
    `「${name}」の${PARTS_JA[part]}はテキストと図の両方で変わったため、テキスト側を使います`,

  openTextFirst: '.drawml を開いてから実行してください',
  noDiagramYet: '図がまだありません。.drawml を保存すると作られます',
  errorsNoDiagram: '書き間違いがあるため、図を作れません。波線のところを直して保存してください',
  cannotWrite: (file) => `${file} に書き込めませんでした`,
  stillEditing: '編集が続いているため、そろえられませんでした。もう一度保存してください',
  changedOutside: (file) =>
    `${file} が VS Code の外で変わっています。変更を消さないように、書き込みを止めました。${file} を開き直してから、もう一度保存してください`,
  errorsNotApplied: '書き間違いがあるため、図に反映していません',
  errorsNotPulled: '書き間違いがあるため、図の変更を取り込んでいません',
  updated: (file) => `${file} を更新しました`,
  noChanges: '図に変更はありません',
  openDiagramFirst:
    '.drawio・.drawio.svg・.drawio.png を開くか、エクスプローラーで右クリックして実行してください',
  confirmRecreate: (file) => `${file} を図の内容で作り直しますか？ 書いたコメントは消えます。`,
  recreate: '作り直す',
  openEitherFirst: '.drawml か図を開いてから実行してください',
  rerouted: (n) => `矢印 ${n} 本を、図形を避けて引き直しました`,
  notRerouted: (n) =>
    `図形の上を通る矢印が ${n} 本残っています。避けて通れるところがないか、曲線など引き直せない種類の線です`,
  nothingToReroute: '図形の上を通っている矢印はありません',
  rearranged: 'ページの図形を並べ直しました',
  alreadyArranged: 'ページの図形は、もう並んでいます',
  whichPage: '並べ直すページ',
  pushedDown: (n) => `重ならないように、図形 ${n} 個を下にずらしました`,
  undo: '元に戻す',
  cannotUndo: (file) => `${file} がその後に変わっているため、元に戻しませんでした`,
  hiddenShapes: (n) =>
    `ほかの線につながる線、表の空のセル、書ききれない矢印のラベルなど ${n} 個は、テキストに出していません`,
  errorsNoTrace: '書き間違いがあるため、要求を一覧にできません',
  noRequirements: 'テキストに要求（@requirement）がありません',
  requirementGone: (name) =>
    `「${name}」はもうテキストにありません。「要求の一覧を開く」をもう一度実行してください`,
  listTitle: '要求の一覧',
  listFile: 'ファイル',
  listPage: 'ページ',
  listNumber: '要求番号',
  listName: '要求名',
  listNone: 'なし',
  listNote:
    '図に直接書いた関係だけを出しています。テキストを変えた後は、もう一度コマンドを実行すると新しくなります。',

  usage: `使い方:
  drawml extract <file.drawio>...     図からテキスト（.drawml）を作る
                                      （.drawio.svg・.drawio.png も使える）
  drawml apply <file.drawml>...       テキストと図をそろえる。Draw.io での変更を
                                      取り込んでから、テキストの変更を図に書く
  drawml watch [ファイルかフォルダ]...  保存するたびに、同じことをする
                                      （省くと今のフォルダ。Ctrl+C で終わる）
  drawml check [ファイルかフォルダ]...  書き間違いと、図とテキストの違いを調べる。
                                      何も書き換えない
  drawml requirements [ファイルかフォルダ]...
                                      SysML の要求ごとに satisfy と verify の相手を
                                      Markdown の表で出す。図でもテキストでもよい。
                                      何も書き換えない
  drawml reroute <ファイル>...        図形の上を通る矢印だけを引き直す
  drawml arrange <ファイル>...        1 つのページの図形を、新しく作ったときと同じ
                                      規則で並べ直す
  drawml undo <ファイル>...           最後の reroute か arrange を元に戻す
                                      （この 3 つには、.drawio か、同じ名前の
                                      .drawml を書く）

オプション:
  --force          extract: 今あるテキストを作り直す。コメントは消える
  --no-make-room   apply, watch: クラスや表が伸びても、下の図形をずらさない
  --page <名前>    arrange: 並べ直すページの名前か番号。ページが 2 つ以上あれば要る
  --require <種類> requirements: satisfy か verify の相手がない要求があれば 1 で
                   終わる。両方を求めるなら、2 回書く
  -h, --help       この説明を出す
  -v, --version    版を出す`,
  unknownCommand: (name) => `「${name}」というコマンドはありません`,
  noFiles: (command) => `ファイルを指定してください（例: drawml ${command} <ファイル>）`,
  wrongOption: (option, command) => `${option} は、drawml ${command} では使えません`,
  wrongKind: (kind) =>
    `--require には satisfy か verify を書いてください（「${kind}」は使えません）`,
  noRequirementsIn: (paths) => `${paths} に要求（@requirement）がありません`,
  noPartner: (name, kind) => `「${name}」に ${kind} の相手がありません`,
  partnersMissing: (bad, all) => `要求 ${all} 件のうち ${bad} 件に、必要な相手がありません`,
  needEither: (file) =>
    `${file} は .drawio・.dio・.drawio.svg・.drawio.png・.drawml のファイルではありません`,
  choosePage: (wanted) =>
    `${wanted === undefined ? 'ページが 2 つ以上あります' : `「${wanted}」ではページが 1 つに決まりません`}。--page に名前か番号を書いてください`,
  howToUndo: (file) => `元に戻すには: drawml undo "${file}"`,
  undone: (file) => `${file} を元に戻しました`,
  nothingToUndo: (file) => `${file} に、元に戻せる引き直しや並べ直しはありません`,
  needDiagram: (file) =>
    `${file} は、.drawio・.dio・.drawio.svg・.drawio.png のファイルではありません`,
  needText: (file) => `${file} は、.drawml のファイルではありません`,
  notFound: (file) => `${file} がありません`,
  textExists: (file) =>
    `${file} はもうあります。図の変更を取り込むなら drawml apply を、作り直すなら --force を使ってください（コメントは消えます）`,
  created: (file) => `${file} を作りました`,
  upToDate: (file) => `${file} に変更はありません`,
  keepsChanging: (file) =>
    `${file} が変わり続けているため、そろえられませんでした。もう一度実行してください`,
  watching: (what) => `${what} を見ています。Ctrl+C で終わります`,
  onlyInText: (name) => `テキストにだけあります: ${name}`,
  onlyInDiagram: (name) => `図にだけあります: ${name}`,
  different: (name, part, text, diagram) =>
    `「${name}」の${PARTS_JA[part]}が違います: テキスト「${text}」、図「${diagram}」`,
  pageOf: (name) => `ページ「${name}」`,
  differentPageName: (text, diagram) =>
    `ページの名前が違います: テキスト「${text}」、図「${diagram}」`,
  differentPageOrder: 'ページの順番が違います',
  noDiagram: (file) => `${file} がありません。drawml apply で作れます`,
  noTexts: (folder) => `${folder} に .drawml のファイルがありません`,
  allInStep: (n) => `${n} 件を調べました。図とテキストはそろっています`,
  notInStep: (bad, n) => `${n} 件のうち ${bad} 件に、書き間違いか、図との違いがあります`,
};

export const messages = { en, ja };

let current = en;

/** 表示の言語を決める。日本語（ja, ja-JP）以外は英語にする。 */
// @trace SPEC-VSC-007
export function useLanguage(locale: string): void {
  current = /^ja\b/i.test(locale) ? ja : en;
}

/** 今の言語の文言。 */
export function t(): typeof en {
  return current;
}
