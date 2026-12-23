# drawml

[English](README.md) | 日本語

[![CI](https://github.com/aztechaz357/drawml/actions/workflows/ci.yml/badge.svg)](https://github.com/aztechaz357/drawml/actions/workflows/ci.yml)

Draw.io の図（`.drawio`）の**構造とラベルだけ**を、軽いテキスト（`.drawml`）で読み書きする VS Code 拡張機能です。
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
api   --> db   : SQL クエリ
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

右上の「図を横に開く」で並べて見られます（図の表示には [Draw.io Integration](https://marketplace.visualstudio.com/items?itemName=hediet.vscode-drawio) が必要です）。

**今ある図から始める**: エクスプローラーで `.drawio` を右クリックし、「図からテキスト（.drawml）を作る」を選びます。
`sXNEu…-1` のような読みにくい id は、ラベルから作った id に付け替わります（`.drawio` 側も変わります）。

**矢印を書く**: `web -> ` まで打つと、定義済みの id がラベル付きで候補に出ます。id でもラベルでも探せます。

**id の名前を変える**: id にカーソルを置いて F2 を押します。矢印やグループでの参照もまとめて変わり、保存しても図形の位置と見た目は残ります。

**目的の場所を探す**: エクスプローラーの「アウトライン」とパンくずに、ページ・グループ・図形が入れ子で出ます。選ぶと、定義した行に移ります。エディターで Ctrl+Shift+O（Mac は Cmd+Shift+O）を押すと、名前で絞り込めます。

**id が何かを確かめる**: 矢印やグループの中の id で F12 を押すと、定義した行に移ります。Ctrl（Mac は Cmd）を押しながら id にカーソルを重ねると、移らずに中身を見られます。Shift+F12 で、その id を使っている場所を一覧できます。

**書き間違いを直す**: 形や関係の名前に近い候補があれば、波線の上で Ctrl+.（Mac は Cmd+.）を押すと、その名前に直せます。

## 書き方

| 書くもの         | 書き方                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| ノード           | `id [ラベル]`、形を付けるなら `id [ラベル] @cylinder`                                                        |
| グループ         | `group id [ラベル] { … }`（入れ子にできる）                                                                  |
| 矢印             | `a -> b : ラベル`。`<-`・`<->`・`--`（矢じりなし）。ダッシュを 1 本足すと点線（`-->`・`<--`・`<-->`・`---`） |
| インターフェース | `a -(o- b : ラベル`。`a` が要求（半円）、`b` が提供（丸）。逆向きは `a -o)- b`                               |
| SysML の要求     | `id [名前] @requirement { … }`。[SysML の要求図](#sysml-の要求図)を参照                                      |
| UML のクラス     | `id [名前] @class { … }`。[UML のクラス](#uml-のクラス)を参照                                                |
| ページ           | `=== 名前` の見出し。[複数ページ](#複数ページ)を参照                                                         |
| 改行             | `\n`                                                                                                         |
| コメント         | 行頭の `#`                                                                                                   |

形: `rect` `rounded` `ellipse` `diamond` `hexagon` `cylinder` `cloud` `actor` `document` `note` `text`

### 複数ページ

ページごとに、`=== 名前` の見出しを付けます。

```text
=== 全体構成
web [Web]
api [API]

web -> api

=== API の中身
api   [API サーバー]
cache [キャッシュ]  @cylinder

api -> cache
```

- id はページごとに独立しているので、同じ id を別のページで使えます。ページをまたぐ矢印は書けません
- 見出しを足すとページができ、書き換えると名前が変わり、中身ごと消すとページが消えます。テキストに出ていない図形や線があるページは、消さずに知らせます
- 見出しを中身ごと並べ替えると、図のページの順も変わります。図で並べ替えると、テキストの順も変わります。空行の後、見出しのすぐ上に書いたコメントは、そのページと一緒に動きます
- 見出しのないテキストは、最初のページだけを扱います。ほかのページも扱うには、先頭に `=== 最初のページの名前` を足して保存します

### AWS と Azure のアイコン

`@aws.` か `@azure.` に続けて、サービスの名前を書きます。約 1,000 種類あります。VS Code では `@` を打つと探せます。[一覧](https://aztechaz357.github.io/drawml/ja/shapes.html)もあります。

```text
group vpc [VPC] {
  fn [注文処理] @aws.lambda
  db [注文]     @aws.dynamodb
}

fn -> db
```

絵を描くのは Draw.io です。drawml は、その名前を図に書き込むだけです。そのため、古い Draw.io では、新しいアイコンが色だけの四角になることがあります。

### SysML の要求図

要求は、中に `id:` と `text:` を 1 行ずつ書きます。`R1` は矢印で使う名前、`id:` は図に出る要求の番号です。改行は `\n` と書きます。

```text
R1 [回転数を保つ] @requirement {
  id: REQ-001
  text: 定格負荷で 3000 rpm を保つ
}
T1    [回転数試験] @testCase
Motor [モーター]   @block

Motor -satisfy-> R1
T1    -verify->  R1
```

| 関係           | 書き方                                                                 |
| -------------- | ---------------------------------------------------------------------- |
| 種類のある関係 | `a -satisfy-> b`。ほかに `verify` `deriveReqt` `refine` `trace` `copy` |
| 包含           | `親 +-- 子`（親の側に ⊕ が付く）                                       |

種類のある関係には、ラベルを付けられません。ラベルで書いた `a --> b : <<satisfy>>` も、同じ関係として扱います。

Draw.io の SysML パレットから置いた要求とテストケースも、この形で読みます。図で部品を足したり消したりして形が崩れたものは、部品を並べたグループとして出ます。

### UML のクラス

属性と操作を 1 行ずつ書きます。`--` だけの行は区切り線です。

```text
Dog [Dog] @class {
  + name: String
  # age: int
  --
  + bark(): void
}
Animal [<<interface>>\nAnimal] @class
```

`{` と `}` の間は、すべてクラスの行です。`#` で始まる行も、コメントではなく protected の属性や操作になります。行がなければ `{ }` は要りません。

行を足す・消す・並べ替えると、図の行も同じように変わり、クラスの位置は動きません。Draw.io の UML パレットから置いたクラスも、この形で読みます。ほかの図形が混ざったものは、部品を並べたグループとして出ます。

### UML のクラスの関係

左から右へ読みます。`Dog -inherit-> Animal` は「Dog は Animal を継承する」です。

```text
Animal [Animal] @class
Dog    [Dog]    @class
Tail   [Tail]   @class

Dog -inherit-> Animal
Dog -compose-> Tail   : 1
```

| 関係           | 書き方                               | 図での形             |
| -------------- | ------------------------------------ | -------------------- |
| 継承           | `子 -inherit-> 親`                   | 親の側に白い三角     |
| 実現           | `クラス -realize-> インターフェース` | 点線と白い三角       |
| 集約           | `全体 -aggregate-> 部分`             | 全体の側に白いひし形 |
| コンポジション | `全体 -compose-> 部分`               | 全体の側に黒いひし形 |

`部分 <-compose- 全体` のように、逆向きにも書けます。Draw.io のパレットから置いた線は、引いた向きのまま、この形で読みます。

### ほかの図形（UML・電気など）

Draw.io にはもっと多くの図形がありますが、**知らない図形はそのまま残します**。形・色・大きさは変わらず、ラベルと矢印はテキストで編集できます。テキストでは `@形` が付かないだけです。

こうした図形を、テキストから新しく作ることはまだできません。Draw.io で描いてから、ラベルと矢印をテキストで編集してください。

| 図                                         | テキストでの編集 | どうなるか                                                                                                                                 |
| ------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| システム構成図・フロー図・DFD              | 向いている       |                                                                                                                                            |
| AWS・Azure                                 | 向いている       | VPC などの枠は残りますが、テキストで足したグループはふつうの枠になります                                                                   |
| 状態遷移図・コンポーネント図・パッケージ図 | 向いている       | 開始点と終了点は、ラベルが空のノードとして出ます                                                                                           |
| SysML の要求図                             | 向いている       | [書き方](#sysml-の要求図)。関係を注記で示す形（callout）は、ふつうの図形として出ます                                                       |
| 電気回路図                                 | 一部だけ         | つながりは出ますが、線が部品のどの端子につながるかは出ません                                                                               |
| クラス図                                   | 向いている       | [クラス](#uml-のクラス)と[関係](#uml-のクラスの関係)の書き方。1 つの図形の中を線で区切ったクラスは、下の「中を区切ったブロック」と同じです |
| ER 図（表の形）                            | 一部だけ         | 名前は編集できますが、行ごとにグループになるためテキストが長くなります。多重度は出ません                                                   |
| 中を区切ったブロック（SysML・UML）         | 一部だけ         | ラベルの中の線で区切った図形は、そのラベルをテキストで変えると線が消えます。消えたときは知らせます                                         |
| シーケンス図                               | 向いていない     | ライフラインだけが出ます。図形につながっていないメッセージは、図には残りますがテキストには出ません                                         |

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

- テキストで指定できる形は、基本の 11 種類と、SysML の要求図の 3 種類、UML のクラス、AWS・Azure のアイコンだけです。[ほかの図形](#ほかの図形uml電気など)を見てください
- 矢印が図形を避けるのは、テキストで足したときとつなぎ替えたときだけです。後から図形を動かしても引き直しません
- クラスの行を足すと下に伸びますが、下にある図形は動かしません。重なったら Draw.io で動かしてください
- id を変えても図形が残るのは、ラベルと所属するグループが同じときだけです。両方変えるときは、間に 1 回保存してください

## 表示の言語

VS Code が日本語なら日本語、それ以外なら英語で表示します。

## 開発

Node.js 24 と [just](https://just.systems) が要ります。

```sh
npm ci
just all           # 整形・型検査・テスト・vsix
just test-vscode   # 本物の VS Code で確かめる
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

## ライセンス

[MIT](LICENSE)
