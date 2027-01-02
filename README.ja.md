# drawml – Draw.io の図をテキストで編集

[English](README.md) | 日本語

[![CI](https://github.com/aztechaz357/drawml/actions/workflows/ci.yml/badge.svg)](https://github.com/aztechaz357/drawml/actions/workflows/ci.yml)

Draw.io の図（`.drawio`・`.drawio.svg`・`.drawio.png`）の**構造とラベルだけ**を、軽いテキスト（`.drawml`）で読み書きする VS Code 拡張機能です。
テキストを保存すれば図に、図を保存すればテキストに、**変えたところだけ**が入ります。
Draw.io で整えた座標・色・線の曲がりも、テキストに書いたコメントや並び順も、そのまま残ります。

![テキストを保存すると図に図形が増え、図で名前を変えるとテキストが変わる](docs/images/demo.gif)

```text
client [Web Browser]

group backend [Backend Cluster] {
  api  [API Gateway]   @rounded
  auth [認証サービス]  @hexagon
  db   [PostgreSQL]    @cylinder
}

client -> api  : HTTPS
api    -> auth : JWT 検証
api    --> db  : SQL クエリ
```

[examples/web-service.ja.drawml](examples/web-service.ja.drawml) から作った図:

![作られた図](docs/images/web-service.ja.png)

## 入れ方

VS Code の拡張機能の画面で `drawml` を検索するか、[Marketplace](https://marketplace.visualstudio.com/items?itemName=aztechaz357.drawml) またはコマンドから入れます。

```sh
code --install-extension aztechaz357.drawml
```

図を VS Code の中で見るには、[Draw.io Integration](https://marketplace.visualstudio.com/items?itemName=hediet.vscode-drawio) も入れてください。

## 使い方

**新しく書く**: `foo.drawml` を作って保存すると、同じフォルダに `foo.drawio` ができます。
Draw.io で図を編集して保存すると、`foo.drawml` に入ります。

右上の「図を横に開く」で並べて見られます。図がまだなければ、そのとき作ります（図の表示には [Draw.io Integration](https://marketplace.visualstudio.com/items?itemName=hediet.vscode-drawio) が必要です）。

**選んだところを両方で見る**: 並べて開いていると、テキストのカーソルがある行の図形や矢印が、図でオレンジ色に縁取られます。図で選ぶと、テキストの行に色が付き、画面の外ならそこまで動きます。切るときは、VS Code の設定で `drawml.linkSelection` を外します。

**下の図形をよける**: クラスや表に行を足して保存し、下の図形に重なるときは、その図形だけを下にずらします。通知の「元に戻す」で、位置だけを戻せます。いつも動かしたくないときは、VS Code の設定で `drawml.makeRoom` を外します。

**矢印を引き直す**: 図形を動かして、矢印が図形の上を通るようになったら、右上の「…」かコマンドパレットから「図形の上を通る矢印を引き直す」を実行します。上を通っている矢印だけが、避けて通るように変わります。通知の「元に戻す」で戻せます。

**ページを並べ直す**: 書き足して配置が崩れたら、右上の「…」かコマンドパレットから「ページの図形を並べ直す」を実行します。開いているページの図形が、新しく作ったときと同じ規則で並び、矢印も引き直されます。Draw.io で決めた位置は変わりますが、大きさ・色・ラベルは変わりません（グループは中身に合わせた大きさになります）。通知の「元に戻す」で戻せます。動かしたくない図形は、Draw.io で鍵をかけておきます。

**今ある図から始める**: エクスプローラーで `.drawio` を右クリックし、「図からテキスト（.drawml）を作る」を選びます。
`sXNEu…-1` のような読みにくい id は、ラベルから作った id に付け替わります（`.drawio` 側も変わります）。文字のない図形も `cylinder []  @cylinder` のように出て、id には形の名前が付きます。

**README に貼った図を直す**: `foo.drawio.svg` と `foo.drawio.png` も、`.drawio` と同じようにテキストで直せます。保存すると、中の図のデータと、見える絵の両方が変わります。詳しくは[画像の図](#画像の図drawiosvgdrawiopng)を見てください。

**矢印を書く**: `web -> ` まで打つと、定義済みの id がラベル付きで候補に出ます。id でもラベルでも探せます。

**id の名前を変える**: id にカーソルを置いて F2 を押します。矢印やグループでの参照もまとめて変わり、保存しても図形の位置と見た目は残ります。

**目的の場所を探す**: エクスプローラーの「アウトライン」とパンくずに、ページ・グループ・図形が入れ子で出ます。選ぶと、定義した行に移ります。エディターで Ctrl+Shift+O（Mac は Cmd+Shift+O）を押すと、名前で絞り込めます。

**id が何かを確かめる**: 矢印やグループの中の id で F12 を押すと、定義した行に移ります。Ctrl（Mac は Cmd）を押しながら id にカーソルを重ねると、移らずに中身を見られます。Shift+F12 で、その id を使っている場所を一覧できます。

**テキストを整える**: Shift+Alt+F（Mac は Shift+Option+F）を押すか、右クリックの「ドキュメントのフォーマット」を選ぶと、字下げとラベルの桁がそろいます。`@形` と矢印の桁は、そろえて書いてあるところだけをそろえ直します。桁は空行までのまとまりごとにそろえるので、離れた行は変わりません。変わるのは空白だけで、図も変わりません。書き間違いのある行はそのまま残ります。保存のたびに整えるには、VS Code の設定で `editor.formatOnSave` を入れます。

**書き間違いを直す**: 形や関係の名前に近い候補があれば、波線の上で Ctrl+.（Mac は Cmd+.）を押すと、その名前に直せます。

**満たす要素や試験が抜けている要求を探す**: `.drawml` を開き、右上の「…」かコマンドパレットから「要求の一覧を開く」を実行します。保存前の変更も含めて、要求ごとに satisfy と verify の相手が横に並びます。

| ページ | 要求番号 | 要求名         | satisfy        | verify                     |
| ------ | -------- | -------------- | -------------- | -------------------------- |
| 駆動系 | REQ-001  | 回転数を保つ   | Motor モーター | T1 回転数試験、T2 負荷試験 |
| 駆動系 | REQ-002  | 過熱を検出する | Sensor 温度計  | なし                       |

この例では、REQ-002 を確かめる試験がまだ図にありません。要求番号か要求名を押すと、その要求を書いた行に移ります。線を足したら、もう一度実行すると一覧が新しくなります。

一覧に出るのは、図に直接書いた関係だけです。`T1 -verify-> R1` は R1 に出ますが、逆向きの `R1 -verify-> T1`、`trace` などのほかの関係、包含（`+--`）と、間にほかの要求をはさむ関係は出ません。「なし」は、図に線がないという意味です。

## コマンドラインから使う

VS Code がなくても、`drawml` コマンドで同じことができます。ほかのエディタやスクリプト、CI で使えます。Node.js 22 以上が要ります。

```sh
npm install -g https://github.com/aztechaz357/drawml/releases/latest/download/drawml-cli.tgz
```

| コマンド                         | すること                                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| `drawml extract foo.drawio`      | 図から `foo.drawml` を作る。もうあれば止まる。`--force` で作り直す（コメントは消える）             |
| `drawml apply foo.drawml`        | 図の変更をテキストに取り込んでから、テキストの変更を図に書く。図がなければ作る                     |
| `drawml watch [フォルダ]`        | どちらかが保存されるたびに、`apply` と同じことをする                                               |
| `drawml check [フォルダ]`        | 書き間違いと、図とテキストの違いを調べる。何も書き換えない                                         |
| `drawml requirements [フォルダ]` | SysML の要求ごとに、satisfy と verify の相手を表で出す。何も書き換えない                           |
| `drawml reroute foo.drawio`      | 図形の上を通る矢印だけを引き直す                                                                   |
| `drawml arrange foo.drawio`      | 1 つのページの図形を並べ直す。ページが 2 つ以上あれば `--page "全体"` のように選ぶ（番号でもよい） |
| `drawml undo foo.drawio`         | 最後の `reroute` か `arrange` を元に戻す                                                           |

- 書き間違いがあると、`foo.drawml:3:8: …` のように場所を出し、何も書き換えずに終了コード 1 で終わります
- `apply` と `watch` は、下の図形をよけます。動かしたくないときは `--no-make-room` を付けます
- `reroute`・`arrange`・`undo` には、`foo.drawio` の代わりに `foo.drawml` も書けます。結果は VS Code のコマンドと同じです。戻せるのは最後の 1 回だけで、その後に図を変えていれば戻しません
- 前回のテキストと、`undo` で戻す図は、利用者のフォルダに覚えます（Windows は `%LOCALAPPDATA%\drawml`、macOS は `~/Library/Application Support/drawml`、Linux は `~/.local/state/drawml`。環境変数 `DRAWML_STATE_DIR` で変えられます）
- クローンした直後など、前回のテキストが分からないときは、`apply` はテキストに書いてある方を使い、図からは何も消しません。テキストで消した行を図からも消したいときは、**編集の前に**一度 `drawml apply` を実行してください
- VS Code の拡張機能を使っているフォルダでは、保存のたびに拡張機能がそろえるので、`watch` は要りません

図かテキストの片方だけを直してコミットした間違いは、GitHub Actions で見つけられます。

```yaml
- uses: actions/setup-node@v4
  with: { node-version: 24 }
- run: npm install -g https://github.com/aztechaz357/drawml/releases/latest/download/drawml-cli.tgz
- run: drawml check docs
```

違いがあれば、`docs/foo.drawml:3: 「web」のラベルが違います: テキスト「Web」、図「Site」` のように出し、終了コード 1 で終わります。比べるのは構造・ラベル・塗りの色・折りたたみだけで、位置・線の色・コメント・空白・書く順の違いは数えません。見出しのないテキストは、図の最初のページだけと比べます。

直すときは、変更したパソコンで `drawml apply` を実行します。前回のテキストを覚えているので、どちらにした変更も残ります。覚えていないパソコンではテキストの方が使われ、図だけにした変更は消えます。図の方が正しいときは、表示された行のテキストを直してください。

### 試験のない要求を CI で見つける

`drawml requirements` は、VS Code の「要求の一覧を開く」と同じ中身を、Markdown の表で出します。`--require verify` を付けると、`verify` の相手がない要求があるときに、終了コード 1 で終わります。

```yaml
- run: drawml requirements --require verify docs >> "$GITHUB_STEP_SUMMARY"
```

表はジョブの概要に載り、ログには `docs/spec.drawml:6: 「REQ-002 過熱を検出する」に verify の相手がありません` のように、足りないものが出ます。

- `satisfy` の抜けを探すなら `--require satisfy` を、両方なら 2 つとも書きます
- `.drawio` などの図と `.drawml` のどちらも読め、片方だけでも使えます。フォルダの中に同じ名前の図と `.drawml` があれば、`.drawml` だけを読みます。両方がそろっているかは `drawml check` で確かめてください
- 要求が 1 つもないときと、読めないファイルがあるときも、終了コード 1 で終わります。フォルダ名の書き間違いを見逃さないためです

## 画像の図（.drawio.svg・.drawio.png）

`.drawio.svg` と `.drawio.png` は、中に Draw.io の図を持つ画像です。README に貼ればそのまま表示され、Draw.io でも編集できます。

- テキストを作るだけなら、ほかに何も要りません。Draw.io で編集して保存したものも、テキストに入ります
- **テキストから書き換えるには、[Draw.io のデスクトップアプリ](https://github.com/jgraph/drawio-desktop/releases)が要ります**。絵をアプリに描かせるためで、保存のたびに数秒かかります。アプリがなければ、理由を出して何も書き換えません
- アプリはいつもの場所から探します。ほかの場所にあるときは、VS Code の設定 `drawml.drawioPath` か、コマンドの環境変数 `DRAWML_DRAWIO` に実行ファイルの場所を書きます
- 絵になるのは最初のページです。書き出したときに付けた余白と拡大率は、描き直すと元に戻ります。背景の透明さは残ります
- 図が入っていない、ふつうの SVG や PNG は使えません。Draw.io で「ダイアグラムのコピーを含める」を選んで書き出してください
- 同じ名前の図がいくつもあれば、`.drawio`・`.dio`・`.drawio.svg`・`.drawio.png` の順に、最初にあるものだけとそろえます。`foo.drawio` があれば、`foo.drawio.svg` は変わりません
- VS Code の Draw.io の画面で PNG を開いているときは、書いた後に開き直します。画面に保存前の変更があれば書かずに待ち、図を保存したときに両方の変更を合わせます

## 書き方

| 書くもの         | 書き方                                                                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| ノード           | `id [ラベル]`、形を付けるなら `id [ラベル] @cylinder`                                                                             |
| グループ         | `group id [ラベル] { … }`（入れ子にできる）。UML のパッケージにするなら `group id [ラベル] @package { … }`                        |
| 矢印             | `a -> b : ラベル`。`<-`・`<->`・`--`（矢じりなし）。ダッシュを 1 本足すと点線（`-->`・`<--`・`<-->`・`---`）                      |
| インターフェース | `a -(o- b : ラベル`。`a` が要求（半円）、`b` が提供（丸）。逆向きは `a -o)- b`                                                    |
| ER 図の多重度    | `a 1--0..* b`。[ER 図の多重度](https://aztechaz357.github.io/drawml/ja/syntax.html#er-図の多重度)を参照                           |
| 端のラベル       | `a "1" -> "0..*" b : ラベル`。[矢印の端のラベル](https://aztechaz357.github.io/drawml/ja/syntax.html#矢印の端のラベル)を参照      |
| つながらない端   | `a -> ?`。[つながっていない矢印](https://aztechaz357.github.io/drawml/ja/syntax.html#つながっていない矢印)を参照                  |
| 色               | `id [ラベル] @cylinder @fill(red)`。[色](https://aztechaz357.github.io/drawml/ja/syntax.html#色)を参照                            |
| DFD の図形       | `id [ラベル] @dfd.store` など。[データフロー図](https://aztechaz357.github.io/drawml/ja/syntax.html#データフロー図dfd)を参照      |
| 電気記号         | `id [ラベル] @electrical.resistor` など。[電気記号](https://aztechaz357.github.io/drawml/ja/syntax.html#電気記号)を参照           |
| 折りたたみ       | `id [ラベル] @rounded @collapsed`。[折りたたみ](https://aztechaz357.github.io/drawml/ja/syntax.html#折りたたみ)を参照             |
| SysML の要求     | `id [名前] @requirement { … }`。[SysML の要求図](https://aztechaz357.github.io/drawml/ja/syntax.html#sysml-の要求図)を参照        |
| UML のクラス     | `id [名前] @class { … }`。[UML のクラス](https://aztechaz357.github.io/drawml/ja/syntax.html#uml-のクラス)を参照                  |
| ER 図の表        | `id [名前] @table { … }`。[ER 図の表](https://aztechaz357.github.io/drawml/ja/syntax.html#er-図の表)を参照                        |
| 矢印がつながる列 | `orders.user_id 0..*--1 users.id`。[矢印がつながる列](https://aztechaz357.github.io/drawml/ja/syntax.html#矢印がつながる列)を参照 |
| 見本と同じ図形   | `id [ラベル] @like(見本の id)`。[見本と同じ図形](https://aztechaz357.github.io/drawml/ja/syntax.html#見本と同じ図形)を参照        |
| ページ           | `=== 名前` の見出し。[複数ページ](https://aztechaz357.github.io/drawml/ja/syntax.html#複数ページ)を参照                           |
| 改行             | `\n`                                                                                                                              |
| `\` そのもの     | `\\`。例: `C:\\new`                                                                                                               |
| コメント         | 行頭の `#`                                                                                                                        |

例を付けた詳しい説明は[文法](https://aztechaz357.github.io/drawml/ja/syntax.html)のページに、`@` の後ろに書ける名前は[形の一覧](https://aztechaz357.github.io/drawml/ja/shapes.html)にあります。

### ほかの図形（UML など）

Draw.io にはもっと多くの図形がありますが、**知らない図形はそのまま残します**。形・色・大きさは変わらず、ラベルと矢印はテキストで編集できます。テキストでは `@形` が付かないだけです。

同じ図形を増やすときは、Draw.io で 1 つ描き、`r2 [R2] @like(r1)` のように[見本にします](https://aztechaz357.github.io/drawml/ja/syntax.html#見本と同じ図形)。

| 図                                         | テキストでの編集 | どうなるか                                                                                                                                                                                                                                       |
| ------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| システム構成図・フロー図・DFD              | 向いている       |                                                                                                                                                                                                                                                  |
| AWS・Azure                                 | 向いている       | VPC などの枠は残りますが、テキストで足したグループはふつうの枠になります                                                                                                                                                                         |
| 状態遷移図・コンポーネント図・パッケージ図 | 向いている       | 開始点と終了点は `@start` と `@end`、ほかは `@component` と `@package` で書けます。中に図形を入れたパッケージは `group … @package { … }` です。中に図形を入れたコンポーネントは、ふつうのグループとして出ます                                    |
| SysML の要求図                             | 向いている       | [書き方](https://aztechaz357.github.io/drawml/ja/syntax.html#sysml-の要求図)。関係を注記で示す形（callout）は、ふつうの図形として出ます                                                                                                          |
| 電気回路図                                 | 一部だけ         | 部品は[名前](https://aztechaz357.github.io/drawml/ja/syntax.html#電気記号)で書けます。つながりは出ますが、線が部品のどの端子につながるかは出ません                                                                                               |
| クラス図                                   | 向いている       | [クラス](https://aztechaz357.github.io/drawml/ja/syntax.html#uml-のクラス)と[関係](https://aztechaz357.github.io/drawml/ja/syntax.html#uml-のクラスの関係)の書き方。1 つの図形の中を線で区切ったクラスは、下の「中を区切ったブロック」と同じです |
| ER 図（表の形）                            | 向いている       | [表](https://aztechaz357.github.io/drawml/ja/syntax.html#er-図の表)と[多重度](https://aztechaz357.github.io/drawml/ja/syntax.html#er-図の多重度)の書き方。型や説明の欄を分けた表も書けます                                                       |
| 中を区切ったブロック（SysML・UML）         | 一部だけ         | ラベルの中の線で区切った図形も、文字を変えられます。線をまたいで書き換えると線が消え、消えたときは知らせます                                                                                                                                     |
| シーケンス図                               | 向いていない     | ライフラインと、メッセージの行が出ます。図形につながっていない端は `?` になり、上下の順はテキストからは分かりません                                                                                                                              |

## Draw.io Integration との違い

役割が違い、並べて使えます。

- **[Draw.io Integration](https://marketplace.visualstudio.com/items?itemName=hediet.vscode-drawio)** は、Draw.io の編集画面を VS Code の中で開きます。同期する「テキスト」は `.drawio` ファイルそのもので、座標やスタイルの詰まった XML です
- **drawml** は、人が読み書きできる短いテキスト版の図を加えます

Code Link は、`#MyClass` というラベルの図形から `MyClass` のソースコードへ飛ぶ機能です。drawml はこのラベルをそのまま残すので、`foo [#MyClass]` と書けば、その図形もテキストで作れます。

## 図を壊さないしくみ

テキスト・図に加えて「前回反映したテキスト」を比べ、人がテキストで変えたところだけを見分けます。

- Draw.io だけで足した図形や変えたラベルは、テキストを保存しても消えません
- 消えるのは、自分で消したものだけです
- 両方で同じところを変えたときは、テキスト側を使い、そのことを知らせます
- 書きかけ（保存前）のテキストには、取り込むだけで、勝手に保存しません

詳しくは[文書サイト](https://aztechaz357.github.io/drawml/ja/index.html)にあります（要求仕様書・アーキテクチャ設計書・テスト仕様書・トレーサビリティマトリクス・カバレッジ）。

## 今の制限

- テキストで指定できる形は、[形の一覧](https://aztechaz357.github.io/drawml/ja/shapes.html)にあるもの（基本の形、DFD、SysML の要求図、UML のクラス、ER 図の表、AWS・Azure のアイコン、電気記号）だけです。ほかの形は、Draw.io で 1 つ描いてから `@like` で増やします。[ほかの図形](#ほかの図形uml-など)を見てください
- 図形を動かしても、矢印は自動では引き直しません。コマンド「図形の上を通る矢印を引き直す」を使ってください。曲線は引き直せません
- ラベルの一部だけに付けた太字や色は、変えていないところに残ります。装飾の違うところをまたいで書き換えると、そこの装飾は消え、消えたことを知らせます
- クラスや表の行を消しても、下にずらした図形は上に戻りません。Draw.io で動かすか、ページを並べ直してください
- ページを並べ直すと、矢印の折れ点と、つなぐ位置の固定は付け直されます。片方の端がどこにもつながっていない線は動きません
- テキストと図の選択の連動は、手元のパソコンだけで使う想定です。リモート接続（SSH・WSL など）と、Draw.io Integration をオンライン版の画面で使う設定では、連動しないことがあります
- id を F2（シンボルの名前変更）で変えれば、続けてラベルや所属するグループを変えても、図形の位置と見た目が残ります。途中の保存は要りません。id を手で書き換えたときに図形が残るのは、ラベルと所属するグループが同じときだけです。両方変えるときは、間に 1 回保存してください

## 表示の言語

VS Code が日本語なら日本語、それ以外なら英語で表示します。

## 開発

Node.js 24 と [just](https://just.systems) が要ります。

```sh
npm ci
just all           # 整形・型検査・テスト・vsix
just test-vscode   # 本物の VS Code で確かめる
just package-cli   # drawml コマンドを drawml-cli.tgz にまとめる
just install       # vsix を手元の VS Code に入れる
just site          # 文書サイトを _site に作る
just demo          # GIF を撮り直す（ffmpeg と Draw.io Integration が要る）
node scripts/icons.ts <drawio の webapp フォルダ>   # アイコンの一覧を Draw.io から作り直す
```

イシュー駆動 + TDD で進めます。仕様は [spec](spec/README.md)（USDM）にあり、実装やテストのない仕様があると CI が失敗します。

新しい版を出すときは、`package.json`・`package-lock.json`・`CHANGELOG.md` の版を PR で上げます。マージしたら、`main` でタグを付けて push します。GitHub Actions がテストし、Marketplace に公開して、GitHub Releases に残します。

```sh
git tag v1.2.3
git push origin v1.2.3
```

公開用の鍵は保存しません。鍵の管理と、困ったときの復帰の手順は、[鍵の管理と復帰](docs/operations/keys.ja.md)にあります。

## ライセンス

[MIT](LICENSE)
