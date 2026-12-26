# drawml

English | [日本語](README.ja.md)

[![CI](https://github.com/aztechaz357/drawml/actions/workflows/ci.yml/badge.svg)](https://github.com/aztechaz357/drawml/actions/workflows/ci.yml)

A VS Code extension for editing **just the structure and labels** of Draw.io diagrams (`.drawio`) as lightweight text (`.drawml`).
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

**Connect shapes**: type `web -> ` and the ids you have defined are listed with their labels. You can search them by id or label.

**Rename an id**: put the cursor on it and press F2. Every arrow and group that uses it changes too, and the shape keeps its position and look when you save.

**Find your way around**: pages, groups and shapes appear nested in the Outline view of the Explorer and in the breadcrumbs. Select one to go to the line that defines it. In the editor, press Ctrl+Shift+O (Cmd+Shift+O on Mac) to filter them by name.

**See what an id is**: press F12 on an id in an arrow or a group to go to the line that defines it. Hold Ctrl (Cmd on Mac) and hover over the id to peek at it without moving. Press Shift+F12 to list everywhere the id is used.

**Tidy the text**: press Shift+Alt+F (Shift+Option+F on Mac), or right-click and choose "Format Document", to line up the indentation and the labels. `@shape` and arrows are lined up only where you had already done so. Lines are aligned in blocks separated by blank lines, so distant lines do not change. Only spaces change, and the diagram stays the same. Lines with mistakes are left as they are. To do this on every save, turn on `editor.formatOnSave` in the VS Code settings.

**Fix a misspelling**: if a shape or relationship name has a close match, press Ctrl+. (Cmd+. on Mac) on the underline to change it to that name.

## Command line

Without VS Code, the `drawml` command does the same from other editors, scripts and CI. It requires Node.js 22 or later.

```sh
npm install -g https://github.com/aztechaz357/drawml/releases/latest/download/drawml-cli.tgz
```

| Command                     | What it does                                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `drawml extract foo.drawio` | Creates `foo.drawml` from the diagram. Stops if it already exists; `--force` replaces it, losing its comments                     |
| `drawml apply foo.drawml`   | Brings changes in the diagram into the text, then writes changes in the text to the diagram. Creates the diagram if there is none |
| `drawml watch [folder]`     | Does the same as `apply` each time either side is saved                                                                           |
| `drawml check [folder]`     | Reports errors in the text and differences from the diagrams. Changes nothing                                                     |

- If the text has errors, it shows where, as in `foo.drawml:3:8: …`, changes nothing and exits with code 1
- `apply` and `watch` move shapes down to make room. Add `--no-make-room` to keep them in place
- The text as of the last sync is remembered in your own folder: `%LOCALAPPDATA%\drawml` on Windows, `~/Library/Application Support/drawml` on macOS and `~/.local/state/drawml` on Linux. Set `DRAWML_STATE_DIR` to change it
- When the previous text is unknown, such as right after cloning, `apply` uses what the text says and deletes nothing from the diagram. If you want lines you delete from the text to disappear from the diagram too, run `drawml apply` once **before editing**
- In a folder where you use the VS Code extension, you do not need `watch`: the extension syncs on every save

GitHub Actions can catch commits that changed only the diagram or only the text:

```yaml
- uses: actions/setup-node@v4
  with: { node-version: 24 }
- run: npm install -g https://github.com/aztechaz357/drawml/releases/latest/download/drawml-cli.tgz
- run: drawml check docs
```

If anything differs, it prints lines such as `docs/foo.drawml:3: The label of "web" differs: text "Web", diagram "Site"` and exits with code 1. Only structure and labels are compared, not positions, colors, comments, spacing or the order of lines. Text without page headings is compared with the first page only.

To fix it, run `drawml apply` on the computer where the change was made. It remembers the previous text, so changes on either side are kept. On other computers the text wins, and changes made only in the diagram are lost. If the diagram is the correct one, edit the lines it names in the text instead.

## Syntax

| Element           | How to write it                                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Node              | `id [Label]`, or `id [Label] @cylinder` to set a shape                                                                       |
| Group             | `group id [Label] { … }` (groups can be nested). For a UML package, `group id [Label] @package { … }`                        |
| Arrow             | `a -> b : Label`. Also `<-`, `<->` and `--` (no arrowhead). Add one more dash for a dashed line: `-->`, `<--`, `<-->`, `---` |
| Interface         | `a -(o- b : Label`: `a` requires (half circle) and `b` provides (circle). The reverse is `a -o)- b`                          |
| Multiplicity (ER) | `a 1--0..* b`. See [ER diagrams](#er-diagrams-multiplicity)                                                                  |
| End labels        | `a "1" -> "0..*" b : Label`. See [Labels at the ends of an arrow](#labels-at-the-ends-of-an-arrow)                           |
| Unattached ends   | `a -> ?`. See [Unattached arrows](#unattached-arrows)                                                                        |
| Requirement       | `id [Name] @requirement { … }`. See [SysML requirement diagrams](#sysml-requirement-diagrams)                                |
| Class             | `id [Name] @class { … }`. See [UML classes](#uml-classes)                                                                    |
| ER table          | `id [Name] @table { … }`. See [ER diagrams: tables](#er-diagrams-tables)                                                     |
| Page              | A heading: `=== Name`. See [Pages](#pages)                                                                                   |
| Line break        | `\n`                                                                                                                         |
| Comment           | `#` at the start of a line                                                                                                   |

Shapes: `rect` `rounded` `ellipse` `diamond` `hexagon` `cylinder` `cloud` `actor` `document` `note` `text` `start` `end` `package` `component` `subprocess` `parallelogram`

`start` and `end` are the start and end points, with the label shown below. `subprocess` is a predefined process, a box with double lines at the sides. A state machine looks like this:

```text
begin   []         @start
idle    [Idle]     @rounded
running [Running]  @rounded
done    []         @end

begin -> idle
idle -> running : start
running -> idle : pause
running -> done : finish
```

A UML package with shapes inside is a `group` with `@package`. Its name appears in the tab, and moving the frame in Draw.io moves the shapes inside with it. For a package with nothing inside, one line such as `sales [Sales] @package` is enough.

```text
group sales [Sales] @package {
  Order [Order]
  Item  [Order item]
}
group stock [Stock] @package {
  Product [Product]
}

Order -> Item
Item  -> Product
```

Packages with shapes inside drawn in Draw.io are read in this form too. Lines from earlier versions such as `group sales [Sales] {` get `@package` the next time you save, and the diagram does not change. `@package` is the only shape a `group` can have.

### Pages

Start each page with a heading: `=== Name`.

```text
=== Overview
web [Web]
api [API]

web -> api

=== Inside the API
api   [API Server]
cache [Cache]  @cylinder

api -> cache
```

- Ids are independent on each page, so the same id can be used on different pages. Arrows cannot cross pages
- Add a heading to create a page, change it to rename the page, or remove it with its contents to delete the page. A page with shapes or lines not shown in the text is kept, and drawml tells you
- Move a heading with its contents to reorder the pages in the diagram. Reordering them in the diagram reorders the text too. Comments directly above a heading, after a blank line, move with that page
- Text without headings is read as the first page. If the diagram has other pages, the next save adds headings and brings every page into the text

### AWS and Azure icons

Write `@aws.` or `@azure.` and the service name. About 1,000 icons are available. In VS Code, type `@` to search them, or see the [full list](https://aztechaz357.github.io/drawml/shapes.html).

```text
group vpc [VPC] {
  fn [Order Function]  @aws.lambda
  db [Orders]          @aws.dynamodb
}

fn -> db
```

Draw.io draws the icons. drawml only writes their names into the diagram, so an older Draw.io may show the newest icons as a plain colored square.

### SysML requirement diagrams

Inside a requirement, write one `id:` line and one `text:` line. `R1` is the name used by arrows, and `id:` is the requirement number shown in the diagram. Write a line break as `\n`.

```text
R1    [Hold speed]  @requirement {
  id: REQ-001
  text: Hold 3000 rpm at rated load
}
T1    [Speed Test]  @testCase
Motor [Motor]       @block

Motor -satisfy-> R1
T1    -verify->  R1
```

| Relationship | How to write it                                                             |
| ------------ | --------------------------------------------------------------------------- |
| With a kind  | `a -satisfy-> b`. Also `verify`, `deriveReqt`, `refine`, `trace` and `copy` |
| Containment  | `parent +-- child` (the circled plus is on the parent side)                 |

A relationship with a kind cannot have a label. `a --> b : <<satisfy>>`, written as a label, is treated as the same relationship.

**Find requirements with nothing satisfying or verifying them**: open the `.drawml` file and run "List Requirements" from the "…" menu at the top right or the Command Palette. A list opens to the side with what satisfies and verifies each requirement, including unsaved changes.

| Page  | Requirement id | Name            | satisfy   | verify                      |
| ----- | -------------- | --------------- | --------- | --------------------------- |
| Drive | REQ-001        | Hold speed      | M1 Motor  | T1 Speed test, T2 Load test |
| Drive | REQ-002        | Detect overheat | S1 Sensor | None                        |

Here, the diagram has no test for REQ-002 yet. Select a requirement id or name to go to the line where it is written. After adding an arrow, run the command again to update the list.

The list shows only relationships written directly in the diagram. `T1 -verify-> R1` appears for R1, but the reverse `R1 -verify-> T1`, other kinds such as `trace`, containment (`+--`) and relationships that go through another requirement do not. "None" means that the diagram has no such arrow.

Requirements and test cases placed from the SysML palette of Draw.io are read in this form too. If parts were added or removed in the diagram, the shape appears as a group that lists its parts.

### UML classes

Write one attribute or operation per line. A line with only `--` is a dividing line.

```text
Dog    [Dog]  @class {
  + name: String
  # age: int
  --
  + bark(): void
}
Animal [<<interface>>\nAnimal]  @class
```

Everything between `{` and `}` is a row of the class, so a line starting with `#` is a protected member, not a comment. Leave out the braces when there are no rows.

Adding, deleting or reordering lines does the same to the rows in the diagram, and the class stays where it is. Classes placed from the UML palette of Draw.io are read in this form too. If other shapes were mixed in, the class appears as a group that lists its parts.

### UML class relationships

Read them from left to right: `Dog -inherit-> Animal` means that Dog inherits from Animal.

```text
Animal [Animal]  @class
Dog    [Dog]     @class
Tail   [Tail]    @class

Dog -inherit-> Animal
Dog -compose-> Tail : 1
```

| Relationship | How to write it              | In the diagram                    |
| ------------ | ---------------------------- | --------------------------------- |
| Inheritance  | `child -inherit-> parent`    | Hollow triangle at the parent     |
| Realization  | `class -realize-> interface` | Dashed line and a hollow triangle |
| Aggregation  | `whole -aggregate-> part`    | Hollow diamond at the whole       |
| Composition  | `whole -compose-> part`      | Filled diamond at the whole       |

They can also be written the other way round, as in `part <-compose- whole`. Lines placed from the Draw.io palette are read in this form, in the direction they were drawn.

### ER diagrams: tables

Write one column per line. A key such as `PK`, `FK1` or `PK,FK1` at the start goes into the left cell of the row.

```text
Order [Order]  @table {
  PK  id
  FK1 customer_id
  # including tax
  total: int
}
```

- The keys are `PK` `FK` `UK` `AK` `UQ` `NN` `IX`. They can be numbered, and listed with `,` or spaces. Any other word is part of the column name
- `_` is a column without a name yet. Rows you add in Draw.io appear like this
- Lines starting with `#` are comments. Leave out the braces when there are no columns
- Adding, deleting or reordering columns does the same to the rows in the diagram, and the table stays where it is
- Arrows attached to a column in Draw.io appear as arrows between the tables. The text does not say which column, but they stay attached in the diagram. If you delete the column, they are attached to the table instead

Tables placed from the ER palette of Draw.io are read in this form too. A table with three or more cells in a row, or with other words in the left cell, appears as a group that lists its parts. Text from earlier versions that lists a table as groups still works, and rewriting it as `@table` does not change the diagram.

### ER diagrams: multiplicity

Write how many of each side there are at the two ends of the line. `Customer 1--0..* Order` means that one customer has any number of orders.

```text
Customer [Customer]
Order    [Order]
Item     [Order item]

Customer 1--0..*    Order : places
Order    1..1--1..* Item
```

| At the end | Meaning      | In the diagram         |
| ---------- | ------------ | ---------------------- |
| `1`        | One          | One bar                |
| `1..1`     | Exactly one  | Two bars               |
| `0..1`     | Zero or one  | Circle and bar         |
| `*`        | Many         | Crow's foot            |
| `0..*`     | Zero or more | Circle and crow's foot |
| `1..*`     | One or more  | Bar and crow's foot    |

You can write only one end, as in `a --0..* b`, and one more dash makes the line dashed, as in `a 1---0..* b`. Put spaces on both sides: `a --1` is an arrow to the id `1`. Lines placed from the ER palette of Draw.io are read in this form too.

### Labels at the ends of an arrow

Text at the ends of an arrow, such as role names and multiplicities in class diagrams, goes in quotes on either side of the arrow. This is the same form as class diagrams in Mermaid and PlantUML.

```text
Company "employer" -> "0..*" Person : hires
```

- You can write only one end, or combine them with the label in the middle (`: hires`). Write a quote itself as `\"`
- The text appears in the diagram as written. For crow's foot line ends in ER diagrams, leave out the quotes: `a 1--0..* b`
- In the diagram, a label closer to an end than to the middle of the line is read as an end label. If one end has several, only the one closest to the end is shown, and the others stay in the diagram
- Interface connections (`-(o-`) cannot have them

End labels are added to text from earlier versions the next time you save.

### Unattached arrows

An arrow can look as if it touches a shape without being attached to it. Such an end is written as `?`, so you can spot arrows you forgot to connect.

```text
note [No changes after the deadline]  @note
idle [Waiting for orders]

note -- ?
? -> idle : Order received
```

- Replace `?` with an id to attach that end to the shape. The line keeps its look and labels
- Replace an id with `?` to detach that end. It stays where it is drawn
- You can also add lines with `?`. The unattached end is placed near the shape, and you can move it in Draw.io
- It cannot be used with interface connections (`-(o-`)

These lines are added to text from earlier versions the next time you save. The diagram does not change.

### Other shapes: UML, electrical and more

Draw.io has many more shapes, and **drawml keeps the ones it does not know as they are**: shape, colors and size do not change, and you can still edit the label and arrows in the text. Such a node simply has no `@shape`.

You cannot create those shapes from text yet. Draw them in Draw.io, then edit the labels and arrows as text.

| Diagram                           | Editing as text | What to expect                                                                                                                                                                                                      |
| --------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| System structure, flowchart, DFD  | Works well      |                                                                                                                                                                                                                     |
| AWS, Azure                        | Works well      | Frames such as VPC are kept, but groups added in text are plain frames                                                                                                                                              |
| State machine, component, package | Works well      | Start and end points are `@start` and `@end`, and the others are `@component` and `@package`. A package with shapes inside is `group … @package { … }`. A component with shapes inside appears as an ordinary group |
| SysML requirements                | Works well      | See [how to write them](#sysml-requirement-diagrams). Callout notes appear as ordinary shapes                                                                                                                       |
| Circuit                           | Partly          | Connections are shown, but not which terminal of a part a wire is attached to                                                                                                                                       |
| Class                             | Works well      | See [classes](#uml-classes) and [relationships](#uml-class-relationships). Classes drawn as a single shape with lines inside are sections (see below)                                                               |
| ER (tables)                       | Works well      | See [tables](#er-diagrams-tables) and [multiplicity](#er-diagrams-multiplicity). With three or more cells in a row, the text is long because every row is a group                                                   |
| Blocks with sections (SysML, UML) | Partly          | Shapes divided by lines inside a label can be edited. An edit that runs across a line removes the lines, and drawml warns you                                                                                       |
| Sequence                          | Not suited      | Lifelines and messages appear. Ends not attached to a shape become `?`, and the text does not show the vertical order                                                                                               |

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

- Text can set only 17 basic shapes, 3 shapes for SysML requirement diagrams, UML classes, ER tables, and the AWS and Azure icons. See [Other shapes](#other-shapes-uml-electrical-and-more)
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
