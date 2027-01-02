# Architecture Design

## 1. Goal

The `.drawio` file is the source of truth for appearance: positions, colors and line bends. The `.drawml` file is a window for reading and writing structure and labels. Of the appearance, only fill colors and the collapsed state, which carry meaning, can be read and written in the text too.
Instead of recreating the diagram from the text, drawml **writes only what a person changed in the text into the diagram**.

## 2. Layers

```mermaid
flowchart TD
    E["extension<br>VS Code commands, saving, underlines"] --> C["core<br>syntax, diagram reading and writing, applying changes"]
    L["cli<br>the drawml command, watching files"] --> C
    E --> A["app<br>drawing pictures with the Draw.io app"]
    L --> A
    A --> C
```

`core` only takes strings and returns strings. It does not touch `vscode` or files.
`tests/static/layers.test.ts` enforces this direction.

| File                                        | Role                                                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `core/model.ts`                             | Types for the diagram structure (nodes and arrows)                                                             |
| `core/parser.ts` / `formatter.ts`           | Text ⇔ structure                                                                                               |
| `core/icons.ts` / `icons.data.ts`           | Names of AWS and Azure icons. `scripts/icons.ts` generates the data                                            |
| `core/electrical.ts` / `electrical.data.ts` | Names of electrical symbols, and the settings that tell symbols with the same drawing apart                    |
| `core/style.ts` / `label.ts`                | Converts Draw.io styles and HTML labels                                                                        |
| `core/html.ts` / `rich.ts`                  | Reads HTML labels, and replaces only the characters that changed to keep the formatting                        |
| `core/differ.ts`                            | Finds what changed between two texts                                                                           |
| `core/drawio.ts`                            | Reads and writes `.drawio` XML, including decompression                                                        |
| `core/picture.ts`                           | Reads and writes the diagram inside SVG and PNG files, and carries the other information over to a new picture |
| `core/files.ts`                             | File extensions of diagrams and texts, and which of several diagrams with the same name comes first            |
| `core/extract.ts`                           | Diagram → structure, and replacing ids                                                                         |
| `core/patch.ts`                             | Applies structure changes to the diagram                                                                       |
| `core/layout.ts`                            | Decides where new shapes go                                                                                    |
| `core/router.ts`                            | Finds paths for lines around shapes (coordinates only)                                                         |
| `core/path.ts`                              | Estimates the path Draw.io draws for a line                                                                    |
| `core/pinned.ts`                            | Works out the path of a line with fixed connection points, by the same rules as Draw.io                        |
| `core/wiring.ts`                            | Gives paths to lines in the diagram. Decides which lines to route and what to avoid                            |
| `core/push.ts`                              | Moves shapes down when a class or a table grows over them, and enlarges groups                                 |
| `core/arrange.ts`                           | Rearranges the shapes on a page by the same rules as a new diagram                                             |
| `core/pull.ts`                              | Brings diagram changes back into the text                                                                      |
| `core/outline.ts` / `lines.ts`              | Edits the text line by line without disturbing how it is written                                               |
| `core/match.ts`                             | Pairs up arrows between two versions                                                                           |
| `core/compare.ts`                           | Finds the differences between a text and a diagram without the previous text                                   |
| `core/joint.ts`                             | Treats a circle and its two lines as one interface connection (`-(o-`)                                         |
| `core/sysml.ts`                             | Converts SysML requirements, test cases and blocks between stacked parts and one node                          |
| `core/classes.ts`                           | Converts UML classes between stacked rows and lines of text, and merges rows changed on both sides             |
| `core/badge.ts`                             | Treats the ID field of a DFD external entity as part of the entity                                             |
| `core/tables.ts`                            | Converts ER tables between rows with a key, a name and more cells, and lines of text                           |
| `core/columns.ts`                           | Writes and finds the column an arrow end is attached to, and follows it when columns change                    |
| `core/ends.ts`                              | Splits the labels on an arrow into the middle and the two ends, and places new ones clear of the shapes        |
| `core/loose.ts`                             | Tells which ends of a line are unattached, and places detached and new ones                                    |
| `core/fold.ts`                              | Collapses shapes the way Draw.io does, and hides or shows what their arrows lead to                            |
| `core/color.ts`                             | Maps the names and values of fill colors, and reads and writes them in styles                                  |
| `core/sections.ts`                          | Splits the text into pages at `===` headings                                                                   |
| `core/pages.ts`                             | Cuts the diagram into pages, runs extract, patch and pull on one page at a time, and puts the result back      |
| `core/rename.ts`                            | Finds ids in text with their definitions and uses, and pairs up nodes whose id changed                         |
| `core/history.ts`                           | Remembers ids changed with Rename Symbol until the diagram is synced                                           |
| `core/complete.ts`                          | Finds where an id is being written, and the ids to suggest                                                     |
| `core/align.ts`                             | Lines up the indentation and columns of the text, changing only spaces                                         |
| `core/symbols.ts`                           | Lists pages, groups and shapes, nested as written                                                              |
| `core/trace.ts`                             | Collects the satisfy and verify partners of each requirement and builds the list                               |
| `core/links.ts`                             | Matches lines of the text with shapes and connectors in the diagram                                            |
| `core/messages.ts`                          | On-screen messages in English and Japanese. The extension picks the language at startup                        |
| `extension/link.ts`                         | Exchanges the selection and the page in view between the text and the Draw.io editor                           |
| `extension/screen.ts`                       | The program that runs inside the Draw.io editor                                                                |
| `extension/requirements.ts`                 | Opens the list of requirements to the side and goes to the line of the one selected                            |
| `app/draw.ts`                               | Finds the Draw.io desktop app and has it draw a diagram as a picture                                           |
| `extension/figure.ts`                       | Hides the differences between kinds of diagram files, and reopens PNG editors                                  |
| `extension/documents.ts`                    | Rewrites only the changed lines of text files open in VS Code                                                  |
| `cli/run.ts` / `main.ts`                    | Reads the arguments of the `drawml` command, and gives the results and the exit code                           |
| `cli/sync.ts`                               | Reads the files and syncs them by the same steps as saving in VS Code                                          |
| `cli/figure.ts`                             | Takes the diagram out of a file, and redraws the picture when writing it                                       |
| `cli/tidy.ts`                               | Reroutes arrows and rearranges pages from the command, and undoes it                                           |
| `cli/requirements.ts`                       | Finds the diagrams and text in a folder, and reads the requirements from them                                  |
| `cli/memory.ts`                             | Keeps the last synced text, and the diagram to undo to, in the user's own folder                               |
| `cli/watch.ts`                              | Watches files, waits until they are fully written, and syncs them                                              |

## 3. Applying changes (three-way comparison)

Comparing only the diagram and the text does not show which side a difference came from.
So drawml adds a third version, **the text as of the last sync** (the base).

| base    | Text    | Diagram | Action                                             |
| ------- | ------- | ------- | -------------------------------------------------- |
| Present | Changed | —       | Write to the diagram                               |
| Present | Same    | Changed | Keep the diagram                                   |
| Present | Missing | Present | Delete from the diagram                            |
| Missing | Missing | Present | Keep the diagram (added in Draw.io)                |
| Missing | Present | Missing | Add to the diagram                                 |
| Present | Present | Missing | Do not add, and tell the user (deleted in Draw.io) |

If the base is unknown, the current diagram is treated as the base and only deletion is held back.

The extension keeps the base in VS Code's workspace storage (`workspaceState`). If there is none, it uses the content of the `.drawml` file when it was opened.

The command line (`cli`) keeps one per file in the user's own folder. If there is none, `apply` skips pulling and writes what the text says to the diagram.
Unlike VS Code, it never sees the file being opened. Taking text that has already been edited as the base would undo those edits with the old content of the diagram.
`watch` remembers the text at the start if it matches the diagram.

### Pulling (diagram → text)

Whichever side is saved, the same steps bring them together.

1. **Pull**: write the differences between the base and the diagram into only the matching lines of the text. If both sides changed, keep the text and tell the user
2. Set the base to the current content of the diagram
3. **Apply**: write the differences between the base and the text into the diagram (skipped if the text has unsaved edits)

Rules:

- If an edit came in after reading, do not write. Read again and retry, so that nobody's edit is overwritten
- Write the diagram first and the text second. If it stopped halfway in the opposite order, ids from before the replacement would be pulled twice
- If VS Code has not noticed a change made outside, read again. If it is unclear which is newer, do not write, and tell the user
- Do not pull from a diagram with unsaved changes, or from one that looks empty (another app may be in the middle of saving)

## 4. Design decisions

| Decision                                                                                                                                                                                                                                                                 | Reason                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The file extension is `.drawml`                                                                                                                                                                                                                                          | `.dml` is used for SQL (Data Manipulation Language)                                                                                                                                                                                |
| An undefined id is an error (Mermaid creates the node automatically)                                                                                                                                                                                                     | Ids are the key to the diagram, so a typo must not become an extra shape                                                                                                                                                           |
| Arrows have no id and are matched by their two ends, then by label, then by order                                                                                                                                                                                        | So that people do not have to write arrow ids                                                                                                                                                                                      |
| An interface connection is one line of text but three cells in the diagram. Text that writes the circle as a shape is kept as it is                                                                                                                                      | So that `.drawml` files made before 0.9 keep working, and the form Draw.io itself creates is used                                                                                                                                  |
| A SysML requirement becomes one node only when its parts match the palette. A broken form stays a group and is never rebuilt                                                                                                                                             | So that parts added in the diagram are never hidden or deleted unnoticed                                                                                                                                                           |
| Relationships in requirement diagrams are normalized to forms such as `-satisfy->` by `canonical` before comparing. They are drawn with right angles that avoid shapes, not as the straight lines of the palette                                                         | So that older lines written with labels keep working, and lines do not cross shapes                                                                                                                                                |
| UML relationships use the same form as `-satisfy->`, plus a reversed form such as `<-compose-`. Older lines written with `->` are rewritten on the next save                                                                                                             | So that there is one way to write relationships. Palettes draw aggregation in opposite directions, and turning a line around would swap its ends. An older line cannot be told apart from an arrowhead just changed in the diagram |
| ER multiplicities are written at the ends of the line with the numbers of UML (`1--0..*`), not with crow's foot symbols as in Mermaid. The six forms match the six line ends of Draw.io one to one. A line that mixes one with another arrowhead stays an ordinary arrow | So that people who do not know crow's foot symbols can read the text. If two line ends shared one form, saving the text could change the diagram                                                                                   |
| End labels are quoted as in Mermaid and PlantUML (`a "1" -> "0..*" b`). A label closer to an end than to the middle counts as an end label, and if one end has several, only the closest is shown                                                                        | This form was an error in earlier versions, so no existing text changes its meaning. The quotes tell text shown in the diagram from crow's foot line ends                                                                          |
| Inside `@table { … }` each line is a column, and only fixed abbreviations at the start (`PK` and so on) are keys. A table that cannot be written back to the same rows stays a group. An arrow end attached to a column is `table.column`                                | So that columns read the way people usually write them, without extra symbols. If any word could be a key, the first word of a name would move into the key cell. Hiding the lines would drop relationships from the text          |
| Cells of a table are separated by a vertical bar with a space on both sides, written with `\` before it inside a cell. Empty cells at the end of a row are left out                                                                                                      | Like tables in Markdown, and not confused with types joined by a bar without spaces. A row added without all its cells still matches the other rows in the diagram                                                                 |
| Columns in arrows are names, not cell ids. When columns change, the row is found by the same rule that reuses rows in the diagram                                                                                                                                        | People can read and write names. Using one rule keeps the text and the diagram on the same row after a rename or a reorder                                                                                                         |
| Every line inside `@class { … }` is a row, even one starting with `#`. Rows have no id, and are matched by their text, then by their position                                                                                                                            | `#` means protected in UML, so reading it as a comment would silently drop members. Ids would make classes with many attributes hard to read                                                                                       |
| Pages are cut out as strings, processed one at a time and put back. Pages are matched by name, then by the number of shared ids                                                                                                                                          | So that untouched pages do not change by a single character. The page ids in the diagram are unreadable, and people should not have to write them                                                                                  |
| The order of pages is compared with the last synced text, and the side that changed wins. If both changed differently, the text wins                                                                                                                                     | So that the order never changes unless someone reordered the pages                                                                                                                                                                 |
| Page headings are `=== Name`, not `page [Name]`                                                                                                                                                                                                                          | `page [Name]` cannot be told apart from a node whose id is `page`                                                                                                                                                                  |
| When text is created, unreadable ids are also replaced in the `.drawio` file                                                                                                                                                                                             | A separate mapping table would break when only one file is moved or copied                                                                                                                                                         |
| Shapes without a label are shown too. Only empty parts arranged by their parent (table cells, dividers in a class) are left out                                                                                                                                          | So that everything in the diagram can be edited as text. With every empty cell shown, tables would be too long to read                                                                                                             |
| An id change is recognized when the label and group stay the same (`core/rename.ts`); without a label, the shape must match too, and if the numbers do not match, the nodes are treated as new                                                                           | Ids retyped by hand leave no record (`core/history.ts` remembers only Rename Symbol), so only certain cases are accepted                                                                                                           |
| Coordinates are recalculated when a shape changes groups                                                                                                                                                                                                                 | Child coordinates are relative to the parent, so changing only the parent would make the shape jump                                                                                                                                |
| Arrows are rerouted by a command, not automatically. The path of a line is estimated (`core/path.ts`) instead of asking the Draw.io editor                                                                                                                               | So that lines arranged by hand are not changed unasked. It works without an open editor, and tests compare the estimates with recorded paths from Draw.io                                                                          |
| The command is not registered with npm. It is packed into one file and attached to GitHub Releases. The base is not kept next to the diagram                                                                                                                             | So that there are no more keys or accounts to manage, and the same version is released together with the extension. A file next to the diagram would make people decide whether to commit it                                       |
| `drawml check` compares the text and the diagram directly, instead of trying to apply the text and seeing whether anything changes                                                                                                                                       | To show what differs and on which line. In CI there is no previous text, so a trial run could not tell which side changed                                                                                                          |
| When a command changes the layout, the previous diagram is kept in the user's own folder, one step only, and `drawml undo` restores it                                                                                                                                   | Positions set by hand are lost, and a command has no undo button. A copy next to the diagram could be committed by mistake                                                                                                         |
| An unattached end is written as `?`, which cannot be an id. A line is deleted from the diagram only if the previous text had it and the new text does not                                                                                                                | So that it never clashes with a shape, and typing an id over it attaches the line. Text from earlier versions lacks these lines, so deleting whatever is missing would lose them                                                   |
| `@like(id)` is a one-time instruction, removed from the text once applied                                                                                                                                                                                                | If it stayed, its meaning would be unclear after the copied shape changed or was deleted, and text created again from the diagram would differ                                                                                     |
| Only the fill is written, with `@fill`, and fills made in the diagram are always shown. The seven colors in the Draw.io palette have names, and others are values. The border follows the pair in the palette. Border and text colors are not shown                      | Colors used to tell shapes apart are part of the meaning. Common ones are readable as names. Showing line and text colors too would fill the text with styling                                                                     |
| Shapes are rearranged by a command, and only on the open page. Shapes placed on another shape, and shapes grouped in Draw.io, move as one picture                                                                                                                        | Because it changes every position set by hand. So that pictures made of overlapping shapes are not taken apart                                                                                                                     |
| A compressed diagram is written back uncompressed                                                                                                                                                                                                                        | Draw.io opens it as is, and Git diffs become readable                                                                                                                                                                              |
| For diagrams in pictures, the Draw.io desktop app draws only the picture, and drawml writes the diagram itself. Without the app, nothing is written                                                                                                                      | Writing only the diagram would leave a picture that does not match it. Letting the app write the diagram too would change untouched parts, and can produce a broken PNG                                                            |
| If several diagrams have the same name, `.drawio` comes first                                                                                                                                                                                                            | Pictures are often exported from a `.drawio` file, and existing setups keep working as before                                                                                                                                      |
| The selection is exchanged between a program passed to the Draw.io editor and a server on `127.0.0.1`. Requests without a token, which changes on every start, are refused                                                                                               | Draw.io Integration has no public way to exchange the selection. Calling a command from the editor cannot pass arguments, and cannot send anything from the text to the diagram                                                    |
| Items selected in the text are only outlined in the diagram, not selected                                                                                                                                                                                                | Changing the selection there would notify the text again and loop, and a key press could delete the shapes                                                                                                                         |
| A selection in the diagram is sent only while its editor has the focus                                                                                                                                                                                                   | The selection also changes when text changes are merged, which would scroll the text while the user is typing                                                                                                                      |

## 5. Current limitations

- When an edit to a label runs across different formatting, that part loses its formatting, and the user is told. An edit across a dividing line removes all formatting and lines inside the label
- Only basic shapes, DFD shapes, SysML requirement diagrams, UML classes, ER tables, AWS and Azure icons, and electrical symbols have a name in the text. Other shapes (other UML and so on) keep their style, but cannot be created from text
- Tables whose rows have different numbers of cells, with merged cells, or without a title appear as groups. The text can add cells to a table but not remove them. Shapes to the right do not move when a table gets wider
- The colors of borders, text and arrows, gradients, and fills with separate colors for light and dark mode are not shown in the text. Changing the fill removes a gradient
- An arrow shows one label in the middle and one at each end. Others stay in the diagram, and their number is reported when text is created
- Arrowhead types other than UML relationships, ER multiplicities and containment, and terminals of a part are kept in the diagram but not shown in the text
- Moving shapes does not reroute arrows automatically; there is a command for it. Whether an arrow crosses a shape can be misjudged when its connection points are fixed and the two shapes it connects overlap each other
- Changing a diagram in a picture needs the Draw.io desktop app and takes a few seconds. The picture shows only the first page, and a border or scale chosen when exporting is lost. Checked only on Windows
- Rearranging does not move lines with an unattached end, and it releases fixed connection points of arrows
- Arrows enclosed on all sides, and arrows whose path cannot be set with waypoints such as curves, are left to Draw.io's automatic routing
- Changing an id together with the label or the group, without Rename Symbol, makes it a different node
- Linking the selection relies on a mechanism that Draw.io Integration does not document (`isDrawioExtension`). If it stops working, only the linking stops. It has not been checked over remote connections, and is not expected to work with the online editor
