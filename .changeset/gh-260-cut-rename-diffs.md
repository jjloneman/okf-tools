---
"@jjloneman/okf-tools": patch
---

`okf check` reads the working tree once to follow renamed sources, rather than once for each record's re-stamp, so following them costs one scan of a large repo's files rather than one for each re-stamp, about 0.1 seconds each in a 100,000-file repo.
