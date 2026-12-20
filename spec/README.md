# spec — 要求仕様（USDM）

「要求 → 理由 → 仕様」の階層で、`usdm/*.yaml` に書く。形式は
[embedded-dx-starter](https://github.com/aztechaz357/embedded-dx-starter/tree/main/spec) に合わせている。

- 日本語の `text`・`reason`・`title` に、英語の `text_en`・`reason_en`・`title_en` を添える。テスト名の英語は `tests/titles.yaml` に書く
- 実装の関数やクラスの直前に `// @trace SPEC-XXX-001` を付ける。場所を 1 つに決められない仕様は `kind: constraint` とし、テストだけを求める
- すべてのテストの直前に `// @verifies SPEC-XXX-001` を付ける
- 実装やテストのない仕様、仕様のないテスト、存在しない仕様を指すタグ、英語の欠けは、`tests/static/traceability.test.ts` が失敗にする
- `just site` で、要求仕様書・テスト仕様書・トレーサビリティマトリクスなどのサイトを作る。`main` への push ごとに <https://aztechaz357.github.io/drawml/> に公開される
