# Managing and recovering keys

[日本語](keys.ja.md)

## Keys

Everyday development and releases store no keys.

| Key                    | Used for                                              | Kept in                                              | Expires                                          |
| ---------------------- | ----------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------ |
| Marketplace OIDC token | Publishing when a tag is pushed                       | Nowhere. GitHub Actions receives a new one each time | Within minutes                                   |
| `GITHUB_TOKEN`         | Creating the GitHub release                           | Nowhere. GitHub Actions creates a new one each time  | When the job ends                                |
| `gh` login             | Working with GitHub from your computer                | The credential store of the OS, managed by `gh`      | When revoked                                     |
| `VSCE_PAT`             | Only for publishing with a command from your computer | `.env` on your computer                              | On the date you choose, 2027-01-27 at the latest |

The global PATs used to publish to the Marketplace [retire on 2027-01-27](https://devblogs.microsoft.com/devops/retirement-of-global-personal-access-tokens-in-azure-devops/). After that, `VSCE_PAT` is no longer used, and the fallback is to upload the vsix on the web page.

## Adding a key

```mermaid
flowchart TD
  need[A key is needed] --> oidc{Is there a way that stores no key, such as OIDC?}
  oidc -- Yes --> use[Use it]
  oidc -- No --> issue[Issue a key with few permissions and a short life]
  issue --> env["Write it in .env (copy .env.example if there is none)"]
  env --> example[For a new kind of key, add only its name to .env.example]
  example --> work[Use it]
  work --> done{Still needed?}
  done -- Yes --> expire[Replace it before it expires]
  expire --> issue
  done -- No --> revoke[Revoke it where it was issued and remove it from .env]
```

- Values go only in `.env`, which is never in Git or the vsix.
- Never put `.env` in chats, issues or screenshots.
- Do not back up `.env`. If it is lost, issue new keys.

## When a key leaks

Revoke the key before cleaning the history. Once revoked, copies of it are useless.

```mermaid
flowchart TD
  leak[A key leaked, or may have] --> kind{Which key?}
  kind -- VSCE_PAT --> pat["Revoke it in User settings → Personal access tokens on dev.azure.com"]
  kind -- gh login --> gh["Revoke GitHub CLI in Settings → Applications on GitHub"]
  pat --> market[Check the Marketplace for versions you did not publish]
  gh --> repo[Check for commits, tags and settings you did not change]
  market --> abuse{Was it misused?}
  repo --> abuse
  abuse -- Yes --> fix[Secure the account and publish a new, fixed version]
  abuse -- No --> pushed{Is the key in a commit?}
  fix --> pushed
  pushed -- Not pushed yet --> amend[Rewrite the commit without the key]
  pushed -- Pushed --> remove[Remove the key in a pull request]
  pushed -- No --> again[Issue a new key if needed]
  amend --> again
  remove --> again
```

## When a key is lost or expired

```mermaid
flowchart TD
  lost[A key does not work] --> kind{Which key?}
  kind -- gh login --> login["gh auth login"]
  kind -- VSCE_PAT --> still{Do you need to publish with a command from your computer?}
  still -- No --> clear[Revoke the old PAT and remove it from .env]
  still -- Yes --> date{Before 2027-01-27?}
  date -- Yes --> renew[Revoke the old PAT, issue a new one and update .env]
  date -- No --> web[Upload the vsix on the web page]
  renew --> verify[Check it with the command below]
```

Issue the PAT for All accessible organizations, with only the Manage permission of Marketplace.

```sh
node --env-file=.env node_modules/@vscode/vsce/vsce verify-pat aztechaz357
```

## When GitHub Actions cannot publish

```mermaid
flowchart TD
  fail[The publish job of Release failed] --> rerun[Run the failed jobs again]
  rerun --> ok{Published?}
  ok -- Yes --> done[Done]
  ok -- No --> policy["Check Trusted Publishing on the Marketplace<br/>aztechaz357 / drawml / release.yml"]
  policy --> wrong{Is it wrong or missing?}
  wrong -- Yes --> register[Register it again]
  register --> rerun
  wrong -- No --> hurry{Urgent?}
  hurry -- No --> wait[Wait for the Marketplace to recover]
  wait --> rerun
  hurry -- Yes --> artifact[Download the vsix made by the build job of Release]
  artifact --> upload[Upload it on the Marketplace management page]
  upload --> later[After recovery, run the jobs again to create the GitHub release]
```

- Never upload a vsix built on your computer. Always use the one from the `build` job, which passed all checks.
- Both Trusted Publishing and the upload are on the [Marketplace management page](https://marketplace.visualstudio.com/manage).

```sh
gh run list --workflow release.yml
gh run download <run id> -n release
```
