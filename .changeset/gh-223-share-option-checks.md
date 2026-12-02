---
"@jjloneman/okf-tools": patch
---

A flag's value of `-h` or `--help`, such as `--reason -h`, is now a usage error that says to write `--reason=-h`, instead of printing the help and exiting `0`; `okf guide` and `okf sign-off` now say "takes no paths" for a path, as the other commands do, and `okf deprecate` refuses a `--superseded-by` on two lines, worded as `okf new` and `okf touch` word their text flags.
