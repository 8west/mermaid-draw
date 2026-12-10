# Entity relationship diagrams

## Order relationships

```mermaid
---
title: Order example
---
erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ LINE-ITEM : contains
    CUSTOMER }|..|{ DELIVERY-ADDRESS : uses
```

Compare with **Order example** in [Mermaid: Entity Relationship Diagrams](https://mermaid.js.org/syntax/entityRelationshipDiagram.html#entity-relationship-diagrams).

## Attributes and subgraphs

```mermaid
erDiagram
    direction LR
    subgraph SALES [Sales]
        CUSTOMER["Customer account"] {
            int id PK
            string? email UK "Contact address"
        }
        subgraph ORDERS [Orders]
            ORDER {
                int id PK
                int customerId FK
            }
        end
        CUSTOMER ||--o{ ORDER : places
    end
    ORDER }o..|| CHANNEL : uses
```

Enlarge Orders to make room, then drag the entire Customer account box inside it. Download, reopen, reset styles, and drag it back into Sales or out to the root. Check that the alias, keys, attribute comment, and both relationships survive.

## Entities declared by a relationship

```mermaid
erDiagram
    direction LR
    subgraph SALES [Sales]
        "Buyer account" }o..|| CHANNEL : "uses"
        %% graph-transition-style strokeWidth:4
        %% graph-route [[200,130]]
    end
    subgraph SUPPORT [Support]
        AGENT
    end
%% graph-size entity:SUPPORT 420 340
```

Drag Buyer account into Support. Channel should stay in Sales, with the original relationship, bend, and cardinalities between them.

Reopen the original example and drag the Sales border so the whole box fits inside Support, to the right of Agent. Buyer account, Channel, and their connector bend should move with Sales. Download and reopen the diagram, then reset styles and check that Sales stays nested under Support.

## Relationship labels and styling

```mermaid
erDiagram
    direction LR
    "Buyer account" ||..o{ ORDER : "places"
    %% graph-route [[254,24]]
    ORDER ||--|{ LINE_ITEM : contains
    %% Keep this unrelated comment.
%% graph-layout entity:Buyer%20account 0 0
%% graph-layout entity:ORDER 350 0
%% graph-layout entity:LINE_ITEM 700 0
```

Double-click **places** to edit the relationship label. Select the connector and change its stroke color, width, or pattern. Download and reopen to check the edited label, stroke, and saved route. **Reset styles** should restore the original dashed connector while retaining the edited label, its cardinalities, and the neighboring relationship.

## Relationship creation and cardinality

```mermaid
erDiagram
    direction LR
    BUYER["Buyer account"]
    ORDER ||..o{ LINE_ITEM : contains
    %% graph-transition-style strokeWidth:3
    %% graph-route [[584,24]]
    %% Keep this unrelated comment.
%% graph-layout entity:BUYER 0 0
%% graph-layout entity:ORDER 350 0
%% graph-layout entity:LINE_ITEM 700 0
```

Draw an arrow from Buyer account to Order. Under **Arrowheads**, use **Circle (outline)** at the start for zero or one and **Crow's foot (many)** at the end for zero or more. Change the stroke, download, and reopen. Delete the new relationship and verify that the two entities, the adjacent relationship and its formatting, and the surrounding Markdown are preserved.
