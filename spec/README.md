# spec — 要求仕様（USDM）

「要求 → 理由 → 仕様」の階層で、`usdm/*.yaml` に書く。形式は
[embedded-dx-starter](https://github.com/aztechaz357/embedded-dx-starter/tree/main/spec) に合わせている。

- テストには `// @verifies SPEC-XXX-001` を付ける
- `tests/static/traceability.test.ts` が、検証のない仕様と、存在しない仕様を指すタグを失敗にする
