---
"@jjloneman/okf-tools": patch
---

Read the rest of CommonMark's HTML blocks, GitHub's footnotes and a table's heading as GitHub shows them, the same way in `W115`, `H014`, `okf format`, `okf mv`, `okf migrate` and `T006`. A `<pre>`, `<script>`, `<style>` or `<textarea>` block now ends at its closing tag, not at a blank line, and `<?`, `<!X` and `<![CDATA[` start a block too; its lines are code, the one that ends it whole, so a link or an issue number in it is left alone, and a change to its spacing counts as an edit. A footnote right after a line of text now starts one, so the lines indented under it are read as text, not code, and a line that looks like a link reference definition right above a one-column table's `| - |` row is the table's heading. `H014` and `okf format` no longer take a `#N` in a definition's title on a line of its own for an unlinked issue.
