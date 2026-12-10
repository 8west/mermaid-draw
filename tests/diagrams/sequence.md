# Sequence diagrams

## Explicit participants

```mermaid
sequenceDiagram
    participant Alice
    participant Bob
    Bob->>Alice: Hi Alice
    Alice->>Bob: Hi Bob
```

Compare the participant order with [Mermaid: Participants](https://mermaid.js.org/syntax/sequenceDiagram.html#participants).

## Actors

```mermaid
sequenceDiagram
    actor Alice
    actor Bob
    Alice->>Bob: Hi Bob
    Bob->>Alice: Hi Alice
```

Compare with [Mermaid: Actors](https://mermaid.js.org/syntax/sequenceDiagram.html#actors).

## Message order and notes

```mermaid
sequenceDiagram
    actor C as Customer
    participant S as Shop
    C->>S: Place order
    Note over C,S: Checkout
    S-->>C: Order confirmed
```

Double-click a participant, message, or note to edit its text. Drag the reply above the request; check the source order, participant IDs, and dashed return arrow.
Move and color a participant, then save and reopen. **Reset styles** should clear colors and positions without undoing text edits or reordering.

## Activations

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    C->>S: Login
    activate S
    S-->>C: Token
    deactivate S
    C->>+S: Fetch
    S-->>-C: Data
```

Each activation draws a narrow locked bar on the server lifeline. Edit a message label and check that `activate`, `deactivate`, `+`, and `-` stay in source. Reorder messages and check the activation lines follow their message; a reorder that leaves an activation unbalanced is rejected. Compare with [Mermaid: Activations](https://mermaid.js.org/syntax/sequenceDiagram.html#activations).

## Loops

```mermaid
sequenceDiagram
    Alice->John: Hello John, how are you?
    loop Every minute
        John-->Alice: Great!
    end
```

Check that the frame contains only the reply and that both connectors have plain ends. Edit the loop label and compare with [Mermaid: Loops](https://mermaid.js.org/syntax/sequenceDiagram.html#loops).

## Nested loop and alternatives

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Service
    loop Retry request
        C->>S: Send request
        %% Keep this comment in the loop
        S-->>C: Acknowledge
        alt Service is ready
            C->>S: Get result
            activate S
            S-->>C: Return result
            deactivate S
        else Try again
            S-->>C: Retry later
        else Give up
            Note over C,S: Contact support
        end
        C->>S: Record attempt
    end
    S-->>C: Finish
```

Edit a condition and drag **Acknowledge** above **Send request**. Try dragging **Retry later** above its `else` divider. It should stay in its branch. Download and reopen to check the edited text, message order, nested frame, and branch dividers. Compare the branch syntax with [Mermaid: Alt](https://mermaid.js.org/syntax/sequenceDiagram.html#alt).

## Optional and parallel work

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Service
    opt Report progress
        par Read status
            C->>S: Request status
            S-->>C: Return status
        and Write audit log
            C->>S: Log status
        end
    end
```

Edit the optional condition and both parallel branch labels. Reorder the first branch's messages. Try dragging **Log status** above the `and` divider and verify the source keeps it in its branch.

## Critical work and participant lifetimes

```mermaid
sequenceDiagram
    box Aqua Clients
        participant U as User
    end
    participant S as Service
    autonumber 4 2
    critical Handle event
        U<<->>S: Sync
    option Recover
        U--xS: Drop event
    end
    create actor W as Worker
    S->>W: Start worker
    break Stop processing
        W--)S: Notify service
    end
    destroy W
    W-->>S: Done
    autonumber off
    S-->>U: Report result
    S()->>()U: Confirm delivery
    autonumber
    U->>S: Acknowledge result
```

Edit the participants' aliases, the box title, and the fragment labels. Worker appears at its creation message and its lifeline stops at **Done**. Numbering starts at 4 and increases by 2. Two messages hide their numbers before numbering resumes at 18.

## Half-arrow messages

```mermaid
sequenceDiagram
    participant A as Alice
    participant B as Bob
    A -|\ B: Top
    A --|/ B: Bottom dotted
    A /|- B: Reverse top
    A \|-- B: Reverse bottom dotted
    A -\\ B: Top stick
    A --// B: Bottom stick dotted
    A //- B: Reverse top stick
    A \\-- B: Reverse bottom stick dotted
```

Edit a message label. Each visible half-arrow should keep its direction and stroke style through download and reopen.
