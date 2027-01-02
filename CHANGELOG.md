# Changelog

## 0.46.0 (2027-01-02)

- Read and write tables with three or more cells in a row, such as a type and a note: `FK1 user_id | int | who ordered`. A row added in the text gets as many cells as the others, with the same widths. A line with more cells than the table adds them to every row. Arrows to columns work in these tables too
- Such tables written as groups by earlier versions still work, and rewriting them as `@table` does not change the diagram
- In a table, `|` with a space on both sides now separates cells. A line written earlier such as `type: string | null` becomes `type: string \| null` on the next save, and the diagram does not change

## 0.45.0 (2027-01-02)

- New `drawml requirements` command that prints what satisfies and verifies each SysML requirement as a Markdown table, from diagrams or text, without changing anything. Add `--require verify` or `--require satisfy` in CI to fail when a requirement has none

## 0.44.1 (2026-12-29)

- The extension is now listed as "drawml – Edit Draw.io Diagrams as Text", so its name says what it is for. The extension ID and the `drawml` command are the same as before

## 0.44.0 (2026-12-27)

- About 400 symbols in the "Electrical" palettes of Draw.io have names, such as `@electrical.resistor_1` `@electrical.nand` `@electrical.single_switch_on`. They can be created from text, and changing the name of a switch opens or closes it. In VS Code, type `@` to search them
- Existing text gets the names on the next save if the diagram has these symbols, and the diagram does not change. Until then, `drawml check` reports them as differences

## 0.43.0 (2026-12-27)

- Shapes in the "Data Flow Diagram" palette of Draw.io have names: `@dfd.store` `@dfd.open_store` `@dfd.store_id` `@dfd.external` `@dfd.start` `@dfd.archive` `@dfd.check` `@dfd.loop`. `@triangle`, `@manual_input` and `@double_ellipse` are new too
- Existing text gets the names on the next save if the diagram has these shapes, and the diagram does not change. Until then, `drawml check` reports them as differences

## 0.42.1 (2026-12-27)

- The buttons at the top right of the editor, "Open Diagram" and "Create Text from Diagram", now look like the drawml icon, in color, so they are easier to find

## 0.42.0 (2026-12-26)

- Read and write fill colors in the text: `api [API] @fill(red)`. The seven colors of the Draw.io palette have names (`red` `orange` `yellow` `green` `blue` `purple` `gray`), and any other color is a value such as `#0f62fe`. Removing `@fill` returns the shape to its look without color
- Existing text gets `@fill(…)` on the next save if the diagram has filled shapes, and the diagram does not change. Until then, `drawml check` reports them as differences

## 0.41.1 (2026-12-26)

- Creating a large diagram from text is much faster. The arrows take the same routes as before

## 0.41.0 (2026-12-26)

- Diagrams kept as `.drawio.svg` or `.drawio.png`, such as those shown in a README, can be edited as text in VS Code and with the `drawml` command. Saving the text changes both the diagram inside and the picture
- Redrawing the picture needs the Draw.io desktop app and takes a few seconds. Without it, text can still be created and checked, and changes from the text are refused with the reason. Set `drawml.drawioPath`, or `DRAWML_DRAWIO` for the command, if the app is not in the usual place
- If several diagrams have the same name, `.drawio` comes first and the others do not change. `drawml extract` and "Create Text from Diagram" now refuse to create text from a diagram it would not be synced with

## 0.40.0 (2026-12-26)

- Tidy diagrams without VS Code: `drawml reroute` reroutes arrows that cross a shape, and `drawml arrange` lays out the shapes of one page again. Choose the page with `--page` if there are several
- `drawml undo` restores the diagram as it was before the last `reroute` or `arrange`

## 0.39.0 (2026-12-26)

- Arrows between tables can name the columns they are attached to: `orders.user_id 0..*--1 users.id`. Lines attached to a column in Draw.io appear like this, and changing the column in the text moves only that end. Completion, Go to Definition and Rename Symbol work on columns too
- Existing text gets the columns on the next save if the diagram has lines attached to them, and the diagram does not change. Until then, `drawml check` reports them as differences

## 0.38.0 (2026-12-26)

- Shapes collapsed in Draw.io now have `@collapsed` in the text, as in `plan [Plan] @rounded @collapsed` or `group backend [Backend] @collapsed { … }`. Add or remove it to collapse or expand the shape in the diagram
- Existing text gets `@collapsed` on the next save if the diagram has collapsed shapes, and the diagram does not change
- Shapes added to a collapsed group are now placed to fit the group when it is expanded

## 0.37.0 (2026-12-26)

- Add shapes that have no name in the text, such as electrical parts, by copying one in the diagram: `r2 [R2] @like(r1)`. The new shape gets the same style and size, and `@like(r1)` disappears from the text once saved

## 0.36.1 (2026-12-26)

- Pages added in Draw.io now appear in existing text when the diagram is saved, even if the text had no page headings. The headings are added at the same time, so there is no need to create the text again

## 0.36.0 (2026-12-26)

- New `drawml check` command that reports errors in the text and differences between the text and the diagram without changing anything. Use it in CI to catch commits that changed only one of them

## 0.35.0 (2026-12-26)

- New `drawml` command for use without VS Code. `drawml extract` creates text from a diagram, `drawml apply` syncs the text and the diagram by the same rules as saving in VS Code, and `drawml watch` does so each time a file is saved. It needs only Node.js: `npm install -g https://github.com/aztechaz357/drawml/releases/latest/download/drawml-cli.tgz`

## 0.34.0 (2026-12-26)

- Lines with an end not attached to any shape now appear in the text, with `?` for that end, as in `note -- ?`. Replace `?` with an id to attach the line; it keeps its look and labels. Attaching or detaching an end in Draw.io updates the text
- These lines are added to existing text on the next save, and the diagram does not change
- When a deleted shape leaves its lines behind, or an arrow is moved from it to another shape in Draw.io, the shape's line is now removed from the text too

## 0.33.1 (2026-12-26)

- "Reroute Arrows That Cross Shapes" now judges arrows with fixed connection points correctly even when they take a long way around. Before, it missed a few that crossed a shape and rerouted a few that did not

## 0.33.0 (2026-12-26)

- "Format Document" lines up the indentation and labels. Only spaces change, so the diagram stays the same, and lines with mistakes are left as they are
- `@shape` and arrows are lined up only where they already were. Lines are aligned in blocks separated by blank lines, and text created from a diagram now follows the same rule

## 0.32.0 (2026-12-26)

- UML packages with shapes inside can be written as `group sales [Sales] @package { … }`. New ones look like the package in the UML 2.5 palette of Draw.io, with the name in the tab, and the shapes inside move with the frame
- Packages with shapes inside drawn in Draw.io are read in this form. Existing `group` lines for them get `@package` on the next save, and the diagram does not change

## 0.31.0 (2026-12-26)

- The new command "List Requirements" shows what satisfies and verifies each SysML requirement in the text, including unsaved changes. Requirements without a partner are marked, and selecting one goes to its line

## 0.30.0 (2026-12-25)

- After changing an id with F2 (Rename Symbol), you can also change its label or group before saving, and the shape keeps its position, size, colors and arrows. Until now, you had to save in between
- If the new id is already used by a shape added in the diagram, both shapes are kept, and the one added in the diagram gets another id
- Undoing or discarding the rename also undoes this

## 0.29.0 (2026-12-25)

- Editing a label in the text keeps bold, color, underline and other formatting on the parts that did not change. Text added inside formatting takes it on, and text added at its edge does not. Until now, formatting on part of a label was removed
- Dividing lines inside a label, as in UML shapes drawn as one box, stay when you edit the text around them
- Where the formatting to use is unclear, only that part loses it, and you are told

## 0.28.0 (2026-12-25)

- The new command "Rearrange Shapes on This Page" lays out the open page by the same rules as a new diagram and reroutes its arrows. Sizes, colors, labels and other pages do not change, except that groups are fitted to their contents. "Undo" in the notification brings everything back
- Locked shapes stay where they are. Shapes placed on another shape, and shapes grouped in Draw.io, move together

## 0.27.0 (2026-12-25)

- When rows added to a class or a table would make it overlap the shapes below, those shapes now move down to make room, and a group is enlarged if needed. Shapes that do not overlap stay where they are
- "Undo" in the notification restores the positions. To never move shapes, clear the `drawml.makeRoom` setting

## 0.26.0 (2026-12-25)

- Six more shapes can be written by name: `@start`, `@end`, `@package`, `@component`, `@subprocess` (predefined process) and `@parallelogram`. State machines and flowcharts can now be started from text alone
- The next time you save, these names are added to the text of shapes already in a diagram. The diagram does not change
- Arrows going both ways between two shapes, common in state machines, no longer cover each other. Arrows already in a diagram do not move
- Common names such as `@initial`, `@final`, `@folder` and `@module` are corrected with a quick fix

## 0.25.0 (2026-12-25)

- Labels at the ends of an arrow, such as role names and multiplicities in class diagrams, can be written in quotes: `a "1" -> "0..*" b : Label`. Earlier versions did not show them
- The next time you save, end labels already in a diagram are added to its text. A single label at one end, which used to be written as `a -> b : 1`, becomes `a "1" -> b`
- When text is created from a diagram, labels that do not fit in the text are now included in the number of items not shown
- "Open Diagram to the Side" creates the diagram if there is none yet. If the text has errors, the message now says so

## 0.24.0 (2026-12-24)

- ER tables can be written as one unit, with one column per line: `Order [Order] @table { … }`. Keys such as `PK` and `FK1` go into the left cell. Adding, deleting, reordering and editing columns keeps the style of the other rows. Tables from the ER palette are read in this form when text is created from a diagram
- Lines attached to a column now appear as arrows between tables, and stay attached to the column in the diagram
- Existing text that lists a table as groups keeps working. Rewrite it as `@table` to use the new form

## 0.23.0 (2026-12-24)

- New command "Reroute Arrows That Cross Shapes": after you move shapes, it reroutes only the arrows that cross a shape. Shapes, other arrows, colors and labels stay the same, and a button in the notification undoes it. Run it with the text or the diagram open
- Added and reconnected arrows are now checked against shapes more accurately when lines are diagonal or have fixed connection points

## 0.22.0 (2026-12-24)

- Shapes and groups without a label now appear in the text, as in `cylinder []  @cylinder`, and can be edited, connected and deleted there. Unreadable ids are replaced with the name of the shape. **Existing text gets lines for these shapes the next time you save.** Empty table cells and unconnected lines are still left out

## 0.21.0 (2026-12-24)

- Linking the selection between the text and the diagram can be turned off with the `drawml.linkSelection` setting. It is on by default. After turning it back on, reopen any diagram that was opened while it was off

## 0.20.0 (2026-12-24)

- The selection is linked between the text and an open Draw.io editor. Shapes and arrows on the selected lines get an orange outline in the diagram, and selecting something in the diagram highlights its line in the text. This needs Draw.io Integration

## 0.19.0 (2026-12-24)

- ER multiplicities can be written at the ends of a line: `Customer 1--0..* Order`. Each end can be `1`, `1..1`, `0..1`, `*`, `0..*` or `1..*`. When a line uses another notation, such as `1--n` or `||--o{`, a quick fix changes it to this form
- Lines with these ends in the diagram now appear this way in the text. **Existing text that shows them as `->` or similar is updated the next time you save.** The lines in the diagram do not change
- Fixed: an arrow written without spaces, such as `a->b`, blocked changes from the diagram when it had to become a UML relationship. Spaces are now added

## 0.18.0 (2026-12-24)

- UML classes can be written as one block: `Dog [Dog] @class { … }`, with one attribute or operation per line and `--` for a dividing line. Adding, deleting or reordering lines does the same to the rows in the diagram, and the class stays where it is
- Classes placed from the UML palette now appear this way in the text. Existing text that lists the rows as a group keeps working. Replace the group with `@class { … }` to switch, and the diagram does not change

## 0.17.0 (2026-12-24)

- UML class relationships can be written as text: `child -inherit-> parent`, `class -realize-> interface`, `whole -aggregate-> part` and `whole -compose-> part`. They can also be written the other way round, such as `part <-compose- whole`, and can have a label
- Lines with these arrowheads in the diagram now appear this way in the text. **Existing text that shows them as `->` or similar is updated the next time you save.** The arrowheads in the diagram do not change

## 0.16.0 (2026-12-24)

- When a misspelled shape or relationship has a close match, a quick fix (Ctrl+.) corrects it. For example, `@cylindr` becomes `@cylinder`, and `-satisfi->` becomes `-satisfy->`

## 0.15.0 (2026-12-24)

- Go to Definition (F12) on an id in an arrow or a group jumps to the line that defines it, and Find All References (Shift+F12) lists every line that uses it. Both look only within the same page

## 0.14.0 (2026-12-24)

- Pages, groups and shapes now appear in the VS Code outline and breadcrumbs, nested as written, with their labels and ids. Select one to go to the line that defines it. Lines with mistakes are skipped, and the rest is still listed

## 0.13.0 (2026-12-24)

- The order of pages is now synced. Move a heading with its contents to reorder the pages in the diagram, or reorder them in Draw.io to reorder the text. Comments directly above a heading, after a blank line, move with that page. If both sides were reordered differently, the order in the text is used and drawml tells you

## 0.12.0 (2026-12-23)

- Diagrams with several pages are supported. Each page starts with a heading such as `=== Overview`. Add, rename or remove a heading to do the same to the page. Pages you do not touch stay exactly as they are
- Text created from a diagram with several pages now includes every page. Existing text without headings still covers only the first page. To include the others, add a heading with the name of the first page at the top and save

## 0.11.0 (2026-12-23)

- Relationships in SysML requirement diagrams can be written inside the arrow: `Motor -satisfy-> R1`. Also `verify`, `deriveReqt`, `refine`, `trace` and `copy`. Unknown kinds come with a suggestion
- Containment can be written as `parent +-- child`
- Text created from a diagram now uses these forms. Existing lines such as `Motor --> R1 : <<satisfy>>` keep working. Containment lines that were written as `<-` change to `+--` the next time the text is synced

## 0.10.0 (2026-12-23)

- SysML requirements can be written as one item: `R1 [Speed] @requirement { … }` with an `id:` and a `text:` line. `@testCase` and `@block` are also available
- Requirements and test cases placed from the Draw.io palette are read in this form. Existing text that writes them as groups keeps working

## 0.9.0 (2026-12-21)

- Connections between required and provided interfaces can be written on one line: `a -(o- b`. Writing `-o)-` swaps the sides
- Text created from a diagram now uses this form. Existing text that writes the circle as a shape keeps working

## 0.8.0 (2026-12-21)

- Defined ids are listed with their labels while you write arrows and group members. Search them by id or label
- The Marketplace page now shows that drawml is a preview

## 0.7.0 (2026-12-21)

- Changing an id keeps the shape's position, look and lines. It used to create a new shape
- Rename Symbol (F2) changes an id everywhere it is used

## 0.6.1 (2026-12-20)

- Fixed: a shape deleted in an open Draw.io editor and then added back in the text did not appear, and was later removed from the text as well. Restoring a renamed label had the same problem

## 0.6.0 (2026-12-20)

- AWS and Azure icons can be created from text, for example `@aws.lambda` and `@azure.cosmos_db`
- Typing `@` lists shapes and icons
- Unknown shape names now come with a suggestion
- New nodes are not placed over labels shown below icons

## 0.5.1 (2026-12-20)

First release on the Visual Studio Marketplace.

- Added an icon
- The README now says which shapes and diagram types are supported

## 0.5.0 (2026-12-20)

- Added a [documentation site](https://aztechaz357.github.io/drawml/) in English and Japanese
- Added a demo recording to the README

## 0.4.0 (2026-12-20)

- Messages and commands are in English unless VS Code is set to Japanese

## 0.3.0 (2026-12-20)

- Arrows you add or reconnect in the text go around other shapes
- New nodes are not placed on top of existing lines
- Fixed: text typed at the moment a save finished could be saved without asking

## 0.2.0 (2026-12-20)

- Changes made in Draw.io go back into the `.drawml` text, keeping its comments and ordering

## 0.1.0 (2026-12-20)

- Saving a `.drawml` file creates or updates the `.drawio` diagram with the same name
- Create text from an existing diagram
