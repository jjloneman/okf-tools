---
"@jjloneman/okf-tools": patch
---

`okf diff`, and the interactive `okf verify`, follow a record moved with no change back to its sign-off at its old path, as `okf check` does, so the move is no longer taken for the sign-off and an edit made before it still shows; when git can't pair the old path with the new one, the whole record is shown
