# Requirement diagrams

## Checkout relationships

```mermaid
requirementDiagram
  requirement checkout_req {
    id: 1
    text: Orders must be payable online.
    risk: high
    verifymethod: test
  }
  functionalRequirement payment_req {
    id: 1.1
    text: Card payments must be authorised.
    risk: high
    verifymethod: test
  }
  element checkout_service {
    type: service
  }
  checkout_req - contains -> payment_req
  checkout_service - satisfies -> payment_req
```

Compare with [Mermaid: Requirement Diagram - With the defaults](https://mermaid.js.org/syntax/requirementDiagram.html#with-the-defaults).
Move the checkout service beside the checkout requirement. Their arrows to the payment requirement should stay distinct.

## Fields and reverse links

```mermaid
requirementDiagram
    direction LR
    functionalRequirement Retry {
        id: "PAY-1"
        text: A failed payment can be retried.
        risk: medium
        verifymethod: test
    }

    element "Checkout suite" {
        type: "test suite"
        docRef: specs/checkout
    }

    Retry <- verifies - "Checkout suite"
    style Retry stroke:#1971c2
```

Edit Retry's risk and the relationship type. Save and reopen; the changes should keep the reverse arrow notation and leave the other diagrams untouched.

Double-click Retry's title to edit it. Try the existing name Checkout suite to see the duplicate error. Then rename it to RetryPayment and verify that the reverse relationship and the authored stroke color follow the new name after download and reopen.

Draw a rectangle to add a requirement. Change its stroke color, then download and reopen the document. Delete the new requirement and verify its generated style disappears while the existing requirements and relationship remain.

## Connector bends

```mermaid
requirementDiagram
requirement A {
}
requirement B {
}
A - verifies -> B
%% graph-route [[230,30]]
%% graph-layout requirement:B 400 150
```

Select the bend and switch between Sharp, Curved, and Elbow. After download and reopen, the route should keep its style and still connect A to B with `verifies`.
