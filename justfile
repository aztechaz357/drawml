#   just all      CI と同じ検査（整形・静的解析 → 型検査 → テスト + カバレッジ → vsix）
#   just install  作った vsix を手元の VS Code に入れる
set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-Command"]

default:
    @just --list

all: check typecheck cov package

check:
    npm run check

typecheck:
    npm run typecheck

cov:
    npm run cov

# 本物の VS Code を起動して拡張機能を確かめる
test-vscode:
    npm run test:vscode

package:
    npm run package

# VS Code なしで使うコマンドを drawml-cli.tgz にまとめる
package-cli:
    npm run package:cli

install: package
    code --install-extension drawml.vsix --force

# 文書サイトを _site に作る（VS Code のテスト結果は、先に just test-vscode をしていれば載る）
site:
    npm run site:test
    npm run site

# 使い方の GIF を撮り直す。DRAWIO_EXTENSION に Draw.io 拡張機能のフォルダを指定する
demo:
    npm run demo
