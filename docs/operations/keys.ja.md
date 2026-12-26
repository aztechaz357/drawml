# 鍵の管理と復帰

[English](keys.md)

## 鍵の一覧

普段の開発と公開では、鍵を保存しません。

| 鍵                           | 使うとき                         | 置き場所                                        | 期限                                |
| ---------------------------- | -------------------------------- | ----------------------------------------------- | ----------------------------------- |
| Marketplace の OIDC トークン | タグを push して公開するとき     | どこにも置かない。GitHub Actions が毎回受け取る | 数分で切れる                        |
| `GITHUB_TOKEN`               | GitHub Releases に残すとき       | どこにも置かない。GitHub Actions が毎回作る     | ジョブが終わると切れる              |
| `gh` のログイン              | 手元から GitHub を操作するとき   | OS の資格情報マネージャー（`gh` が管理する）    | 取り消すまで                        |
| `VSCE_PAT`                   | 手元のコマンドで公開するときだけ | 手元の `.env`                                   | 自分で決めた日。遅くとも 2027-01-27 |

Marketplace への公開に使うグローバル PAT は、[2027-01-27 に廃止されます](https://devblogs.microsoft.com/devops/retirement-of-global-personal-access-tokens-in-azure-devops/)。その後は `VSCE_PAT` を使わず、公開できないときは画面から vsix を上げます。

## 鍵を置くとき

```mermaid
flowchart TD
  need[鍵が要る] --> oidc{OIDC など、鍵を保存しない方法があるか}
  oidc -- ある --> use[その方法を使う]
  oidc -- ない --> issue[権限を絞り、期限を短くして発行する]
  issue --> env[".env に書く（なければ .env.example を写す）"]
  env --> example[新しい種類の鍵なら、.env.example に名前だけ足す]
  example --> work[使う]
  work --> done{まだ使うか}
  done -- 使う --> expire[期限が切れる前に作り直す]
  expire --> issue
  done -- 使わない --> revoke[発行元で取り消し、.env から消す]
```

- 値は `.env` にだけ書きます。`.env` は Git にも vsix にも入りません。
- `.env` は、チャット、Issue、スクリーンショットに載せません。
- `.env` のバックアップは取りません。なくしたら作り直します。

## 鍵が漏れたとき

履歴から消すより先に、鍵を取り消します。取り消せば、コピーされていても使えません。

```mermaid
flowchart TD
  leak[漏れた、または漏れたかもしれない] --> kind{どの鍵か}
  kind -- VSCE_PAT --> pat["dev.azure.com の User settings → Personal access tokens で取り消す"]
  kind -- gh のログイン --> gh["GitHub の Settings → Applications で GitHub CLI を取り消す"]
  pat --> market[Marketplace に、覚えのない版がないか確かめる]
  gh --> repo[覚えのないコミット、タグ、設定の変更がないか確かめる]
  market --> abuse{悪用されたか}
  repo --> abuse
  abuse -- された --> fix[アカウントを守り、直した新しい版を公開する]
  abuse -- されていない --> pushed{鍵を含むコミットがあるか}
  fix --> pushed
  pushed -- push 前 --> amend[コミットを作り直して、鍵を消す]
  pushed -- push 済み --> remove[鍵を消すコミットを PR で入れる]
  pushed -- ない --> again[要るなら発行し直す]
  amend --> again
  remove --> again
```

## 鍵をなくした、期限が切れたとき

```mermaid
flowchart TD
  lost[鍵が使えない] --> kind{どの鍵か}
  kind -- gh のログイン --> login["gh auth login"]
  kind -- VSCE_PAT --> still{手元のコマンドで公開する必要があるか}
  still -- ない --> clear[古い PAT を取り消し、.env から消す]
  still -- ある --> date{2027-01-27 より前か}
  date -- 前 --> renew[古い PAT を取り消し、発行し直して .env を書き換える]
  date -- 以後 --> web[画面から vsix を上げる]
  renew --> verify[下のコマンドで確かめる]
```

PAT は、対象を All accessible organizations、権限を Marketplace の Manage だけにして発行します。

```sh
node --env-file=.env node_modules/@vscode/vsce/vsce verify-pat aztechaz357
```

## GitHub Actions から公開できないとき

```mermaid
flowchart TD
  fail[Release の publish が失敗した] --> rerun[失敗したジョブをやり直す]
  rerun --> ok{公開できたか}
  ok -- できた --> done[終わり]
  ok -- できない --> policy["Marketplace の Trusted Publishing の登録を確かめる<br/>aztechaz357 / drawml / release.yml"]
  policy --> wrong{登録が違うか、消えているか}
  wrong -- はい --> register[登録し直す]
  register --> rerun
  wrong -- いいえ --> hurry{急ぐか}
  hurry -- 急がない --> wait[Marketplace が直るのを待つ]
  wait --> rerun
  hurry -- 急ぐ --> artifact[Release の build が作った vsix を取ってくる]
  artifact --> upload[Marketplace の管理画面から上げる]
  upload --> later[直ってからジョブをやり直し、GitHub Releases に残す]
```

- 手元で作った vsix は上げません。必ず、検査を通った `build` の成果物を使います。
- 登録も、画面からの公開も、[Marketplace の管理画面](https://marketplace.visualstudio.com/manage)で行います。

```sh
gh run list --workflow release.yml
gh run download <run の id> -n release
```
