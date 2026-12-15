---
"@jjloneman/okf-tools": patch
---

`okf check` keeps a record's sign-off when its `sources` follow a JavaScript or TypeScript module split: `T007` no longer notes a module that holds only code the record already cited, as long as the split only moved declarations. For any other split module, `T007` and `T008` now name the modules its code went to.
