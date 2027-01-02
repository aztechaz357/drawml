# Syntax

English | [日本語](syntax.ja.md)

How to write a `.drawml` file. To install and use drawml, see the [README](../README.md).

## Overview

| Element            | How to write it                                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Node               | `id [Label]`, or `id [Label] @cylinder` to set a shape                                                                       |
| Group              | `group id [Label] { … }` (groups can be nested). For a UML package, `group id [Label] @package { … }`                        |
| Arrow              | `a -> b : Label`. Also `<-`, `<->` and `--` (no arrowhead). Add one more dash for a dashed line: `-->`, `<--`, `<-->`, `---` |
| Interface          | `a -(o- b : Label`: `a` requires (half circle) and `b` provides (circle). The reverse is `a -o)- b`                          |
| Multiplicity (ER)  | `a 1--0..* b`. See [ER diagrams](#er-diagrams-multiplicity)                                                                  |
| End labels         | `a "1" -> "0..*" b : Label`. See [Labels at the ends of an arrow](#labels-at-the-ends-of-an-arrow)                           |
| Unattached ends    | `a -> ?`. See [Unattached arrows](#unattached-arrows)                                                                        |
| Colors             | `id [Label] @cylinder @fill(red)`. See [Colors](#colors)                                                                     |
| DFD shapes         | `id [Label] @dfd.store` and others. See [Data flow diagrams](#data-flow-diagrams)                                            |
| Electrical symbols | `id [Label] @electrical.resistor` and others. See [Electrical symbols](#electrical-symbols)                                  |
| Collapsed shapes   | `id [Label] @rounded @collapsed`. See [Collapsed shapes](#collapsed-shapes)                                                  |
| Requirement        | `id [Name] @requirement { … }`. See [SysML requirement diagrams](#sysml-requirement-diagrams)                                |
| Class              | `id [Name] @class { … }`. See [UML classes](#uml-classes)                                                                    |
| ER table           | `id [Name] @table { … }`. See [ER diagrams: tables](#er-diagrams-tables)                                                     |
| Arrow to a column  | `orders.user_id 0..*--1 users.id`. See [ER diagrams: arrows to columns](#er-diagrams-arrows-to-columns)                      |
| Copy of a shape    | `id [Label] @like(other_id)`. See [Copies of a shape](#copies-of-a-shape)                                                    |
| Page               | A heading: `=== Name`. See [Pages](#pages)                                                                                   |
| Line break         | `\n`                                                                                                                         |
| Backslash          | `\\`, as in `C:\\new`                                                                                                        |
| Comment            | `#` at the start of a line                                                                                                   |

## Ids and groups

- An id can use letters (including non-English ones), digits, `_`, and `-` in the middle. It cannot start or end with `-`, or have two in a row
- A group's `[Label]` can be left out. `group backend { … }` uses the id, `backend`, as the label
- To put a shape defined on another line in a group, write just its id inside the group. A shape can be in only one group

```text
api [API]

group backend {
  api
  db [Orders]  @cylinder
}
```

## Shapes

Basic shapes: `rect` `rounded` `ellipse` `diamond` `hexagon` `cylinder` `cloud` `actor` `document` `note` `text` `start` `end` `package` `component` `subprocess` `parallelogram` `triangle` `manual_input` `double_ellipse`

The names of all shapes and icons are in the [full list](https://aztechaz357.github.io/drawml/shapes.html).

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

## Data flow diagrams

The shapes in the "Data Flow Diagram" palette of Draw.io have names.

| Name              | Shape                                                   |
| ----------------- | ------------------------------------------------------- |
| `@dfd.store`      | Data store with lines only at the top and bottom        |
| `@dfd.open_store` | Data store open at the right                            |
| `@dfd.store_id`   | Data store with an ID field                             |
| `@dfd.external`   | External entity, a box with an ID field at the top left |
| `@dfd.start`      | Start or end                                            |
| `@dfd.archive`    | Final report or archive                                 |
| `@dfd.check`      | Check                                                   |
| `@dfd.loop`       | Loop                                                    |

Use `@ellipse` or `@rounded` for a process, `@double_ellipse` for the double circle in the palette, and `@manual_input` for an order or command.

```text
customer [Customer]       @dfd.external
order    [Receive order]  @ellipse
orders   [Orders]         @dfd.store

customer -> order : order
order -> orders : order details
```

- The ID of an external entity, "Id" at first, is not in the text. Change it in Draw.io. It stays when you change the name or color in the text
- The label of `@dfd.store_id` starts in the ID field at the left
- Existing text gets the names on the next save, and the diagram does not change. Text that has an external entity as a `group` keeps working

## UML packages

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

## Colors

To color a shape, write `@fill(color)` after its form. For example, use red for what changes and gray for external systems.

```text
web   [Web]
api   [API]    @rounded @fill(red)
cache [Cache]  @cylinder @fill(#0f62fe)

group vendor [External] @fill(gray) {
  pay [Payment]
}

web -> api
api -> cache
api -> pay
```

- The colors with names are those in the Draw.io palette: `red` `orange` `yellow` `green` `blue` `purple` `gray`. The fill and the border become the pair used there
- Write any other color as a value, such as `#0f62fe` or `#06f`. This changes the fill
- Removing it returns the shape to its original look, with no color
- Colors filled in Draw.io appear in the text on the next save too, by name if they are in the palette and as a value if not
- A border color you chose yourself stays when the fill changes. Border and text colors are not shown in the text
- White, and fills with separate colors for light and dark mode, are not shown in the text. They stay in the diagram as they are
- Write the form, `@fill(…)` and `@collapsed` in this order
- Icons and start and end points cannot have it, because their color is part of the shape

Text made with an earlier version gets `@fill(…)` on the next save if the diagram has filled shapes. The diagram does not change.

## Collapsed shapes

A shape collapsed in Draw.io (one with ⊞) has `@collapsed` after its shape. Add or remove it to collapse or expand the shape in the diagram.

```text
plan [Plan]  @rounded @collapsed
cost [Cost]  @rounded

group backend [Backend] @collapsed {
  api [API]
}

plan -- cost
```

- Shapes such as mind map topics hide the shapes and lines their arrows lead to. The text still shows them all
- Groups, classes and tables shrink their frame and hide what is inside. They return to their size when expanded. Other shapes do not move

Text made with an earlier version gets `@collapsed` on the next save if the diagram has collapsed shapes.

## Pages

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

## AWS and Azure icons

Write `@aws.` or `@azure.` and the service name. About 1,000 icons are available. In VS Code, type `@` to search them, or see the [full list](https://aztechaz357.github.io/drawml/shapes.html).

```text
group vpc [VPC] {
  fn [Order Function]  @aws.lambda
  db [Orders]          @aws.dynamodb
}

fn -> db
```

Draw.io draws the icons. drawml only writes their names into the diagram, so an older Draw.io may show the newest icons as a plain colored square.

## Electrical symbols

Write `@electrical.` and the name of the symbol. About 400 symbols from the "Electrical" palettes of Draw.io have names. In VS Code, type `@` to search them, or see the [full list](https://aztechaz357.github.io/drawml/shapes.html#electrical).

```text
bat [9V]    @electrical.battery
sw  [SW1]   @electrical.single_switch_off
r1  [330Ω]  @electrical.resistor_2
d1  [D1]    @electrical.led

bat -- sw
sw -- r1
r1 -- d1
```

- Numbers tell different drawings of the same part apart: `resistor_1` is a box and `resistor_2` is a zigzag. Without the number, as in `@electrical.resistor`, the first one is used
- Switches end with their state, as in `single_switch_on` and `single_switch_off`. Changing the name opens or closes the switch
- `@fill(red)` colors a symbol. Symbols made only of lines, such as `resistor_2`, change only the color of the lines
- The text shows which parts are connected, but not which terminal a wire is attached to. A wire added in the text goes to the side of the symbol, so move its end to the terminal in Draw.io if needed
- Existing text gets the names on the next save, and the diagram does not change

## SysML requirement diagrams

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

Requirements and test cases placed from the SysML palette of Draw.io are read in this form too. If parts were added or removed in the diagram, the shape appears as a group that lists its parts.

## UML classes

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

## UML class relationships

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

## ER diagrams: tables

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
- To attach an arrow to a column, see [ER diagrams: arrows to columns](#er-diagrams-arrows-to-columns)

### Separate cells for types and notes

To put types and notes in cells of their own, separate them with `|` with a space on both sides. A row can have any number of cells.

```text
orders [Orders]  @table {
  PK id       | int  | order number
  FK1 user_id | int  | who ordered
  memo        | text
  kind        | a \| b
}
```

- Empty cells at the end of a row can be left out. A row such as `memo` above still gets as many cells as the other rows, with the same widths
- Write `_` for an empty cell in the middle, as in `name | _ | note`
- Inside a cell, write `\|` for a `|` with spaces around it. Without spaces, as in `a|b`, it needs nothing. A line break is `\n`
- If a line has more cells than the table, every row gets the new cells and the table grows to the right. Shapes on the right do not move. If they overlap, move them in Draw.io or rearrange the page
- Removing cells from the text leaves empty cells in the diagram. Delete them in Draw.io if you want them gone
- If the left cells have words other than keys, a table with three or more cells is read with the left cell as the name

In earlier versions, `type: string | null` was all in one cell. Such a line becomes `type: string \| null` on the next save, and the diagram does not change.

Tables placed from the ER palette of Draw.io are read in this form too. A table whose rows have different numbers of cells, with merged cells, without a title, or with two cells and words other than keys on the left, appears as a group that lists its parts. Text from earlier versions that lists a table as groups still works, and rewriting it as `@table` does not change the diagram.

## ER diagrams: arrows to columns

To show which columns are related, as with a foreign key, write the id of the table and the name of the column joined with a dot. In the diagram, the line is attached to the row of that column.

```text
users  [Users]  @table {
  PK id
  name: text
}
orders [Orders]  @table {
  PK  id
  FK1 user_id: int
  FK2 agent_id
}

orders.user_id 0..*--1 users.id : places
orders         -> users
```

- Write only the name of the column, without a key such as `PK` and without the type after `:`
- Put a name with spaces or symbols in double quotes, as in `orders."user id"`. If columns share a name, add the order from the top to the second and later ones, as in `orders.id#2`
- You can name a column at one end only. An end without a column is attached to the table itself
- Changing the column changes only the row the line is attached to. The look and labels of the line stay
- A column that is not in the table is an error. When you delete a column in the text, change the arrows that name it too
- Rename a column with Rename Symbol (F2) in VS Code to change the arrows with it. Renaming it in Draw.io updates the arrows too
- Typing `orders.` lists the columns
- Interface connections (`-(o-`) cannot be attached to a column

Arrows attached to a column in Draw.io appear in this form too. Text from earlier versions gets the columns on the next save, and the diagram does not change.

## ER diagrams: multiplicity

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

## Labels at the ends of an arrow

Text at the ends of an arrow, such as role names and multiplicities in class diagrams, goes in quotes on either side of the arrow. This is the same form as class diagrams in Mermaid and PlantUML.

```text
Company [Company]
Person  [Person]

Company "employer" -> "0..*" Person : hires
```

- You can write only one end, or combine them with the label in the middle (`: hires`). Write a quote itself as `\"`
- The text appears in the diagram as written. For crow's foot line ends in ER diagrams, leave out the quotes: `a 1--0..* b`
- In the diagram, a label closer to an end than to the middle of the line is read as an end label. If one end has several, only the one closest to the end is shown, and the others stay in the diagram
- Interface connections (`-(o-`) cannot have them

End labels are added to text from earlier versions the next time you save.

## Unattached arrows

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

## Copies of a shape

To add more of the same shape, draw one in Draw.io and copy its look with `@like(id)`. This also works for shapes that have no name in the text.

```text
r1 [R1]
r2 [R2]  @like(r1)
r3 [R3]  @like(r1)

r1 -- r2
r2 -- r3
```

- When you save, shapes with the same form, size and colors are created, and `@like(r1)` disappears from the text. If the shape has a name, it is replaced with that name, such as `@cylinder`, and a filled shape gets `@fill(red)`. To change only the color, write `@like(r1) @fill(blue)`
- Changing or deleting the original later does not affect the copies
- On a shape that is already in the diagram, it changes the look and size, and keeps the center and the label
- The original must be a shape in the text of the same page. Groups, requirements, classes and tables cannot be copied

Shapes not covered here stay in the diagram as they are. See [what to expect for each kind of diagram](../README.md#other-shapes-uml-and-more).
