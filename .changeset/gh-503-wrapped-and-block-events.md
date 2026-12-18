---
"@jjloneman/okf-tools": minor
---

Accept `verified` events and lists that Prettier wrapped over several lines, and lay out each new event, and each new `generated`, as `okf.style` asks: `block` writes `by:` and `at:` on lines of their own, and `match`, the default, switches to that layout when one line would pass 80 columns, measured as Prettier measures it.
