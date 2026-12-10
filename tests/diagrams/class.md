# Class diagrams

## Class declarations

```mermaid
classDiagram
    class Animal
    Vehicle <|-- Car
```

Compare with [Mermaid: Define a class](https://mermaid.js.org/syntax/classDiagram.html#define-a-class).

## Composition and members

```mermaid
classDiagram
    class Order["Purchase Order"] {
        +String number
        +submit() void
    }
    class Item {
        +String name
    }
    Order "1" *-- "1..*" Item : contains
```

Edit the class alias, members, and relationship label. Drag Purchase Order twice, then Item. Check that the line, label, and multiplicities follow each move. Save and reopen, then reset styles; the text edits, class IDs, and composition operator should survive.

## Standalone and attached notes

```mermaid
classDiagram
    note "Overview"
    class Book {
        +String title
    }
    note for Book "First<br>Second"
    note for Book "First<br>Second"
```

For each note, edit its text, drag twice, and change fill and stroke without reselecting. Try the fill pattern, stroke width and pattern, roughness, opacity, corners, font, and alignment. Save and reopen. The two identical notes should keep independent formatting; reset should preserve text and class attachments.

## Create and connect classes

```mermaid
classDiagram
    class Catalog
    class Product
    Catalog "1" *-- "0..*" Product : contains
    %% Keep composition and multiplicities
```

Draw a rectangle below the classes to add a class and draw an arrow between the new class and Product. Download and reopen. Delete the new association, then delete the new class. The existing composition and multiplicities should survive both edits.

## Nested namespaces

```mermaid
classDiagram
    namespace Platform {
        namespace Services["Service layer"] {
            class Worker {
                +run()
            }
        }
    }
    namespace Platform.Data {
        class Repository
    }
    Worker --> Repository
```

Rename **Service layer**, drag its outline to move Worker, and draw a class inside the namespace. Reopen to check that the new class is declared inside `Services` and the connection still targets Repository.
