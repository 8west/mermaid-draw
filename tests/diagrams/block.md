# Block diagram examples

## Simple blocks

```mermaid
block
  a b c
```

[Mermaid simple block example](https://mermaid.js.org/syntax/block.html#simple-block-diagrams)

Drag `a` onto `b` to swap them. Rename `a` on the canvas and verify its source ID stays `a`.

## Column spans

```mermaid
block
  columns 3
  a["A label"] b:2 c:2 d
```

[Mermaid column span example](https://mermaid.js.org/syntax/block.html#spanning-multiple-columns)

Rename `b` or drop it onto a sibling. The source declaration should keep its `:2` span.

## Service grid

```mermaid
block
    columns 3
    entry["Web client"]:3
    block:backend:2
        columns 2
        api["API"] worker["Worker"]
        %% Keep this comment inside the backend
    end
    store["Database"]
    entry -- "requests" --> api
    api --> store
    worker -.-> store
```

Swap API and Worker inside the backend. Double-click a block or the requests label to edit it. Drop the backend outline onto Database to reorder the outer grid and verify its children, span, comment, and links stay with it. Download and reopen to compare source and canvas.

Draw a rectangle inside the backend to append a block there. Draw an arrow from API to the new block. Download and reopen to verify that the new statements are inside the backend and the original spans and links are intact.
