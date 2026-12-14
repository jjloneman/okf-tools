---
"@jjloneman/okf-tools": patch
---

Skip `T007` for a cited module whose named imports moved within a split: a group of modules that hold the same top-level declarations at both commits, split differently, such as a module split in two or a helper moved into a module that was already there. Each module must be whole declarations, each the same tokens apart from layout with each name it uses meaning the same, and `export` may be added to one but not taken off; a header comment, the order of the declarations and where the group's modules stand among the imports don't count. In a history with no merge, a file the comparison at the record's newest re-stamp or sign-off doesn't clear is judged a commit at a time too, so a later edit to the moved code no longer notes every caller's record, for a module moved whole as well.
