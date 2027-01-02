# 開発のルール

## ブランチ

- 開発は feature ブランチを切って行う。`main` では直接変更しない。
- ブランチは最新の `origin/main` から切る。

## スキルとエージェント

[AgentBricks](https://github.com/aztechaz357/AgentBricks) の部品を使う。

- 部品を足すときは、スキル `new-skill`、`new-agent`、`new-desk` の手順に従う。1 回に足すのは 1 個。
- 部品の元は `.github/skills/` と `.github/agents/` にある。`.claude/skills/`、`.claude/agents/`、`docs/organization.md` は生成されるので、直接は編集しない。
- 部品を足したり変えたりしたら `python tools/sync.py` を実行し、`docs/journal.md` に 1 行残す。
- エージェントとして呼ばれたら、自分の定義に書かれたスキルだけを読む。ほかのスキルは開かない。
- 部品の成果物は日本語で書く。確かめていないことは「未確認」と書く。
