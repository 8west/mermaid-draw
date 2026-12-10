# State diagrams

## State transitions

```mermaid
---
title: Simple sample
---
stateDiagram-v2
    [*] --> Still
    Still --> [*]

    Still --> Moving
    Moving --> Still
    Moving --> Crash
    Crash --> [*]
```

Compare with **Simple sample** in [Mermaid: State diagrams](https://mermaid.js.org/syntax/stateDiagram.html#state-diagrams).

## State aliases

```mermaid
stateDiagram-v2
    state "This is a state description" as s2
```

Compare with the `as` example in [Mermaid: States](https://mermaid.js.org/syntax/stateDiagram.html#states).

## Concurrent regions

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Active
    state Active {
        [*] --> Idle
        Idle --> Running: begin
        Running --> [*]
        --
        [*] --> Listening
        Listening --> Listening: receive
    }
    state Done <<choice>>
    Active --> Done: finish
    Done --> [*]
    note right of Active : Two regions
```

Rename or move a state inside Active. Check that transitions stay connected, start/end markers remain in their own regions, and the note still belongs to Active.

## State reparenting

```mermaid
stateDiagram-v2
    state Workspace {
        direction LR
        Idle
        --
        Listening
    }
    state "Queued work" as Queued
    [*] --> Queued
    Queued --> Queued: retry
    Queued --> [*]
    note right of Queued : Keep with queue
    %% Keep this unrelated comment.
%% graph-layout state:/0/Workspace 0 0
%% graph-size state:/0/Workspace 650 420
%% graph-layout state:state:/0/Workspace/0/Idle 24 56
%% graph-layout state:state:/0/Workspace/1/Listening 24 300
%% graph-layout state:/0/Queued 730 80
%% graph-layout state:/0/start:marker 730 10
%% graph-layout state:/0/end:marker 730 220
%% graph-layout state:/0/%40note-11 730 150
```

Move Queued fully inside Workspace's upper region, then its lower region, then outside again. Its source ID, alias, self-transition, start/end transitions, and attached note must follow it. Change its label/colors and transition stroke, download, reopen, and reset styles: reparenting and text edits must remain. Transitions between ordinary states require both endpoints in the same region; move connected states together. Dashed separators split the last region, perpendicular to its flow. A separator that would split a connected pair is rejected.

## State notes

```mermaid
stateDiagram-v2
    state Panel {
        direction LR
        Waiting
        --
        Processing
    }
    Review --> Complete: approved
    note right of Complete : Keep this note
    %% Keep this unrelated comment.
%% graph-layout state:/0/Panel 0 0
%% graph-size state:/0/Panel 610 360
%% graph-layout state:state:/0/Panel/0/Waiting 240 65
%% graph-layout state:state:/0/Panel/1/Processing 240 220
%% graph-layout state:/0/Review 700 45
%% graph-layout state:/0/Complete 700 230
%% graph-layout state:/0/%40note-8 865 230
```

Select **Text**, then Alt-click (Option-click on macOS) beside Waiting at the same height and within its region. Type a note. Try adding a second note beside Review. Edit text, move the notes, and change a note's fill or outline. After download, reopen, and reset, check the text and state attachments. Delete a note or its state and check the corresponding source. Compare with [Mermaid: Notes](https://mermaid.js.org/syntax/stateDiagram.html#notes).

## Nested drop recovery

```mermaid
stateDiagram-v2
    direction LR
    state Workspace {
        state Target {
            Waiting
        }
    }
    A --> B: handoff
    %% graph-transition-style strokeColor:#1971c2
    %% Keep this comment outside both composites.
%% graph-layout state:/0/Workspace 0 0
%% graph-size state:/0/Workspace 700 480
%% graph-layout state:state:/0/Workspace/0/Target 260 100
%% graph-size state:state:/0/Workspace/0/Target 390 310
%% graph-layout state:state:state:/0/Workspace/0/Target/0/Waiting 290 300
%% graph-layout state:/0/A 810 190
%% graph-layout state:/0/B 1000 190
%% graph-style state:/0/A fill:#a5d8ff
```

Drag A into **Target** by itself. The editor should reject the move and restore A to its original position. Select A and B together, then drag them into Target. Download and reopen to check the pair's nesting and connector. Reset styles and verify that both states stay in Target.
