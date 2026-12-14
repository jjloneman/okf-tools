---
"@jjloneman/okf-tools": minor
---

Show each record's title in the sign-off comment's rows: the title, read at the pull request's head, is the row's link into the diff, then the path, then where the record stands; a record with no title, or one the pull request doesn't change, is listed by its path as before. `okf review-comments` now reads each linked record through GitHub's contents API, and a read GitHub fails posts `📝 OKF drafts` as `error`, as its other reads do. `/okf leave-draft` keeps working on comments an older okf-check wrote, but an older okf can't find a titled row, so update `okf-sign-off.yml`'s `okf-version` with `okf-check.yml`'s.
