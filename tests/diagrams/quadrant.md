# Quadrant chart examples

## Campaign reach and engagement

```mermaid
quadrantChart
    title Reach and engagement of campaigns
    x-axis Low Reach --> High Reach
    y-axis Low Engagement --> High Engagement
    quadrant-1 We should expand
    quadrant-2 Need to promote
    quadrant-3 Re-evaluate
    quadrant-4 May be improved
    Campaign A: [0.3, 0.6]
    Campaign B: [0.45, 0.23]
    Campaign C: [0.57, 0.69]
    Campaign D: [0.78, 0.34]
    Campaign E: [0.40, 0.34]
    Campaign F: [0.35, 0.78]
```

[Mermaid quadrant chart example](https://mermaid.js.org/syntax/quadrantChart.html#quadrant-chart)

Drag Campaign A into another quadrant. Its dot should move with its label, and only its coordinates should change. Double-click its label to enter the group, then double-click again to rename it. Download and reopen to verify both changes.

## Impact and effort

```mermaid
quadrantChart
    title Engineering priorities
    x-axis Low effort --> High effort
    y-axis Low impact --> High impact
    quadrant-1 Plan
    quadrant-2 Prioritize
    quadrant-3 Optional
    quadrant-4 Defer
    %% Keep the neighboring points
    Caching: [0.25, 0.25]
    "Retry: service" : [ 0.72 , 0.74 ]
```

Drag Caching toward the top right and rename it. Verify the axes, comment and neighboring point are unchanged.
