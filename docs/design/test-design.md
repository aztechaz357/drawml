# Test Specification

## 1. Purpose

Automated tests repeatedly check that the specs (`SPEC-…`) in the requirements document are met.
A failing test is written first, then the code that makes it pass (TDD).

## 2. Test levels

The start of a test id shows its level. The levels follow [embedded-dx-starter](https://github.com/aztechaz357/embedded-dx-starter).

| ID     | Level                   | What it checks                                                             | Environment                           |
| ------ | ----------------------- | -------------------------------------------------------------------------- | ------------------------------------- |
| `UT-`  | Component test          | Each part of `core` works as specified on its own                          | vitest                                |
| `SIT-` | System integration test | The extension works together with VS Code, files and the Draw.io extension | Real VS Code                          |
| `AT-`  | Acceptance test         | No work is lost however many times people edit and save                    | vitest, with randomly generated edits |
| `SA-`  | Static check            | Layer dependencies, links to specs, messages and documents are consistent  | vitest                                |

## 3. Counts and results

<!-- test-summary -->

## 4. Not covered by the automated tests

- **SIT-05** needs the Draw.io extension, so it is run only on a developer's machine. This site shows it as not run
- Arrow paths are checked against a calculated estimate of how Draw.io draws them. The estimate was compared with 200 lines actually drawn by Draw.io and matched (2026-12-20)
- For the display in a Japanese VS Code, only the presence of the messages is checked

## 5. Test cases

<!-- test-cases -->
