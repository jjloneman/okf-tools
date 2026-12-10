# 🤖 AGENTS.md

Conventions for any AI agent (or human) working in this repo. Read top to bottom before editing.

## 🎯 Purpose of this repo

`@jjloneman/okf-tools` is a small, public npm package of tools for [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) bundles. It ships one binary, `okf`, whose first argument names a command: `okf verify`, which signs records off, with `okf-verify` kept as its alias; `okf diff`, which shows what changed since a sign-off; `okf init`, which writes the config, a block of agent rules, the okf skills, and the `.gitattributes` lines that turn the merge driver on, and sets the driver in the clone's git config, and under `--claude-hook` adds `okf hook` to `.claude/settings.json`; `okf hook`, the Claude Code hook that shows an agent what `okf check` finds in a record it just wrote; `okf status`, which reports where every record stands and writes nothing; `okf guide`, which prints the guidance for agents from the installed version; `okf index`, which syncs each `index.md` from its records' frontmatter; `okf tags`, which lists every tag with its record count; `okf new` and `okf touch`, which scaffold a draft record and re-stamp an edited one's `generated`, both from the clock; `okf deprecate`, which retires records as `status: deprecated`, naming the record that replaces them; `okf mv`, which moves a record within its bundle and rewrites every link to it; `okf merge-driver`, the git merge driver that merges a record whose only conflict is its sign-off stamps, re-stamped as changed; `okf migrate`, which moves a v0.1 or v0.2 bundle to v0.3; `okf check`, which reports problems against the spec's rules and whether each sign-off still holds, and writes nothing; `okf review-comments`, which posts a pull request's drafts as review comments for the reusable workflow; `okf sign-off`, which signs a pull request's drafts off for the person who asked, from the reusable `okf-sign-off.yml` workflow; and `okf format`, the same as `okf check --fix`, which first fixes the house-rule findings that have one obvious fix (see [README.md](README.md)).

- **Interactive by default.** Without `--yes`, it prompts in a terminal and refuses to start without one.
- **`--yes` runs without prompts**, but only against an explicit selection: `--changed`, or named record paths. `--yes` alone is a usage error.
- **Verification is the person's call.** An agent runs `--yes` only when the person has asked it to verify those records, naming the files rather than passing `--changed` unless they asked for all of them. Never verify a record as a side effect of drafting or editing it.
- **It never pushes and never passes `--no-verify`** to git, in either mode.
- **Spec links are permalinks to commit `527e81a` of `open-knowledge-format/open-knowledge-format`**, the v0.3 text okf-tools follows, which the README names. Never link the spec by branch, since it has moved homes twice; a new pin changes every link at once.

## 🗂️ Project layout

- `src/` — the package, one concern per file, each with its `*.test.ts` beside it, but `cli/context.ts`, `cli/run-command.ts` and the runners in `cli/` that other tests reach through `run`: `cli.test.ts`, or the command's own test, such as `diff.test.ts` and `status.test.ts`.
  - `okf-bin.ts` and `bin.ts` — the `okf` and `okf-verify` entries, each calling `start` in `start.ts`, which reads the process, calls `run`, and sets the exit code.
  - `cli.ts` — `run`: reads `okf`'s command (`okf-verify` goes straight to `verify`), then dispatches to its runner in `cli/`, for `okf check` (and `okf format`, as `okf check --fix`), `okf deprecate`, `okf diff`, `okf hook`, `okf index`, `okf merge-driver`, `okf migrate`, `okf mv`, `okf new`, `okf review-comments`, `okf sign-off`, `okf status`, `okf tags`, `okf touch`, or `okf verify`, hands `okf guide` and `okf init` their arguments, or prints `okf --version`. It loads only the runner of the command that runs, each with a dynamic `import()` in its own branch, so keep every runner, `guide.ts` and `init.ts` out of its static imports. It never throws, and prints a runner that fails to load as an error.
  - `cli.test.ts` — `run`'s own tests, and the tables that run several commands the same way: `okf index` and `okf tags`, and `okf new`, `okf deprecate`, and `okf touch`.
  - `cli/` — each command's runner, one file per command, named as in `options/`, with any tests of its own beside it: its runner, such as `runStatusCommand`, parses the command's arguments, prints its usage for `--help` or a usage error, builds its context, and runs it, through `run-command.ts`; a new command adds its file and its line in `cli.ts`.
    - `run-command.ts` — the steps the runners share: `answerRefusal`, which every runner's `--help` and usage error go through, as do `okf guide`'s, `okf init`'s and `run`'s own; and `runParsedCommand`, which a runner that builds a context is a call to: it parses, answers a refusal, builds the context, and runs the command, printing why when the context fails or anything throws. It imports nothing but `exit-codes.ts`, `output.ts` and types, so a runner with no context, such as `okf merge-driver`'s, loads no config or git code through it.
    - `context.ts` — `CommandParams`, what most runners take, and the context they build: `buildContext` resolves the repo, config, bundles, and signer as a `RunContext`, `shouldCommit` and `staleIn` left out by a read-only command, and `buildBundleContext`, for `okf check`, `okf deprecate`, `okf index`, `okf migrate`, `okf mv`, `okf new`, `okf tags`, and `okf touch`, which need no signer, only the repo, config, and bundles, as a `BundleContext`; its halves, `readRepoConfig` and `resolveBundleContext`, serve `okf hook`, which finds its repo from the file it checks.
    - `verify.ts` — `runVerify`, the verify command's runner, which runs a verify mode, or `revoke.ts`'s `runRevoke` under `--revoke`; its tests span `verify.test.ts`, `verify-changed.test.ts`, `verify-commit.test.ts`, `verify-paths.test.ts`, and `verify-revoke.test.ts`.
  - `guide.ts` — `okf guide`, and the text it prints: the record rules, `RECORD_RULES` and `RECORDS_INTRO`, which the agent block is built from, ending with `tag-rules.ts`'s `TAG_RULES`, each command with when an agent may run it, and each skill from `skills.ts`. A new command adds its line there; a test fails until it does.
  - `init.ts` — `okf init`: plans the `okf` block of `package.json`, the agent block in each instruction file, each skill's `.claude/skills/<name>/SKILL.md`, and `.gitattributes`, then writes them all and sets the clone's git config, or with `--check` only reports. It never throws.
    - `init-merge.ts` — its merge-driver half: plans `.gitattributes` with `gitattributes.ts`, the pure rewrite of the okf lines between `# okf:start` and `# okf:end`, and checks or sets the clone's `merge.okf.name` and `merge.okf.driver`, which `merge-config.ts` plans, running okf as the clone has it.
    - `init-config.ts` — `planConfig`, the `okf` block of `package.json`: the flags over what's there.
    - `init-hook.ts` — its Claude Code half, under `--claude-hook`: plans or checks `.claude/settings.json` with `okf hook` as a `PostToolUse` hook, found again by the `HOOK_MARKER` comment its command ends with, and builds that command, running okf as `merge-config.ts`'s `findSourceEntry` says.
    - `repo-file.ts` — `readRepoFile`, which reads a file `okf init` may write, refusing one reached through a symlink to outside the repo.
  - `tag-rules.ts` — `TAG_RULES`, how an agent chooses and writes a record's tags, quoted word for word by the record rules and the okf-record skill, whose tag audit it guides.
  - `restamp-exceptions.ts` — the edits that keep a record's `generated` and `status`, a change to `tags` alone, the reorders, and a `sources` path, in its entry's `resource` and `title`, that follows its file's rename with no change but where a module's imports come from, as the phrases `RESTAMP_EXCEPTIONS`, `OWNED_RESTAMP_EXCEPTIONS` and `RESTAMP_OTHER_EDITS`, which the record rules, `TAG_RULES` and the okf-record skill quote, so a new exception changes every shipped copy at once; the README and the records stay prose. `listExceptions` and `listReorders` join any non-empty list of entries, and the list is built with `tags` first and alone, then the reorders, then the rename, as `TAG_RULES` assumes.
  - `skills.ts` — `SKILLS`, the text of the okf-architecture, okf-record, and okf-review Agent Skills `okf init` installs, and `judgeSkill`, which says whether an installed copy is current, stale, missing, or someone else's, by its marker line. A skill never writes `verified` or a timestamp, and the record skill points at upstream's okf-generate for content rules (see [Which skills okf-tools ships](docs/decisions/skills.md)).
  - `json-member.ts` — `writeJsonMember`: replaces only one top-level member of a JSON file by position, such as `package.json`'s `okf` or `.claude/settings.json`'s `hooks`, keeping every other byte.
  - `hook.ts` — `okf hook`: reads the JSON Claude Code sends a `PostToolUse` hook on stdin, which `cli/hook.ts` reads from the process's stdin, runs `okf check`'s rules on the file the tool wrote when it's in a bundle, reading only that file's cited sources' history through `check-read.ts`, and returns the errors and warnings but the draft rule's as the agent's `additionalContext`, for `cli/hook.ts` to print; it skips a file in another repo than `$CLAUDE_PROJECT_DIR`'s, and never blocks.
  - `agent-block.ts` — the agent block's text, `AGENT_BLOCK`, built from `guide.ts`'s rules, which the README's Agents section quotes word for word (a test checks it), and the pure logic that finds the markers and rewrites only what's between them; `findMarkedBlock` finds any pair of marker lines, for the tag index too, and `writeMarkedBlock` writes one, for `.gitattributes` too.
  - `options/` — `okf`'s commands, one file per command, each with its options type, its usage text, and the parser that says which combinations are valid; a new command adds its file and its line in `index.ts`.
    - `index.ts` — `OKF_COMMANDS`, `OKF_USAGE`, and `parseCommand`, which reads `okf`'s first argument; `okf index`'s own file is `index-command.ts`.
    - `shared.ts` — `ParsedArgs`, the result every parser returns; `readCommandLine`, which runs a strict `parseArgs` over a command's flags and answers `--help` and a refused flag; and the checks several commands share, such as `findBundlesProblem`.
    - `check.ts` holds `okf format`'s usage and parser too, since it takes `okf check`'s flags; `verify.ts` holds the verify command's, under `okf verify` and the `okf-verify` alias; `check.ts` and `tags.ts` take their formats from `status.ts`, through `readStatusFormat`.
  - `config.ts` — reads the `okf` block of `package.json`, `okf.rules` through `house-rules-config.ts`, and merges the flags over it.
  - `interactive.ts` and `non-interactive.ts` — the two verify modes; `non-interactive.ts`'s `reportOutcome` prints what a `--yes` run's write and commit did, or under `--dry-run` would do, for `revoke.ts` too.
    - `apply.ts` — the sign-off's plan and write: `applyVerification` checks nothing changed on disk, edits, writes and commits, and `previewVerification` and `previewCommit` make the same checks for `--dry-run` and write nothing; `uncommitted-sign-offs.ts` finds the sign-offs a rejected commit left on disk.
  - `revoke.ts` — `okf verify --revoke`: takes the signer's own sign-off out of each named record with `frontmatter/revoke.ts`, all or nothing, checks with `apply.ts`'s `findDiskChange` that none changed since it was read, then commits with `commitEdits`, or commits a revocation a rejected commit left on disk.
    - `staged-sign-offs.ts` — the sign-offs git's index still holds in the records the run doesn't commit: `planIndexRevocations` reads each one's index and `HEAD` copies in one `git cat-file --batch`, and `stageRecords` stages again each one whose index copy, revoked, reads as the disk's.
  - `diff.ts` — `okf diff`; `sign-off-diff.ts` finds what changed in a record since its signer's last sign-off, for it and for the interactive mode, following the record back across its renames with no change with `record-lineage.ts`'s `readRecordLineages`.
  - `status.ts` — `okf status`: loads the records read-only, groups and filters them, and prints the text or the JSON report, whose `StatusReport` type `index.ts` exports. A change to the JSON's shape bumps `STATUS_SCHEMA_VERSION` and is a breaking change.
  - `index-command.ts` — `okf index`: loads the records read-only, syncs each `index.md` the bundles hold with `index-nearest.ts`'s rule, or with `--check` only reports; `index-sync.ts` is the pure rewrite of one index's record lines and its tag index between `<!-- tag-index:start -->` and `<!-- tag-index:end -->`, and `findIndexDrift`, where an index differs from that rewrite, for the house rules.
    - `index-read.ts` — `readPieces`, which reads an index's body into lines kept as written and runs of record lines, each with the lines a formatter wrapped it onto, with the tag index kept as one piece of its lines, and lists every path a list line links to, in one pass by index over the lines; it imports nothing from `index-write.ts`.
      - `index-item.ts` — one record line: `readItem`, the line's link and record, `takeItemLines`, the lines it wraps onto and the rest indented under it, `joinItemLines`, the line as it would be unwrapped, and `readSeparator`, read from it; and `DEFAULT_STYLE`, which `index-write.ts` takes too.
    - `index-nearest.ts` — `buildIndexLister`, the one rule for which index lists a path, the nearest `index.md` the bundle holds, for `okf index`, `okf new`, `okf mv`, `okf check` and `okf hook`, and `listHeldIndexes`, the indexes git would track that `repo-paths.ts`'s `isHeldFile` keeps.
    - `index-links.ts` — `resolveTarget`, the file a record line's link names, and `isInsideFolder`; `rememberProbes`, which probes each path on disk once per index; and `INDEX_FILE`.
    - `index-write.ts` — `writePieces`, which writes the body back with each run sorted and rewritten from its records' frontmatter, a current line kept as written with `isItemCurrent`, the test `findIndexDrift` judges a line by too, and the tag index listed afresh with `writeTagIndex`, each tag line read with its wrap by `index-item.ts`'s `takeItemLines` and kept as written when current, and `addMissingRecords`.
  - `new-record.ts` — `okf new`: resolves a path nothing is at yet, plans the record's text and its index's synced text with `index-command.ts`'s `planIndexWithRecord`, then writes the record, never over anything, and the index, removing the record again if the index write fails.
  - `touch.ts` — `okf touch`: re-stamps each named record with `frontmatter/touch.ts`, all or nothing, and commits nothing.
  - `deprecate.ts` — `okf deprecate`: resolves `--superseded-by` to a path from the bundle root, then deprecates each named record with `frontmatter/deprecate.ts`, all or nothing, and commits nothing.
  - `mv.ts` — `okf mv`: resolves the record and its new path in the same bundle, refusing a bundle declared before v0.3, plans every Markdown file in the bundles' rewrite, syncs the indexes, and re-stamps each record whose text changed with `frontmatter/touch.ts`, then moves the record, with `git mv` when git tracks it, and writes them all with `writeRecords`, moving it back when a write fails; it lists links from outside the bundles, and commits nothing.
    - `mv-plan.ts` — `planMoveEdits`, the pure rewrite of one file's links and path fields by position, found with `migrate-paths.ts`'s `listTargets` and `listPathFields`, each resolved to a path in the repo and written anew from where the file will be.
    - `mv-index.ts` — `planMoveIndexes`, the index that listed the record and the one that will, synced with `index-sync.ts`'s `syncIndex` over the planned texts, seeing the old path as gone.
  - `merge-driver.ts` — `okf merge-driver`, which git runs with the three versions of a file: merges them with `git.ts`'s `mergeFile` and keeps a clean merge, re-stamping one that differs from both sides under a sign-off still current; on a conflict, merges again with `frontmatter/merge.ts`'s stamps masked, and when that's clean, puts the stamps back and re-stamps the record with `frontmatter/touch.ts`; anything else keeps git's markers and exits `1`. Its notes go to stderr, and it resolves git's paths from the process's own directory, not `INIT_CWD`.
  - `migrate.ts` — `okf migrate`: loads the records read-only, with every other Markdown file in a subfolder that git doesn't ignore, plans each bundle, and prints the plan as diffs with `text-diff.ts`'s `formatDiff`, writes it under `--write` through `writeRecords`, root `index.md` last, or under `--check` only fails while one is needed; `migrate-plan.ts` is the pure plan for one bundle: the root `index.md`'s version, title and description, and each bare path that names a file only from the bundle root, rewritten by position to the relative path v0.3 reads.
    - `migrate-index.ts` — `readDeclaredVersion` and `compareVersions`, which `planBundle` refuses a bundle by, and `planIndex`, the root `index.md`'s plan: the `okf_version` it declares, and the `title` and `description` filled in from its first heading and the paragraph after it.
    - `migrate-paths.ts` — `resolveBare`, how a bare path reads under v0.2's rule and v0.3's, and `planPathFields`, the rewrite of a path field that names a file only from the bundle root; `planRecord` rewrites the Markdown links with `listTargets` and `resolveBare` from here, and `markdown.ts`'s `splitSuffix`.
    - `migrate-edits.ts` — `applyEdits`, which applies a file's edits by position, `checkFrontmatter`, which refuses an edit whose frontmatter means anything but what was intended, and `hasAnchors` and `ANCHORS_REFUSAL`, which refuse frontmatter with a YAML anchor or alias.
  - `markdown.ts` — a body's lines, where it starts, and its code masked by position, shared by `index-sync.ts`, `index-read.ts`, `index-write.ts`, `migrate-plan.ts`, `migrate-index.ts`, and `migrate-paths.ts`; `splitMaskedLines`, each line beside the same line of a mask the caller picks, for `index-read.ts` and `migrate-index.ts`; `decodePath`, a link's or path field's percent escapes decoded, or kept as written when they're bad, for every command that resolves one but `okf review-comments`, whose `review-plan.ts` refuses a bad escape in its marker's path; and `splitSuffix`, a path split from its `#fragment` or `?query`, which `cited-sources.ts` shares with them.
  - `version.ts` — `SUPPORTED_SPEC_VERSION`, the OKF version okf-tools follows, which matches `spec/upstream.json`'s `version` (a test checks it), and the installed version `okf --version` prints.
  - `check.ts` — `okf check`: lists every Markdown file in the bundles git would track, reads each once into `check-engine.ts`'s `CheckedFile`, each changed one also as the branch's merge base holds it, reads the history of each path a record's `sources` cite through `check-history.ts`, runs `spec-rules.ts`'s, `trust-rules.ts`'s and `source-rules.ts`'s rules, and the `house-rules.ts` rules `okf.rules` turns on, under `--fix` first fixing what `fix.ts` can, under `--changed` reporting only on the changed files and the records citing a changed file, and prints the text, the JSON report, whose `CheckReport` type `index.ts` exports, or GitHub Actions annotations. A change to the JSON's shape bumps `CHECK_SCHEMA_VERSION` and is a breaking change.
    - `check-read.ts` — `readBundles`, the reading half: the files, each changed one as the merge base holds it, and, for every file or under `onlyPath` for one, the history of the paths it cites.
    - `check-engine.ts` — the engine: a rule is pure apart from the clock, which `I201` and the trust rules read, and the git history `check-history.ts` reads ahead into `CheckedFile.readChanges` and `CheckedFile.readUnseenCommits`, checks one file or a whole bundle, and returns lines and messages; `buildCheckReport` runs every rule and adds the code, name, severity, and path. A new rule set is a list of `CheckRule`s, with no change to the engine.
    - `check-history.ts` — `readSourceHistory`, the history the source rules judge by: the history of each path a record's `sources` cite, with the record's own, and which of those paths' commits aren't in the history of the record's re-stamps and sign-offs.
      - `import-only.ts` — `markImportOnlyPaths`, which cited JavaScript and TypeScript files the record's unseen commits changed only in where their named imports come from, so `T007` skips them: with no merge, the file at the record's newest re-stamp or sign-off against `HEAD`, and with one, each commit `git-history.ts`'s `listUnseenFileCommits` lists past every re-stamp with `--full-history` against its parents, read in one `git cat-file --batch`.
        - `import-split.ts` — `splitImports`, which takes a module's named imports out with es-module-lexer's asm.js build, and lists the names they bind, the module each comes from, and the order every static import runs in, each module the rest still names left as a placeholder.
        - `moved-code.ts` — `isModulePath`, whether a path is a JavaScript or TypeScript module, `listModulePaths`, the files a relative specifier may name, and `isMovedModule`, whether a moved name's new module is its old module moved whole: the same text apart from where its imports come from, and every import naming the same file, read in one more `git cat-file --batch`.
      - `renamed-sources.ts` — `markRenamedPaths`, which cited paths git renamed with no change since the record's newest re-stamp or sign-off, from a path the record cited then, so `T008` names the new path and `T007` skips it: the record, at the path it had then, and its changed cited files at that commit in one `git cat-file --batch`, and, only for a record citing a path that's gone or had no file then, one `git-renames.ts` `listExactChanges` from each newest re-stamp to `HEAD`, chained by `chainRenames` with one from `HEAD` to the working tree, shared by every record and with `record-lineage.ts`, so the working tree is read once.
        - `moved-sources.ts` — `markMovedModules`, which cited modules git renamed with no change but where their imports come from, for a record the exact diffs leave a cited module unexplained: one `git-renames.ts` `listSimilarRenames` from each newest re-stamp to `HEAD`, each pair from a path the record cited then judged by `moved-code.ts`'s `isMovedModule` in one `git cat-file --batch`, then chained by `chainRenames` like an exact rename, and marked in `importOnlyRenames` so `T008` says it moved.
      - `restamp-commits.ts` — `listRestampCommits`, which of a record's commits re-stamped or signed it off, by its frontmatter at each and their parents in one `git cat-file --batch`, each at the path the record had there, and whether the working tree does, as `RecordStamps`.
        - `record-lineage.ts` — `readRecordLineages`, each record's commits followed back across every rename git made of it with no change, committed, found with `git-renames.ts`'s `listCommitRenames`, or held in git's index, so a moved record keeps its re-stamps and sign-offs, for `okf diff` too.
    - `spec-rules.ts` — `SPEC_RULES`, the rules the spec states, with the codes, severities, and wording of upstream's `validate.py` at the pinned commit. A new pin re-reads that file and moves these rules in the same PR.
      - `spec-checks.ts` — the checks and readers only `SPEC_RULES` calls: each check worded as `validate.py` words its finding, and the spec's own reading of a version or a path, such as `canFallBackToRoot` and `resolvePath`, so a new pin moves them with it.
      - `spec-readers.ts` — the readers the rules share, with `issue-links.ts` and `cited-sources.ts`: `readParsed`, a file's frontmatter as `ParsedFile`, its `verified` events, `sources` ids, footnotes, links and prose lines, and `withConcept`, which runs a check over a concept alone.
    - `trust-rules.ts` — `buildTrustRules`, okf-tools' own `T` rules on whether a sign-off still holds, the draft rule's severity set by `okf.drafts`, and the gate that fails a body changed since the base under an old sign-off; `T001` gives a draft signed off before its `draft` facts, as `draft-facts.ts` types them. `readChangedAt` alone reads a record's last change time, so a spec that moves it changes one function.
    - `fix.ts` — `applyFixes`, for `--fix` and `okf format`: plans a fix for each house-rule finding that has one, and for a `T008` naming where git renamed a source, a record's through `issue-links.ts`'s `linkIssues`, then `frontmatter/sources.ts`, then `frontmatter/format.ts`, an index's by syncing the index `house-rules.ts`'s `judgeIndexes` judged, with `index-command.ts`'s `planIndexSyncs`, and writes them with `writeRecords`, refusing a symlink or a file changed since it was read; under `--changed`, it fixes what `check.ts` reports on: the changed files, the indexes that list them, and the records citing a changed file.
    - `house-rules.ts` — `buildHouseRules`, okf-tools' own `H` rules on conventions the spec leaves open, each off until `okf.rules` turns it on. The index rules judge an index by `index-sync.ts`'s `findIndexDrift`, against what `okf index` would write.
      - `house-rules-config.ts` — `readHouseRules`, which reads `okf.rules` for `config.ts`, refusing a name, level or option it doesn't know, and the types it reads them into: `HouseRules`, which its result carries, `HouseLevel`, `HouseRuleName` and `TagsLayout`; and `HOUSE_RULE_NAMES`, the one list of the rules' names, which `house-rules.ts`'s table is keyed by, so reading `okf.rules` never loads the rules.
      - `issue-links.ts` — the `issue-links` rule, `checkIssueLinks`, and its fix, `linkIssues`, which writes each unlinked `#N` as `[#N]` and defines it at the end of the record, refusing a record whose sign-off still counts.
        - `markdown-lines.ts` — `readMarkdownLines`, a body's lines with code, HTML tags and HTML comments masked by position, and whether each is inside an HTML block.
    - `source-rules.ts` — `SOURCE_RULES`, the `T` rules on a record's `sources`: a cited path in the repo changed in a commit outside the history of the record's re-stamps and sign-offs, unless only where its named imports come from changed or it was renamed whole, or gone, naming where git renamed it; `readSourcePaths` lists the paths `cited-sources.ts`'s `readCitedSources` resolves by §6's rules, and `readStamp` reads a record's `generated` and `verified` by meaning, for `restamp-commits.ts` too.
    - `cited-sources.ts` — `readCitedSources`, the paths in the repo a record's `sources` cite, by §6's rules, for the source rules and for `T001`, which names the ones the branch changed, by `CheckedFile.isOnBranch`, in the phrase `nameSources` builds, and lists them in its finding's `sources`; and `writeSourceResource`, a new path written as a `resource` that resolves to it, for `T008` and its fix.
  - `review-comments.ts` — `okf review-comments`: reads `okf check --review-file`'s drafts and the job's environment, then posts, edits, and resolves the review comments, annotating any draft it can't post; the reusable `okf-check.yml` workflow runs it.
    - `review-plan.ts` — the pure plan: which comments to post, edit, or resolve, from the drafts and the review threads an earlier run left, read back by their marker, and each comment's text, worded from a finding's `draft` facts, which links its `sources` to their files in the pull request's diff.
    - `draft-facts.ts` — `DraftFacts`, why a draft signed off before needs signing off again, each fact on its own on `T001`'s finding, and `readDraftFacts`, which narrows them from a drafts file.
    - `json.ts` — `readPath` and `readArray`, which narrow parsed JSON that arrives as `unknown`, for both, and `isPlainObject`, which `config.ts`, `house-rules-config.ts`, `init-config.ts`, `init-hook.ts` and `source-rules.ts` share too.
    - `cli/review-comments.ts` loads it with a dynamic `import()`, so no other command loads Octokit.
  - `sign-off-command.ts` — `okf sign-off`: reads what the run asks, refuses a run started off the default branch and a re-run, runs the checks, plans, signs the records off in memory, and commits them through GitHub's API with `createCommitOnBranch`, over the head it read them at, with no checkout, then reacts to a command's comment. `cli/sign-off.ts` loads it with a dynamic `import()`, as `cli/review-comments.ts` does `review-comments.ts`.
    - `sign-off-request.ts` — `readSignOffAsk`, what the event asks: a `workflow_dispatch` run's inputs, or a new `/okf verify` comment on a pull request, its sender its author, and when it asked; or nothing.
    - `sign-off-checks.ts` — the checks on the person and the pull request: the sender's write access and their line in `okf.signers` in `package.json` at the default branch's commit, which `github-contents.ts`'s `readBranchCommit` finds by its exact ref, read by `config.ts`'s `findSigner`; and the pull request open, its branch in this repo.
    - `sign-off-records.ts` — the records read at the head through the contents API, the config from the head's `package.json`, and `signRecords`, the in-memory sign-off with `okf verify`'s refusals, each record checked against the blob GitHub names for it, so a symlink is refused.
    - `sign-off-plan.ts` — the pure plan: which records to sign, each only while an open draft review thread's marker names its blob at the head and its comment was last changed before the person asked, and the comment that says what was refused.
  - `github-client.ts` — the GitHub calls `okf review-comments` and `okf sign-off` make, over `@octokit/core` with an injected `fetch`, each returning an `Outcome`; REST answers are typed by Octokit, and GraphQL answers are narrowed field by field.
    - `github-comments.ts` — the calls on the pull request's conversation: a comment, and a reaction to one.
    - `github-contents.ts` — `readBranchCommit`, a branch's commit by its exact ref, `readRepoText`, a file's text with the symlink and size refusals, the file read through the contents API, the commit through `createCommitOnBranch`, and `toGitBlobId`, the blob ID git gives a file's bytes.
  - `actions-env.ts` — the repo, token, API root and event both commands read from a GitHub Actions job.
  - `tags.ts` — `okf tags`: counts each tag across the records, read-only, and prints the text or the JSON report, whose `TagsReport` type `index.ts` exports. A change to the JSON's shape bumps `TAGS_SCHEMA_VERSION` and is a breaking change.
  - `records.ts` — pure record logic: the candidate type, the commit message, the edits through `frontmatter/sign-off.ts`'s `signOffRecord`, and `stale_after` from `--stale-in`.
  - `git.ts` — the core of every git call, relative to the repo root: `runGit`, its failures, the repo's root, config and base ref, committing, and `mergeFile`.
    - `git-history.ts` — the history reads: the commits that changed a path, and which commits others reach.
    - `git-renames.ts` — the files renamed with no change: `listExactChanges`, one diff from a commit to another or to the working tree, with every path it names, `listSimilarRenames`, the pairs git finds by similarity in one more diff, `chainRenames`, which joins a diff to `HEAD` with one from `HEAD` on, `listCommitRenames`, the renames in each of some commits in one `git log --no-walk`, `readHeadCommit`, and `readWorkingTree`, `HEAD` with the diff from it to the working tree.
    - `git-paths.ts` — the working tree and index reads: which paths git tracks, ignores, or sees changed.
    - `git-blobs.ts` — a file's text as a commit holds it, and its diff since one, from the path it had there.
  - `repo.ts` — the file-system work on records: listing changed records, loading candidates (read-only for `status`, `index`, and `tags`, which skip the edits' refusals), and reading a record's text.
    - `record-text.ts` — `checkRecordText`, the checks on a record's text that decide whether `okf verify` lists it, shared with `okf sign-off`, which reads the text through GitHub's API.
    - `repo-paths.ts` — resolving bundles and paths, and finding the deepest bundle that owns a path.
    - `repo-spelling.ts` — spelling a path as git's index or the disk does.
    - `repo-write.ts` — writing records, all or nothing, and creating or removing a new one for `okf new`.
  - `frontmatter/` — pure functions, apart from the clock `read.ts` reads, that read and edit a record's frontmatter, exported from `index.ts`. It reads with the `yaml` package's failsafe schema, aliases resolved, and slices the frontmatter out by position, so line endings are never rewritten.
    - `types.ts` — the public types and constants (`EntryStyle`, `RecordStatus`, `RefusalKind`, `Timestamp`, `TrustTier`, `Verification`, `VerifyRecordParams`, `ENTRY_STYLES`, `RECORD_STATUSES`, `REFUSAL_KINDS`, `TRUST_TIERS`). It imports nothing, so the published declarations never import the `yaml` package's types.
    - `shared.ts` — the types, constants, and helpers the others share: parsing, splitting, positions, the small node readers, and `toSeconds`, a time as whole seconds, which `sign-off-diff.ts`, `check-history.ts` and `source-rules.ts` share too. It imports only from `types.ts`.
    - `refuse.ts` — `refuseLayout`, the refusal every edit gives a layout it won't touch, ending with the edit's own hint or "edit the record by hand". It imports only from `types.ts`, so every edit can use it.
    - `read.ts` — `readRecordSummary`, which also reads `description` and `tags` for `okf index` and `okf tags`, `getRecordState`, `getTrustTier`, `isCurrentVerification`, `isGeneratedAhead`, `isVerifiedAhead`, `isStale`, `readLatestByActor`, `readTrustTimes` and `isHeldSignOff`, which `revoke.ts` judges other signers' sign-offs by, the latter as `okf check`'s `T002` does, and `findFrontmatterProblem`; reading accepts any valid YAML. The state compares whole seconds and never reads the clock; `getTrustTier`, `isCurrentVerification`, `isStale`, `isGeneratedAhead`, and `isVerifiedAhead` do: `getTrustTier` and `isStale` for `status.ts` to report OKF v0.3's trust tier from every actor's `verified` events and to judge `stale_after`, `isCurrentVerification` for it and `okf check`'s trust rules to judge a sign-off current, the others for `record-text.ts` to refuse a record generated ahead of it when it's listed, and to list one signed off ahead of it as changed, and for `apply.ts` to judge a sign-off ahead of it in `HEAD`.
    - `meaning.ts` — before any edit, `findAmbiguity` refuses a frontmatter whose meaning is ambiguous (an unresolved alias, an anchor set twice, two keys that mean the same), each alias and anchor found by `shared.ts`'s finders, which `check-engine.ts` shares; after it, `checkMeaning` refuses any result that isn't valid YAML or doesn't parse to the original plus the intended changes.
    - `layout.ts` — the allowlist (`readEditableLayout`), which refuses any `status` or `verified` layout outside the README's list.
    - `edit.ts` — `verifyRecord`: edits replace only the characters they change, at the positions the parser reports, all planned against one parse and applied from the end of the text. A new entry takes the layout `readEntryForm` picks from the `style` and the record's `generated`. A lone CR, and an `at` `isWritableTimestamp` refuses, are refused here, each refusal with a `kind`. `findEditProblem` runs the same refusals without editing, for the library.
    - `touch.ts` — `touchRecord`: re-stamps `generated.by` and `generated.at` with `edit.ts`'s `applyEdits` and `writeScalar`, under `verifyRecord`'s refusals, and checks the result means only that, and `status: draft` when asked; then writes `--reason` as `x-okf-restamp-reason` with `writeFields`, or takes out an old one with `removeField`.
    - `revoke.ts` — `revokeRecord`: takes every `verified` entry of the signer's out, the whole field when none is left, and sets `stable` back to `draft` unless another signer's sign-off is still current, under `verifyRecord`'s refusals and the layout allowlist, checking the result with `meaning.ts`'s `compareMeaning`; a record with no entry of the signer's is refused as `noSignOff`.
    - `sign-off.ts` — `signOffRecord`, the sign-off `okf verify` makes and the library exports: `verifyRecord`, then a re-stamp's `x-okf-restamp-reason` taken out with `removeField`; `findSignOffProblem` runs the same refusals when records are listed, so `record-text.ts` reports a refused record before anyone chooses it.
    - `scaffold.ts` — `scaffoldRecord`: a new draft record's frontmatter, with no body.
    - `fields.ts` — `writeFields`: overwrites or adds top-level fields that each hold one value, such as `stale_after`, under `verifyRecord`'s refusals, and checks the result means only that; `removeField` takes one out, with its whole line.
    - `deprecate.ts` — `deprecateRecord`: `touchRecord`, then `status: deprecated` and `superseded_by` with `writeFields`.
    - `format.ts` — `formatRecord`, for `okf check --fix`: sorts `tags`, rewrites a flow `tags` list as a block list, sorts `sources` by `id`, and orders the top-level keys, moving text by position under `writeFields`' refusals, never touching `generated` or `verified`, and checks the result means the original apart from order.
    - `sources.ts` — `citeRenamedSources`, for `okf check --fix`: overwrites each renamed `resource` in `sources` by position, keeping its quotes, refusing one an alias names or that carries an anchor, rewrites the old path where its entry's `title` names it whole, leaving a `title` it can't rewrite by position as it is, and checks the result means only that.
    - `merge.ts` — `maskStamps`, which replaces each run of sign-off stamp fields on adjacent lines with one placeholder line named for the field above it, through `fields.ts`'s `parseRecord` and its refusals, and `restoreStamps`, which puts both sides' stamps back in the placeholders a merge kept, the current side's text first, leaving out a field the ancestor had and one side took out, for the merge driver.
  - `text-diff.ts` — `formatDiff`, a unified diff with no context lines, and `printPreviews`, which prints a `--dry-run`'s diffs through `output.info`, so each line is prefixed, for `okf touch`, `okf deprecate`, `okf mv`, `okf new`, `okf check --fix`, and `okf verify --yes`.
  - `output.ts` — the output lines, prefixed `[okf]`, or `[okf-verify]` under the alias, and the unprefixed `data` for JSON and the guide, carried on the `RunContext`, plus `toTerminalLine`, which makes a record's own text safe as one line; `exit-codes.ts`, `outcome.ts`, and `run-context.ts` are shared types.
- `scripts/changelog.ts` — the changesets changelog formatter, tested and covered like `src/` but never published.
- `scripts/spec-watch/` — the spec watch that `spec-watch.yml` runs (see [Spec watch](#-spec-watch)), covered like `src/` and never published; `bin.ts` is its entry.
- `spec/upstream.json` — the pin: the upstream spec okf-tools supports.
- `docs/decisions/` — the repo's own OKF bundle of design decisions (see [Design decisions](#-design-decisions)).
- `docs/references/` — the repo's OKF v0.3 bundle of dated reference records, such as the landscape of other OKF tools, each with a `stale_after` (see [References](#-references)).
- `assets/` — the logo and the social preview card: `logo.svg` and `social-preview.svg` are the hand-written sources, and each `.png` beside them is a render of its SVG, so a change to an SVG renders its PNG again in the same PR; the logo's shapes are drawn in both SVGs, so a change to the logo edits both and exports both PNGs again, as the record says (see [How the logo and the social preview are designed](docs/decisions/logo.md)).
- `test/repo.ts` — scratch git repos, the fabricated records of `test/records.ts` again, `EMPTY_PACKAGE_JSON`, `isRoot`, `OKF_BIN` and `readGitConfig`, and `unwrap` for an outcome a test expects to succeed, imported as `#test/repo`.
- `test/records.ts` — the fabricated records and the values they're built from, such as `record`, `BODY`, `VERIFIED_BY`, `SIGNED_AT`, `STAMP_AT`, `STAMP_BY` and `ROOT_INDEX`, with no side effects, so a test with no repo loads no disk probe, imported as `#test/records`.
- `test/output.ts` — `useOutput`, an `Output` that keeps the lines a command prints, emptied before each test, and `useClock`, the fake clock a re-stamp reads, imported as `#test/output`.
- `test/source-history.ts` — `CITING`, a record citing a module, with `commitAtTime` and `readSubject`, for the tests of the source history `okf check` reads, imported as `#test/source-history`.
- `test/review.ts` — `reviewThreadNode`, a review thread as GitHub answers it, for the tests of `review-comments.ts` and `review-plan.ts`, imported as `#test/review`.
- `test/init.ts` — the `.gitattributes` lines, merge driver and Claude Code hook command `okf init` writes, for its tests, imported as `#test/init`.
- `test/arbitraries.ts` — the `fast-check` arbitraries the property tests share, imported as `#test/arbitraries`.
- `test/check.ts` — `useCheck`, a scratch repo and an `okf check` runner that keeps the lines it prints, for `okf check`'s tests, imported as `#test/check`.
- `test/cli.ts` — `useCli`, a scratch repo with both bundles and one signer, or the `package.json` a file gives it, that keeps the lines a run prints and gives `runOkf`, which runs `okf` in it; `useConsole`, which only keeps the lines, for tests that need no repo; and `INVOCATIONS` and `forInvocation`, which run the verify command under both its names, and `commitYesRecords`, the records the `--yes` tests start from, for the tests of `run` and its runners, imported as `#test/cli`.
- `test/house-rules.ts` — `checkFiles` and `findLines`, the house rules run over a scratch bundle, with `tagged` and `ISSUES` for the records they read, for their tests, imported as `#test/house-rules`.
- `test/import-only.ts` — the module `CITING` cites, the helpers it imports, and dated commits, for `markImportOnlyPaths`'s tests, imported as `#test/import-only`.
- `test/index-sync.ts` — fabricated records and a sync over them, for the tests of `index-sync.ts`, `index-read.ts` and `index-write.ts`, imported as `#test/index-sync`.
- `test/migrate-plan.ts` — a fabricated bundle and the planners over it, for the tests of `migrate-plan.ts`, `migrate-index.ts`, `migrate-paths.ts` and `migrate-edits.ts`, imported as `#test/migrate-plan`.
- `test/sign-off.ts` — a fake GitHub that serves the default branch's and the head's files and records each commit, comment and reaction, with a comment command's event, for `okf sign-off`'s tests, imported as `#test/sign-off`.
- `test/renamed-sources.ts` — `readRenamed`, a scratch repo's records' source history read as `okf check` reads it, with each record's renamed and moved paths, for the tests of `renamed-sources.ts` and `moved-sources.ts`, imported as `#test/renamed-sources`.
- `test/source-rules.ts` — `findHits`, the source rules run over one fabricated record, with `concept`, `commit` and `toSeconds` for the records and history it reads, for the tests of `source-rules.ts`, split by rule, imported as `#test/source-rules`.
- `test/spec-rules.ts` — `findHits` and `findLines`, the spec rules run over a scratch bundle, with `ROOT_INDEX` for the files they read, for their tests, imported as `#test/spec-rules`.
- `test/spec-watch.ts` — a fake `fetch` that answers for GitHub and ntfy, a fabricated upstream, and the URLs and topic its tests ask for, for the spec watch's tests, imported as `#test/spec-watch`.
- `.changeset/` — pending changesets (see [Versioning & releases](#-versioning--releases)).
- `.github/workflows/` — `ci.yml`, `okf-check.yml`, `okf-sign-off.yml`, `release.yml`, `sign-off.yml`, `spec-watch.yml`, and `product-review-reminder.yml`; `.github/actions/setup/` is the shared pnpm + Node + install prelude; `.github/rulesets/main.json` protects `main`.
- `.claude/skills/product-review/` — the product review skill (see [Product review](#-product-review)).
- `eslint-rules/` — the local `no-dotted-jsdoc-param` rule, loaded by `eslint.config.ts`.
- `dist/` — build output (gitignored), the only directory published; `CHANGELOG.md` is published beside it.

## 🎨 Code style

- **Strict TypeScript**: no `any`; exported functions declare their return type (`isolatedDeclarations` enforces it); `type` over `interface`; `import type` for type-only imports.
- **A `catch` binding is `unknown`**: narrow it with `instanceof` and `typeof`, never cast it (`readGitFailure`, `describeError`).
- **Results, not exceptions**: a step that can fail returns `{ isOk: true, … } | { isOk: false, reason }`, and only `run` and its runners in `src/cli/` turn a reason into output and an exit code.
- **Function parameters**: one positional parameter is fine; with two or more, take a single object with sorted keys.
- **Named functions are `function` declarations**; arrows are for callbacks and closures.
- **Lexicographic ordering** of everything perfectionist's `recommended-alphabetical` preset sorts; module constants are `SCREAMING_SNAKE_CASE`; boolean names read as questions, opening with an auxiliary verb (`are`, `can`, `did`, `does`, `has`, `have`, `is`, `should`, `was`, `were`, `will`): `isYes`, `shouldCommit`, `areAllVerified`.
- **User-facing text, such as `--help` usage, is bullets and sub-bullets with blank lines between them**, never prose paragraphs.
- **User-facing text, such as `--help`, review comments and messages, is plain and direct**, written for the reader's next action, as [Nielsen Norman Group](https://www.nngroup.com/articles/plain-language-experts/) and [plainlanguage.gov](https://www.plainlanguage.gov/guidelines/) advise.
- **A source file a change grows past 600 lines is split where a seam is clear, or flagged in the PR**, with its tests split beside it, and a new file starts under it (see [How okf-tools lays out its commands](docs/decisions/command-layout.md)).
- **Every output line starts with `[okf]`**, or `[okf-verify]` under the alias, outside the prompts and text printed to be read as it is, such as `okf status --format json` or `okf guide`, which goes through `output.data`; a git call sets `stdio` explicitly, so its stderr never prints over the prompts.
- **Dates go through luxon.**
- **Comments say only _why_.** A comment of three lines or more is a block comment: a lead sentence, then `-` bullets.
- **TSDoc every export**, and give every property of a named type its own doc comment with one `@example`.
  - `jsdoc/require-jsdoc` fails a missing one on an export, a function declaration, a top-level `const` or `let`, or any property of a type, an inline literal's included, such as a function's object parameter or a return type; it can't tell whether the doc is right, so a reviewer still reads it.
- **American English** in all prose.
- **An issue or PR number in a Markdown file is a reference-style link**, such as `[#10]`, defined once at the bottom of the file, after any footnotes, as `[#10]: https://github.com/jjloneman/okf-tools/issues/10`, or `/pull/<n>` for a PR, since GitHub links a bare `#10` only in issues, PRs and commits.
  - Leave numbers in frontmatter, code blocks and inline code as they are.
  - Another repo's number links to that repo, as `[safe-fns#190]`.

## ✍️ Commit conventions

[Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) with a gitmoji after the colon: `<type>(scope): <gitmoji> <subject>`, imperative and lowercase, with a `-` bullet body when needed.

| Type       | Gitmoji | Use for                            |
| ---------- | ------- | ---------------------------------- |
| `build`    | 🔨      | build system / typecheck infra     |
| `chore`    | 🧹 / ⬆️ | housekeeping, dependency bumps     |
| `ci`       | 🤖      | CI / workflow changes              |
| `config`   | 🔧      | tooling config (eslint, vitest, …) |
| `docs`     | 📝      | documentation                      |
| `feat`     | ✨      | new feature                        |
| `fix`      | 🔧      | bug fix                            |
| `refactor` | 🏗️      | refactor                           |
| `test`     | 🧪      | tests                              |

- **Branches**: `feature/`, `bugfix/`, `release/`, or `chore/` for everything else, then `gh-<n>-` for the issue, then a kebab-case slug (`feature/gh-1-extract-okf-verify`).
- **Stale branches**: `pnpm prune-branches` lists the local branches whose remote branch is gone, and deletes nothing; `pnpm prune-branches:force` deletes them all, unpushed commits included, so read the list first, and an agent runs it only with the owner's confirmation (see [Deleting things](#-deleting-things)).
- **Issues and PRs** are assigned to `jjloneman` and labeled with a type (`✨ feature`, `🐞 bug`, `📝 documentation`, `📦 dependencies`, or `💡 idea` for a product review's ideas), or left unlabeled when none fits, as for a chore; spell the emoji-prefixed labels exactly.
- **PRs are squash-merged**, so the PR title becomes the commit on `main`.
- **`main` is protected** by [.github/rulesets/main.json](.github/rulesets/main.json): changes land through a squash-merged PR, unresolved review threads block the merge, every CI job must pass, and there are no force pushes or deletion. After editing the file, reapply it with `gh api --method PUT repos/jjloneman/okf-tools/rulesets/<id> --input .github/rulesets/main.json`.
- **AI-written text on GitHub opens with a disclaimer banner**: `> **🤖 Disclaimer**: This description was generated with AI. (**Model**: _<model name and version>_)`, with "comment" in place of "description" for a comment.

## 🧪 Testing

- `pnpm test` runs the suite; `pnpm test:coverage` adds the gate: **100%** statements, branches, functions, and lines across `src/` and `scripts/`.
- A branch nothing can reach is dead code to delete, not a line to exempt; no coverage-ignore comments.
- `src/frontmatter/edit.property.test.ts` property-tests the edits with `fast-check` over generated layouts, with a fixed seed and run count. A failure prints its `seed` and `path`; put both in `RUN_OPTIONS` to replay it. To hunt for new failures, run it locally with a higher `numRuns` and no `seed`, and add each counterexample as an example test with its fix.
- Tests that need git run it for real, in a scratch repo from `#test/repo`: `const { repo } = useTestRepo()` at the top of the file gives each test a fresh one; only a machine state no test machine has (no git binary) is mocked.
- The prompts are tested with `@clack/prompts` mocked; everything after the prompts runs for real.
  - `src/bin.terminal.test.ts` is the exception: it runs `okf-verify` in a pseudo-terminal through `python3`, for the keys a mock can't reach, such as Ctrl-D closing readline.
- **Test data is fabricated.** Never copy a real repo's records into a test.
- **A fixture or helper two test files share lives once in `test/`**, in the module for its subject or a new one, imported as `#test/<name>`, never copied; a test's copy of a production string it checks stays a copy, so a wording change fails it.
- Shape: `describe("<unit>")` → `test("<scenario>")`, with `// Given` / `// When` / `// Then` comments, each followed by a hyphen and what that phase holds; table tests name rows with `$description`.

## ✅ Pre-commit checks

- Run `pnpm check` before committing; it rewrites files, so read the diff after.
  - It ends with `pnpm okf:check`, `okf check --strict` on both bundles, the check CI runs, though against `origin/HEAD` rather than the pull request's base, so a record left unstamped after a file it cites changed fails here as `T007`, not first in CI. An `okf touch` clears it before the code is committed, and the re-stamp can wait uncommitted for a commit of its own.
- `pnpm install` points `core.hooksPath` at `.githooks/`: `pre-commit` lints and formats the staged files, and `pre-push` typechecks the project.
  - Its `prepare` script also runs `okf init --git-config-only` from source, so git merges both bundles' records with `okf merge-driver`.
- Don't bypass the hooks (`--no-verify`) without the owner's approval.

## 🤖 CI

- `ci.yml` runs on every PR and push to `main`: lint and format check, typecheck, tests on Node 22 and 26 (coverage on 26), `pnpm lint:package`, and `okf check --strict` on the decision records.
- On a PR it also runs `pnpm changeset status --since=origin/main`, which fails when the PR adds no changeset.
  - It skips the version PR (`changeset-release/main`), which only consumes changesets.
- **`okf-check.yml` is a reusable workflow** that other repos call, pinned by commit SHA, to run `okf check` on their bundles (see the README's "In GitHub Actions").
  - It runs against the caller's checkout, so it never uses `./.github/actions/setup`, which would name a file in the caller's repo.
  - `ci.yml`'s `okf` job calls it from this commit, so a change to it runs here first.
  - Its job's name is part of every caller's status check, `<caller's job> / 🩺 OKF check`, so renaming it breaks their required checks: treat it as a breaking change.
  - Its `💬 OKF review comments` job, for `review-comments: true`, is the one job that declares no `permissions`, so it takes the calling job's `contents: write` and `pull-requests: write`, which resolving a thread needs; asking for it would fail every caller that doesn't grant it (see [How okf-check.yml posts drafts as review comments](docs/decisions/review-comments.md)).
- **`okf-sign-off.yml` is a reusable workflow** that signs a pull request's drafts off for the person who asked, with `okf sign-off`, which commits through GitHub's API with a GitHub App's token, since a `GITHUB_TOKEN` commit starts no workflow (see the README's "Signing off from GitHub").
  - Each way to ask is an input, off by default: `manual`, a `workflow_dispatch` run, and `commands`, a new `/okf verify` comment on a pull request's conversation, from `issue_comment`, which runs the default branch's copy of the caller. A reply in a review thread can't ask, since its run's ref isn't the default branch, so the environment refuses it (see [#295]).
  - It never checks the pull request out, and runs okf-tools from npm at a required `okf-version`, checked with `npm audit signatures`, so it never runs the branch's code, scripts or `.npmrc`; the workflow and `okf sign-off` change together, so a change to either that the other's released version can't run with is a breaking change.
  - The app's client ID and key are the `OKF_SIGN_OFF_CLIENT_ID` and `OKF_SIGN_OFF_PRIVATE_KEY` secrets of an environment that only the default branch may deploy to, named by the required `environment` input, so a run started from another branch, whose copy of the workflow anyone with write access can change, never gets them. The caller passes both by name, as required `secrets` (see the README's "Signing off from GitHub").
  - `sign-off.yml` is this repo's caller, run from the Actions tab on `main` or by a `/okf verify` comment, with the `okf-sign-off` environment; it isn't a required check, since it never runs as a pull request's check.
- `release.yml` runs on every push to `main` (see below).
- `spec-watch.yml` runs daily and on demand, never on a PR (see [Spec watch](#-spec-watch)).
- `product-review-reminder.yml` runs weekly and on demand, never on a PR (see [Product review](#-product-review)).
- **Keep logic out of workflow YAML.** A step's `run` holds only calls and the plumbing between them: building arguments, and passing a file or an output to the next step. Anything that parses, calls an API, or decides something goes in a tested command under `src/` or a script under `scripts/`, under the coverage gate, as the owner asked in review on PR [#147].
  - No inline `actions/github-script` or long `run` blocks: code in YAML isn't linted, typechecked, or tested, and a reviewer reads it without the tests beside it.
  - A reusable workflow such as `okf-check.yml` can't load a file from this repo, since it runs in the caller's checkout, so its logic ships in the package as an `okf` command, such as `okf review-comments`; `spec-watch.yml` runs `scripts/spec-watch/bin.ts`.
- Every action is pinned to an exact `vX.Y.Z`, or, in `okf-sign-off.yml`, whose job holds the app's private key and a token that can commit, to the commit SHA of one, the tag in a comment (`@<sha> # vX.Y.Z`), since a tag can be moved; and every job declares its own `permissions`, but `okf-check.yml`'s review comments job.
- **Every `ci.yml` job is a required check** in [.github/rulesets/main.json](.github/rulesets/main.json), by its display name; `spec-watch.yml` never runs as a PR's check, and neither do `product-review-reminder.yml` and `sign-off.yml`, so none is one. Renaming a job or changing the test matrix means updating `required_status_checks` there and reapplying the ruleset, or every PR waits on a check that never reports.

## 🔭 Spec watch

The OKF spec has no releases or tags, so `spec-watch.yml` checks it daily against the pin in `spec/upstream.json`: the watched `repo`, the spec's `path`, the `sha` of the last commit to it that okf-tools follows, its `version`, and the `candidates` that may become its next home.

- **It reports:**
  - new commits to the spec, a changed `**Version …**` line, and a `(draft)` suffix gained or lost;
  - the spec's file going missing, and the repo archived, renamed or gone;
  - new lines that may announce a deprecation or a move, in the root README, the README in the spec's own folder, or the spec;
  - each repo such a line's paragraph links to that holds a spec with a version line, following each one's own README notices in turn, up to ten repos a run; a repo GitHub won't serve is skipped, and tried again next run;
  - repos the home's owner created since the pin's commit that hold a spec, from the owner's hundred newest, or any of those when the home is gone or the pin isn't among its last hundred commits;
  - the home's GitHub releases, and its tags that no release is published from;
  - open upstream PRs that touch the spec;
  - candidates that are public, and each one's spec version when it differs from the pin's.
- **It opens one issue per run**, titled with the short SHA of the newest commit to the spec, listing only what no earlier spec-watch issue reported, open or closed. Each issue records its findings' keys in a `<!-- spec-watch: … -->` marker, so keep that line when editing one.
- **It sends an ntfy push** to the topic in the `NTFY_TOPIC` Actions secret; without the secret it sends none. The topic is its only access control, so never echo it or write it in the repo.
- **The PR that closes its issue bumps the pin:** set `sha` and `version` to the commit okf-tools now follows, `SUPPORTED_SPEC_VERSION` in `src/version.ts` with a new version, re-pin every spec link to the same commit (see [Purpose of this repo](#-purpose-of-this-repo)), and move `SPEC_RULES` in `src/spec-rules.ts`, with the checks it calls in `src/spec-checks.ts`, to that commit's `skills/okf-generate/scripts/validate.py`. To stop watching a candidate, or to watch the spec's new home, edit `candidates` or `repo` and `path`.
- **When the spec moves homes, move the pin first, to the same text at the new home**, re-pinning every link; adopting a newer version is a PR of its own (see [Which OKF spec okf-tools follows](docs/decisions/spec-pin.md)).
- **Try it without writing anything:** run it from the Actions tab with `dry-run`, or locally with `GITHUB_TOKEN=$(gh auth token) GITHUB_REPOSITORY=jjloneman/okf-tools SPEC_WATCH_DRY_RUN=true node scripts/spec-watch/bin.ts`. The `sha` input (`SPEC_WATCH_SHA` locally) compares against an older commit instead of the pin; without `dry-run` that opens a real issue, whose findings later runs count as reported.
- **GitHub disables a scheduled workflow after 60 days without repo activity**, and emails the owner first; re-enable it from the Actions tab.

## 💡 Product review

`/product-review`, the skill in `.claude/skills/product-review/`, reads the README, the decision records, the changelog, this repo's issues, the spec's new issues and PRs, and the landscape record, then opens one issue labeled `💡 idea` with at most three ranked ideas and the ones it dropped.

- **It runs only when the owner types it,** since a run spends the owner's subscription: never from a schedule, a hook, another session, or an agent's own judgment.
- **It builds nothing it suggests.** An idea taken becomes its own issue, planned like any other.
- **`product-review-reminder.yml` says when one is due,** with an ntfy push to the `NTFY_TOPIC` topic (see [Spec watch](#-spec-watch)) every fourth Monday, counted in weeks since the Unix epoch.
  - Run it from the Actions tab to send one now, such as when GitHub skipped a scheduled run; without the secret it sends none.
  - GitHub disables it after 60 days without repo activity, like the spec watch; re-enable it from the Actions tab.
- **A rejected idea gets a one-line reason, and an issue with no idea taken closes as not planned.**
  - A review issue closes once each of its ideas is decided, with one comment giving each idea's outcome: the issue it became, or its one-line reason.
  - It closes as completed when any idea was taken, and as not planned when none was.
  - The next run reads those comments first, so it doesn't offer a rejected idea again.
- **Revisit the four-weekly cadence after three reviews** (see [How product ideas are found and decided](docs/decisions/product-review.md)).

## 🕒 7-day dependency moratorium

No npm dependency may enter the lockfile until it has been published for **at least 7 days**, enforced by `minimumReleaseAge: 10080` in [pnpm-workspace.yaml](pnpm-workspace.yaml).

- Pick the newest version that is at least 7 days old; if the lockfile fails the check, downgrade the entry rather than relaxing the floor.
- The floor doesn't apply to git dependencies, which have no publish date, so don't add one.
- Versions are pinned exactly (`saveExact: true`).
- `@types/node` tracks the `engines.node` floor (22), and TypeScript stays on 6.0 until `typescript-eslint` supports 7.

## 🚀 Versioning & releases

Releases use [changesets](https://github.com/changesets/changesets), and the package follows SemVer, pre-stable (0.x).

- **Every PR adds a changeset**, and CI fails one that doesn't.
  - A PR that changes what ships runs `pnpm changeset`: the bump and the summary it adds to `CHANGELOG.md`. In 0.x, a breaking change is a `minor` and anything else a `patch`.
  - A PR that only touches tooling, tests, or docs runs `pnpm changeset --empty`, which records no release, so it never publishes.
- **Changelog lines are built by [scripts/changelog.ts](scripts/changelog.ts)**, named by `changelog` in `.changeset/config.json`.
  - Each line takes the gitmoji and scope from the subject of the commit that added the changeset, which after a squash merge is the PR title: `- ✨ **okf-verify:** <summary> (<short hash>)`.
  - When that commit can't be read, such as a hash from before a squash, the line is the bare summary.
  - changesets `import()`s the file itself under Node's type stripping, so it uses only erasable syntax (`erasableSyntaxOnly` enforces it) and `.ts` import specifiers.
  - That needs Node 22.18 or later, which `devEngines` in `package.json` enforces for every `pnpm` script. `engines` stays at `>=22`, since the published package runs on any Node 22.
  - A breaking change (`feat(cli)!: …`) gets a `**Breaking:**` tag after the scope.
- **`release.yml`** keeps a rolling `chore(release): 🚀 version packages` PR open while changesets are pending.
  - Its CI run is started by `github-actions[bot]`, so it waits for approval: approve it on the PR before merging, since `main` requires every check.
  - Squash-merging it bumps `package.json` and writes `CHANGELOG.md`.
  - The run on that merge publishes the new version to npm and tags it.
- **Publishing uses npm trusted publishing** (OIDC), so no npm token exists; provenance is signed by the same identity.
  - The first version was published by hand, since trusted publishing can only be set up for a package that already exists.
- **Never hand-run a version bump or `git tag`**; the version PR owns both.
- `CHANGELOG.md` is in `.prettierignore`, since changesets writes it.
- **`files` in `package.json` lists `CHANGELOG.md` beside `dist`**, since npm no longer packs a changelog on its own; check `npm pack --dry-run` lists it.

## 📚 Design decisions

Why the package works the way it does is recorded in [docs/decisions/](docs/decisions/index.md), an [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md) bundle, declared `okf_version: "0.3"`, that this repo signs off with its own `okf-verify` (`okf.bundles` and `okf.verifiedBy` in `package.json`).

- One Markdown file per decision, listed in [docs/decisions/index.md](docs/decisions/index.md), with tags from its vocabulary; after adding, removing or retitling one, run `pnpm okf:index` to rewrite its line.
- **Base a record on the code and the closed threads**, not on memory: re-read the code before stating a flag, an exit code, or a fallback order, and date-stamp facts that can drift ("as of 2026-11-11").
- **Link every issue or PR a record's body cites as `#N` in its `## Links` section**, with a line on what it settled; the `issue-links` house rule fails one that no link points to; `okf format` links it as `[#N]`, but can't write the Links line.
- **Cite each code or config file a record was written from in its `sources`**, with `resource` relative to the record's folder (`../../src/git.ts`) and a footnote on the claim it supports, so `okf check` warns (`T007`) when one changes after the record was written or signed off. Cite files, or a folder only when the record covers all of it; not `README.md`, `AGENTS.md` or `package.json`, which change in most PRs or in every release, and not `src/options/index.ts`, `src/cli.ts` or `src/check.ts`, which nearly every feature, or every `okf check` feature, touches; name such a file in the record's prose instead. A command's own `src/options/<command>.ts` or `src/cli/<command>.ts` may be cited, and so may `src/cli/context.ts`.
- **An agent writes a record as `status: draft`** and records itself in `generated`, as `<producer>/<version>` (`claude-code/<claude --version>` or `claude-code/<model-id>`); it never adds a `verified` entry on its own.
- **An agent verifies only when the owner asks**, with `pnpm okf:verify --yes <paths>`, naming the files rather than passing `--changed` unless the owner asked for every changed record.
- **Check a record's `verified` before changing the behavior it describes:**
  - any `verified` entry means someone signed it off (usually `human:jjloneman`, the owner) — change the behavior only with the owner's agreement;
  - no `verified` means it is an unreviewed draft;
  - either way, update the record in the same PR as the change, and re-stamp `generated` (`by` and `at`), so a signed-off record shows as changed until it is verified again;
  - set a signed-off record you edit back to `status: draft`, even for a link-only edit, keeping its `verified` entry; `okf-verify` sets it to `stable` again on sign-off.
  - a change to `tags` alone is the exception: keep `generated` and `status` as they are, so a signed-off record stays signed off (see [How okf new and okf touch stamp generated](docs/decisions/new-and-touch.md)); so is a change to the order of `sources` alone, which `okf format` makes under `sources-sorted` (see [What okf check --fix fixes, and how it writes](docs/decisions/fixes.md)), a change to the order of the top-level keys alone, which it makes under `key-order`, and a `sources` path, in its entry's `resource` and `title`, that follows its file's rename with no change but where a module's imports come from, which it writes when `okf check` reports `T008` with the new path (see [How okf check judges whether a sign-off still holds](docs/decisions/trust-rules.md)).

## 🔖 References

[docs/references/](docs/references/index.md) is a second bundle, declared `okf_version: "0.3"`, of what was true outside okf-tools on a date, such as [the landscape of other OKF tools](docs/references/landscape.md) that `/product-review` reads.

- **Its [index](docs/references/index.md) holds the rules:** every record has a `stale_after`, and marks each claim "read" or "tried", with its date, and recommends no tool.
- **Refreshing one is a PR like any other**, written and signed off like a decision record (see [Design decisions](#-design-decisions)); sign one off with `--stale-in` naming only reference records, since a decision never goes stale.

## 🛑 Deleting things

- Confirm with the owner before deleting anything the current task didn't create: files, branches, issues, remote state.

[#147]: https://github.com/jjloneman/okf-tools/pull/147
[#295]: https://github.com/jjloneman/okf-tools/issues/295
