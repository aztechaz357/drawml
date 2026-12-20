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

## 書き方

| 書くもの | 書き方                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------ |
| ノード   | `id [ラベル]`、形を付けるなら `id [ラベル] @cylinder`                                                        |
| グループ | `group id [ラベル] { … }`（入れ子にできる）                                                                  |
| 矢印     | `a -> b : ラベル`。`<-`・`<->`・`--`（矢じりなし）。ダッシュを 1 本足すと点線（`-->`・`<--`・`<-->`・`---`） |
| 改行     | `\n`                                                                                                         |
| コメント | 行頭の `#`                                                                                                   |

形: `rect` `rounded` `ellipse` `diamond` `hexagon` `cylinder` `cloud` `actor` `document` `note` `text`

### ほかの図形（UML・電気など）

テキストで指定できる形は、上の 11 種類だけです。Draw.io にはもっと多くの図形がありますが、**知らない図形も壊しません**。形・色・大きさはそのまま残り、ラベルと矢印はテキストで編集できます。テキストでは `@形` が付かないだけです。

こうした図で、まだできないこと:

| 図           | どうなるか                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------- |
| 図形全般     | 抵抗や UML のコンポーネントなどを、テキストから新しく作ることはできません。新しいノードは 11 種類のどれかになります |
| クラス図     | 属性や操作の編集はできますが、テキストで足したものは行ではなく箱になります。継承もただの `->` と表示されます        |
| シーケンス図 | テキストに出るのはライフラインだけです。図形につながっていないメッセージは、図には残りますがテキストには出ません    |
| 電気回路図   | つながりは出ますが、線が部品のどの端子につながるかは出ません                                                        |

drawml が向いているのは、システム構成図やフロー図のような、箱と矢印の図です。上の図は Draw.io で描き、ラベルの編集にテキストを使ってください。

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

- テキストで指定できる形は 11 種類だけです。[ほかの図形](#ほかの図形uml電気など)を見てください
- 矢印が図形を避けるのは、テキストで足したときとつなぎ替えたときだけです。後から図形を動かしても引き直しません
- 複数ページの図は、最初のページだけを扱います
- id を書き換えると、別のノードになります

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
```

イシュー駆動 + TDD で進めます。仕様は [spec](spec/README.md)（USDM）にあり、実装やテストのない仕様があると CI が失敗します。

## ライセンス

[MIT](LICENSE)
