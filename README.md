# drawml – Edit Draw.io Diagrams as Text

English | [日本語](README.ja.md)

[![CI](https://github.com/aztechaz357/drawml/actions/workflows/ci.yml/badge.svg)](https://github.com/aztechaz357/drawml/actions/workflows/ci.yml)

A VS Code extension for editing **just the structure and labels** of Draw.io diagrams (`.drawio`, `.drawio.svg`, `.drawio.png`) as lightweight text (`.drawml`).
Save the text and the diagram updates. Save the diagram and the text updates. **Only what you changed** goes across.
Positions, colors and line routing set in Draw.io stay as they are, and so do the comments and ordering in your text.

![Saving the text adds a shape to the diagram. Renaming a shape in the diagram updates the text](docs/images/demo.gif)

```text
client [Web Browser]

group backend [Backend Cluster] {
  api  [API Gateway]   @rounded
  auth [Auth Service]  @hexagon
  db   [PostgreSQL]    @cylinder
}

client -> api  : HTTPS
api    -> auth : Verify JWT
api    --> db  : SQL queries
```

The diagram created from [examples/web-service.drawml](examples/web-service.drawml):

![The generated diagram](docs/images/web-service.png)

## Install

Search for `drawml` in the Extensions view of VS Code, or install it from the [Marketplace](https://marketplace.visualstudio.com/items?itemName=aztechaz357.drawml) or the command line:

```sh
code --install-extension aztechaz357.drawml
```

To see diagrams inside VS Code, install [Draw.io Integration](https://marketplace.visualstudio.com/items?itemName=hediet.vscode-drawio) too.

## Usage

**Start from text**: create `foo.drawml` and save it. `foo.drawio` appears in the same folder.
Edit the diagram in Draw.io and save, and the changes go back into `foo.drawml`.

Use "Open Diagram to the Side" at the top right to see both at once. If there is no diagram yet, it is created then. Viewing diagrams inside VS Code requires [Draw.io Integration](https://marketplace.visualstudio.com/items?itemName=hediet.vscode-drawio).

**See the selection on both sides**: with both open, the shapes and arrows on the line at the cursor get an orange outline in the diagram. Select something in the diagram, and its line is highlighted in the text, scrolling there if needed. To turn this off, clear `drawml.linkSelection` in the VS Code settings.

**Make room below**: when rows added to a class or a table would make it overlap the shapes below, saving moves only those shapes down. "Undo" in the notification restores their positions. To never move them, clear `drawml.makeRoom` in the VS Code settings.

**Reroute arrows**: when moving shapes has left arrows running across other shapes, run "Reroute Arrows That Cross Shapes" from the "…" menu at the top right or the Command Palette. Only those arrows change, to go around the shapes. "Undo" in the notification brings them back.

**Rearrange a page**: when additions have left the layout untidy, run "Rearrange Shapes on This Page" from the "…" menu at the top right or the Command Palette. The shapes on the open page are laid out by the same rules as a new diagram, and the arrows are rerouted. Positions set in Draw.io change, but sizes, colors and labels do not, except that groups are fitted to their contents. "Undo" in the notification brings everything back. To keep a shape in place, lock it in Draw.io.

**Start from an existing diagram**: right-click a `.drawio` file in the Explorer and choose "Create Text (.drawml) from Diagram".
Unreadable ids such as `sXNEu…-1` are replaced with ids based on the labels. This also changes the `.drawio` file. Shapes without a label appear too, as in `cylinder []  @cylinder`, with an id based on the shape.

**Edit a diagram shown in a README**: `foo.drawio.svg` and `foo.drawio.png` can be edited as text in the same way as `.drawio` files. Saving changes both the diagram inside and the picture you see. See [Diagrams in pictures](#diagrams-in-pictures-drawiosvg-drawiopng).

**Connect shapes**: type `web -> ` and the ids you have defined are listed with their labels. You can search them by id or label.

**Rename an id**: put the cursor on it and press F2. Every arrow and group that uses it changes too, and the shape keeps its position and look when you save.

**Find your way around**: pages, groups and shapes appear nested in the Outline view of the Explorer and in the breadcrumbs. Select one to go to the line that defines it. In the editor, press Ctrl+Shift+O (Cmd+Shift+O on Mac) to filter them by name.

**See what an id is**: press F12 on an id in an arrow or a group to go to the line that defines it. Hold Ctrl (Cmd on Mac) and hover over the id to peek at it without moving. Press Shift+F12 to list everywhere the id is used.

**Tidy the text**: press Shift+Alt+F (Shift+Option+F on Mac), or right-click and choose "Format Document", to line up the indentation and the labels. `@shape` and arrows are lined up only where you had already done so. Lines are aligned in blocks separated by blank lines, so distant lines do not change. Only spaces change, and the diagram stays the same. Lines with mistakes are left as they are. To do this on every save, turn on `editor.formatOnSave` in the VS Code settings.

**Fix a misspelling**: if a shape or relationship name has a close match, press Ctrl+. (Cmd+. on Mac) on the underline to change it to that name.

**Find requirements with nothing satisfying or verifying them**: open the `.drawml` file and run "List Requirements" from the "…" menu at the top right or the Command Palette. A list opens to the side with what satisfies and verifies each requirement, including unsaved changes.

| Page  | Requirement id | Name            | satisfy   | verify                      |
| ----- | -------------- | --------------- | --------- | --------------------------- |
| Drive | REQ-001        | Hold speed      | M1 Motor  | T1 Speed test, T2 Load test |
| Drive | REQ-002        | Detect overheat | S1 Sensor | None                        |

Here, the diagram has no test for REQ-002 yet. Select a requirement id or name to go to the line where it is written. After adding an arrow, run the command again to update the list.

The list shows only relationships written directly in the diagram. `T1 -verify-> R1` appears for R1, but the reverse `R1 -verify-> T1`, other kinds such as `trace`, containment (`+--`) and relationships that go through another requirement do not. "None" means that the diagram has no such arrow.

## Command line

Without VS Code, the `drawml` command does the same from other editors, scripts and CI. It requires Node.js 22 or later.

```sh
npm install -g https://github.com/aztechaz357/drawml/releases/latest/download/drawml-cli.tgz
```

| Command                        | What it does                                                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `drawml extract foo.drawio`    | Creates `foo.drawml` from the diagram. Stops if it already exists; `--force` replaces it, losing its comments                     |
| `drawml apply foo.drawml`      | Brings changes in the diagram into the text, then writes changes in the text to the diagram. Creates the diagram if there is none |
| `drawml watch [folder]`        | Does the same as `apply` each time either side is saved                                                                           |
| `drawml check [folder]`        | Reports errors in the text and differences from the diagrams. Changes nothing                                                     |
| `drawml requirements [folder]` | Prints a table of what satisfies and verifies each SysML requirement. Changes nothing                                             |
| `drawml reroute foo.drawio`    | Reroutes only the arrows that cross a shape                                                                                       |
| `drawml arrange foo.drawio`    | Lays out the shapes of one page again. If there are two or more pages, choose one with `--page "Overview"`, or by number          |
| `drawml undo foo.drawio`       | Undoes the last `reroute` or `arrange`                                                                                            |

- If the text has errors, it shows where, as in `foo.drawml:3:8: …`, changes nothing and exits with code 1
- `apply` and `watch` move shapes down to make room. Add `--no-make-room` to keep them in place
- `reroute`, `arrange` and `undo` also accept `foo.drawml` in place of `foo.drawio`. The results are the same as with the VS Code commands. Only the last change can be undone, and only if the diagram has not changed since
- The text as of the last sync, and the diagram that `undo` restores, are kept in your own folder: `%LOCALAPPDATA%\drawml` on Windows, `~/Library/Application Support/drawml` on macOS and `~/.local/state/drawml` on Linux. Set `DRAWML_STATE_DIR` to change it
- When the previous text is unknown, such as right after cloning, `apply` uses what the text says and deletes nothing from the diagram. If you want lines you delete from the text to disappear from the diagram too, run `drawml apply` once **before editing**
- In a folder where you use the VS Code extension, you do not need `watch`: the extension syncs on every save

GitHub Actions can catch commits that changed only the diagram or only the text:

```yaml
- uses: actions/setup-node@v4
  with: { node-version: 24 }
- run: npm install -g https://github.com/aztechaz357/drawml/releases/latest/download/drawml-cli.tgz
- run: drawml check docs
```

If anything differs, it prints lines such as `docs/foo.drawml:3: The label of "web" differs: text "Web", diagram "Site"` and exits with code 1. Only structure, labels, fill colors and the collapsed state are compared, not positions, line colors, comments, spacing or the order of lines. Text without page headings is compared with the first page only.

To fix it, run `drawml apply` on the computer where the change was made. It remembers the previous text, so changes on either side are kept. On other computers the text wins, and changes made only in the diagram are lost. If the diagram is the correct one, edit the lines it names in the text instead.

### Find requirements without tests in CI

`drawml requirements` prints the same content as "List Requirements" in VS Code, as a Markdown table. With `--require verify`, it also exits with code 1 if any requirement has no `verify`:

```yaml
- run: drawml requirements --require verify docs >> "$GITHUB_STEP_SUMMARY"
```

The table appears in the job summary, and the log shows what is missing, such as `docs/spec.drawml:6: "REQ-002 Detect overheat" has no verify`.

- Use `--require satisfy` to look for missing `satisfy`, or write both options to require both
- It reads diagrams (`.drawio` and others) as well as `.drawml` files, and neither needs the other. In a folder, if both have the same name, only the `.drawml` file is read. Use `drawml check` to make sure they match
- It also exits with code 1 if there are no requirements at all or a file cannot be read, so a wrong folder name does not pass unnoticed

## Diagrams in pictures (.drawio.svg, .drawio.png)

`.drawio.svg` and `.drawio.png` files are pictures with a Draw.io diagram inside. A README shows them as they are, and Draw.io can edit them.

- Creating text from them needs nothing else. Edits saved in Draw.io reach the text too
- **Changing them from the text needs the [Draw.io desktop app](https://github.com/jgraph/drawio-desktop/releases)**, which redraws the picture. This takes a few seconds on each save. Without the app, drawml tells you why and changes nothing
- The app is found in the usual places. If yours is elsewhere, set the path of the program in the VS Code setting `drawml.drawioPath`, or in the environment variable `DRAWML_DRAWIO` for the command
- The picture shows the first page. A border or scale chosen when exporting is lost when the picture is redrawn. A transparent background is kept
- Ordinary SVG and PNG files with no diagram inside cannot be used. Export them from Draw.io with "Include a copy of my diagram"
- If several diagrams have the same name, only the first in the order `.drawio`, `.dio`, `.drawio.svg`, `.drawio.png` is synced. If there is a `foo.drawio`, `foo.drawio.svg` does not change
- A PNG open in the Draw.io editor of VS Code is reopened after it is written. If the editor has unsaved changes, drawml waits, and combines both changes when you save the diagram

## Syntax

| Element            | How to write it                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node               | `id [Label]`, or `id [Label] @cylinder` to set a shape                                                                                                  |
| Group              | `group id [Label] { … }` (groups can be nested). For a UML package, `group id [Label] @package { … }`                                                   |
| Arrow              | `a -> b : Label`. Also `<-`, `<->` and `--` (no arrowhead). Add one more dash for a dashed line: `-->`, `<--`, `<-->`, `---`                            |
| Interface          | `a -(o- b : Label`: `a` requires (half circle) and `b` provides (circle). The reverse is `a -o)- b`                                                     |
| Multiplicity (ER)  | `a 1--0..* b`. See [ER diagrams](https://aztechaz357.github.io/drawml/syntax.html#er-diagrams-multiplicity)                                             |
| End labels         | `a "1" -> "0..*" b : Label`. See [Labels at the ends of an arrow](https://aztechaz357.github.io/drawml/syntax.html#labels-at-the-ends-of-an-arrow)      |
| Unattached ends    | `a -> ?`. See [Unattached arrows](https://aztechaz357.github.io/drawml/syntax.html#unattached-arrows)                                                   |
| Colors             | `id [Label] @cylinder @fill(red)`. See [Colors](https://aztechaz357.github.io/drawml/syntax.html#colors)                                                |
| DFD shapes         | `id [Label] @dfd.store` and others. See [Data flow diagrams](https://aztechaz357.github.io/drawml/syntax.html#data-flow-diagrams)                       |
| Electrical symbols | `id [Label] @electrical.resistor` and others. See [Electrical symbols](https://aztechaz357.github.io/drawml/syntax.html#electrical-symbols)             |
| Collapsed shapes   | `id [Label] @rounded @collapsed`. See [Collapsed shapes](https://aztechaz357.github.io/drawml/syntax.html#collapsed-shapes)                             |
| Requirement        | `id [Name] @requirement { … }`. See [SysML requirement diagrams](https://aztechaz357.github.io/drawml/syntax.html#sysml-requirement-diagrams)           |
| Class              | `id [Name] @class { … }`. See [UML classes](https://aztechaz357.github.io/drawml/syntax.html#uml-classes)                                               |
| ER table           | `id [Name] @table { … }`. See [ER diagrams: tables](https://aztechaz357.github.io/drawml/syntax.html#er-diagrams-tables)                                |
| Arrow to a column  | `orders.user_id 0..*--1 users.id`. See [ER diagrams: arrows to columns](https://aztechaz357.github.io/drawml/syntax.html#er-diagrams-arrows-to-columns) |
| Copy of a shape    | `id [Label] @like(other_id)`. See [Copies of a shape](https://aztechaz357.github.io/drawml/syntax.html#copies-of-a-shape)                               |
| Page               | A heading: `=== Name`. See [Pages](https://aztechaz357.github.io/drawml/syntax.html#pages)                                                              |
| Line break         | `\n`                                                                                                                                                    |
| Backslash          | `\\`, as in `C:\\new`                                                                                                                                   |
| Comment            | `#` at the start of a line                                                                                                                              |

The [syntax page](https://aztechaz357.github.io/drawml/syntax.html) explains all of it with examples, and the names after `@` are in the [list of shapes](https://aztechaz357.github.io/drawml/shapes.html).

### Other shapes: UML and more

Draw.io has many more shapes, and **drawml keeps the ones it does not know as they are**: shape, colors and size do not change, and you can still edit the label and arrows in the text. Such a node simply has no `@shape`.

To add more of the same shape, draw one in Draw.io and [copy it](https://aztechaz357.github.io/drawml/syntax.html#copies-of-a-shape), as in `r2 [R2] @like(r1)`.

| Diagram                           | Editing as text | What to expect                                                                                                                                                                                                                                                    |
| --------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| System structure, flowchart, DFD  | Works well      |                                                                                                                                                                                                                                                                   |
| AWS, Azure                        | Works well      | Frames such as VPC are kept, but groups added in text are plain frames                                                                                                                                                                                            |
| State machine, component, package | Works well      | Start and end points are `@start` and `@end`, and the others are `@component` and `@package`. A package with shapes inside is `group … @package { … }`. A component with shapes inside appears as an ordinary group                                               |
| SysML requirements                | Works well      | See [how to write them](https://aztechaz357.github.io/drawml/syntax.html#sysml-requirement-diagrams). Callout notes appear as ordinary shapes                                                                                                                     |
| Circuit                           | Partly          | Parts have [names](https://aztechaz357.github.io/drawml/syntax.html#electrical-symbols). Connections are shown, but not which terminal of a part a wire is attached to                                                                                            |
| Class                             | Works well      | See [classes](https://aztechaz357.github.io/drawml/syntax.html#uml-classes) and [relationships](https://aztechaz357.github.io/drawml/syntax.html#uml-class-relationships). Classes drawn as a single shape with lines inside are sections (see below)             |
| ER (tables)                       | Works well      | See [tables](https://aztechaz357.github.io/drawml/syntax.html#er-diagrams-tables) and [multiplicity](https://aztechaz357.github.io/drawml/syntax.html#er-diagrams-multiplicity). With three or more cells in a row, the text is long because every row is a group |
| Blocks with sections (SysML, UML) | Partly          | Shapes divided by lines inside a label can be edited. An edit that runs across a line removes the lines, and drawml warns you                                                                                                                                     |
| Sequence                          | Not suited      | Lifelines and messages appear. Ends not attached to a shape become `?`, and the text does not show the vertical order                                                                                                                                             |

## How it differs from Draw.io Integration

The two do different jobs and work side by side.

- **[Draw.io Integration](https://marketplace.visualstudio.com/items?itemName=hediet.vscode-drawio)** opens the Draw.io editor inside VS Code. The text it syncs with is the `.drawio` file itself: XML full of positions and styles
- **drawml** adds a short text version of the diagram that people can read and write

Its Code Link feature jumps from a shape labeled `#MyClass` to the source code of `MyClass`. drawml keeps such labels as they are, so you can write those shapes as text too: `foo [#MyClass]`.

## How your diagram stays safe

drawml compares the text and the diagram with a third version: the text as of the last sync. That shows what you changed in the text and what you changed in the diagram.

- Shapes you added and labels you changed only in Draw.io survive when you save the text
- Only things you deleted yourself are deleted
- If the same thing changed on both sides, the text wins and drawml tells you
- If the text has unsaved edits, diagram changes are merged into it, but it is never saved for you

For details, see the [documentation site](https://aztechaz357.github.io/drawml/): requirements, architecture, test specification, traceability matrix and coverage.

## Limitations

- Text can set only the shapes in the [list of shapes](https://aztechaz357.github.io/drawml/shapes.html): basic shapes, DFD shapes, SysML requirement diagrams, UML classes, ER tables, AWS and Azure icons, and electrical symbols. For other shapes, draw one in Draw.io and copy it with `@like`. See [Other shapes](#other-shapes-uml-and-more)
- Moving shapes does not reroute arrows automatically. Use the command "Reroute Arrows That Cross Shapes". Curved lines cannot be rerouted
- Bold and colors on part of a label stay on the parts you did not change. An edit that runs across different formatting removes it there, and drawml warns you
- Deleting rows from a class or a table does not move the shapes below back up. Move them in Draw.io, or rearrange the page
- Rearranging a page resets the waypoints and fixed connection points of its arrows. Lines with an unattached end do not move
- Linking the selection between the text and the diagram is meant for local use. It may not work over remote connections (SSH, WSL and so on) or when Draw.io Integration is set to use the online editor
- If you change an id with F2 (Rename Symbol), you can go on to change the label or the group, and the shape keeps its position and look. There is no need to save in between. If you retype an id by hand, the shape is kept only if its label and group stay the same. To change them together that way, save once in between

## Display language

Messages are in Japanese when VS Code is set to Japanese, and in English otherwise.

## Development

Requires Node.js 24 and [just](https://just.systems).

```sh
npm ci
just all           # format, type check, tests, vsix
just test-vscode   # test in a real VS Code
just package-cli   # pack the drawml command into drawml-cli.tgz
just install       # install the vsix into your VS Code
just site          # build the documentation site in _site
just demo          # record the GIF again (needs ffmpeg and Draw.io Integration)
node scripts/icons.ts <drawio webapp folder>   # update the icon list from Draw.io
```

Development is issue-driven and test-first. Requirements are in [spec](spec/README.md) (USDM), and CI fails if any spec has no implementation or no test.
Issues and pull requests in English are welcome.

To release, update the version in `package.json`, `package-lock.json` and `CHANGELOG.md` in a pull request. After it is merged, push a tag from `main`. GitHub Actions tests the extension, publishes it to the Marketplace and creates a GitHub release.

```sh
git tag v1.2.3
git push origin v1.2.3
```

No publishing key is stored. For managing keys and recovering from problems, see [Managing and recovering keys](docs/operations/keys.md).

## License

[MIT](LICENSE)
