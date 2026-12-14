---
type: Decision
title: "How the logo and the social preview are designed"
description: "The logo is a green tile holding two lines of text and a check as the record's last line, drawn as four flat shapes on a 32-unit grid with every pair at 3:1 or better; the social preview is a dark 1280 by 640 card with the tile, the name and a tagline."
tags:
  - accessibility
  - branding
  - logo
  - okf-sign-off
  - readme
  - social-preview
sources:
  - id: github-app-badge
    resource: https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/creating-a-custom-badge-for-your-github-app
    title: GitHub Docs, creating a custom badge for your GitHub App
  - id: github-graphql-inputs
    resource: https://docs.github.com/en/graphql/reference/input-objects#updaterepositoryinput
    title: GitHub Docs, the GraphQL API's UpdateRepositoryInput
  - id: github-graphql-mutations
    resource: https://docs.github.com/en/graphql/reference/mutations
    title: GitHub Docs, the GraphQL API's mutations
  - id: github-rest-description
    resource: https://github.com/github/rest-api-description/blob/7f1d209aeade69d907de0913c080a88e6bb44f2f/descriptions/api.github.com/api.github.com.json
    title: GitHub's OpenAPI description of its REST API
  - id: github-social-preview
    resource: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview
    title: GitHub Docs, customizing your repository's social media preview
  - id: logo-svg
    resource: ../../assets/logo.svg
    title: assets/logo.svg, the logo's source
  - id: primer-dark-dimmed
    resource: https://unpkg.com/@primer/primitives@11.10.0/dist/css/functional/themes/dark-dimmed.css
    title: Primer Primitives 11.10.0, the Dark dimmed theme's colors
  - id: social-preview-svg
    resource: ../../assets/social-preview.svg
    title: assets/social-preview.svg, the social preview card's source
  - id: wcag-non-text-contrast
    resource: https://www.w3.org/TR/WCAG22/#non-text-contrast
    title: WCAG 2.2, success criterion 1.4.11 Non-text Contrast
status: stable
generated: { by: "claude-code/claude-opus-5-5", at: "2026-12-10T23:03:29Z" }
verified: { by: "human:jjloneman", at: "2026-12-10T23:17:05Z" }
---

# How the logo and the social preview are designed

One mark stands for the project in three places: the file `assets/logo.svg`, the avatar of the GitHub App that pushes sign-off commits, and the card GitHub shows when the repo's link is shared, which the README leads with.

## Decision

As of 2026-12-10, from `assets/logo.svg`[^logo-svg] and `assets/social-preview.svg`[^social-preview-svg]:

- **The logo says "a person signing off a written record" as a page whose last line is a check:** the tile is the page, two lines of text sit on it, and the check stands where the third line would.
  - **Rejected:** a white page on a blue tile with a check where the signature goes, since its text lines blur at 16 pixels.
  - **Rejected:** a page with a solid seal pressed over its corner, which shrinks to a page with a dot.
  - **Rejected:** a stamp ring that the check's stroke breaks out of, the nearest to a generic checked circle.
- **It is four flat shapes on a 32-unit grid with whole-number coordinates:** the tile, two rounded bars, and one polyline with round caps and joins, 3 units thick like the bars.
  - No gradient, shadow, outline or lettering.
- **Three colors:** the tile is `#1c843b`, the text lines are `#0d1117`, and the check is `#ffffff`.
- **Every pair holds at least 3:1,** the ratio WCAG 2.2's 1.4.11 asks of a graphic[^wcag-non-text-contrast], by its relative-luminance formula:

  | Pair                                 | Ratio |
  | ------------------------------------ | ----- |
  | tile on a light page `#ffffff`       | 4.76  |
  | tile on a dark page `#0d1117`        | 3.98  |
  | tile on a Dark dimmed page `#212830` | 3.13  |
  | check on the tile                    | 4.76  |
  | text lines on the tile               | 3.98  |
  - The page colors are GitHub's light and dark defaults and its Dark dimmed theme's `bgColor-default`[^primer-dark-dimmed].
  - One tile color clears all three, so the tile has no outline.
  - Dark lines and a white check on a mid-tone tile differ in lightness, so the mark reads in grayscale.
  - **Rejected:** `#1a7f37`, the first green, which held 5.08:1 on white but 2.93:1 on Dark dimmed.

- **The tile's corners are rounded, with a radius of 6 units,** so the file reads as a tile wherever it's shown as it is, such as GitHub's view of the file.
  - **Rejected:** a full square with no rounded corners, since GitHub rounds an avatar itself, which the owner turned down in [#330] because GitHub showed the file as a hard square.
- **`assets/logo.png` is a 512 by 512 pixel render, with transparent corners,** for the app's settings page, which takes a PNG, JPG or GIF under 1 megabyte and recommends 200 by 200 pixels[^github-app-badge].
  - **The app's badge background color is `1c843b`,** the tile's own, which the settings page asks for once a logo is uploaded[^github-app-badge], so the badge's circle and the tile are one color.
- **The social preview is a dark card, 1280 by 640 pixels:** the tile on the left, "okf-tools" in bold white beside it, and "Tools for Open Knowledge Format bundles" under the name, on `#0d1117`.
  - The group is centered, with 157 pixels of card on its left and right and 208 above and below, as measured on the render.
  - GitHub takes a PNG, JPG or GIF under 1 megabyte, and recommends 1280 by 640 pixels for the best display[^github-social-preview].
  - **Rejected:** a full green card with the mark drawn large and no tile, which loosens the mark.
  - **Rejected:** the tile stacked above the name on white, which blends into a light page.
  - **Rejected:** the name in a monospace face over `$ okf verify`, which doesn't say what OKF is.
- **The tagline is `#d1d7e0`, 38 pixels tall and medium weight,** 13.07:1 on the card; the name is 18.92:1, and the tile 3.98:1.
  - **Rejected:** `#9198a1` at 32 pixels and regular weight, 6.50:1, which passed but was hard to read at the 400 or so pixels a feed shows the card at.
- **The tagline has no full stop:** it is a label under a name, not a sentence.
- **The card's text is set in the system sans-serif,** so `assets/social-preview.svg` looks the same only where SF Pro is installed, and `assets/social-preview.png` is the file to upload.
- **The logo's four shapes are drawn the same in both SVGs,** so a change to the logo edits both files.
- **Each PNG is a render of its SVG,** exported from a browser or macOS's Preview on a Mac, where the card's font is installed; the repo holds no render script.
  - `logo.svg` has no size of its own, so its export is set to 512 by 512 pixels; the card's SVG is 1280 by 640.
  - A browser's export keeps the corners transparent only on a transparent background, such as headless Chrome's `--default-background-color=00000000`; without it, they come out white.
- **The README leads with the social preview by its relative path,** `assets/social-preview.png`, under its heading and badges, so each branch shows its own copy on GitHub.
  - **Rejected:** the logo alone, centered under the heading, which the card replaced in [#330].
  - **Rejected:** the card's SVG, whose text falls back to the viewer's sans-serif off a Mac.

## Why

- The owner picked the last-line concept from four, and the dark row card from four, in the session that filed [#229], then asked for a brighter tagline and settled it without a full stop.
- The app's avatar shows as small as 16 to 20 pixels beside a sign-off commit, so the mark is three strokes that survive that size.
- Green and a check already stand for a sign-off across GitHub, and the README's title carried a check when the logo was chosen.

## Consequences

- GitHub has no icon for a repo, which shows its owner's avatar; the social preview is the nearest thing.
- **Both images are uploaded by hand,** the logo on the app's settings page and the card under the repo's settings.
  - As read on 2026-12-02, GitHub's OpenAPI description has no path that writes an app's logo or a repo's social preview: `/app` and `/apps/{app_slug}` take only `GET`, and `PATCH /repos/{owner}/{repo}` has no image field[^github-rest-description].
  - As introspected the same day, the GraphQL API has no mutation for either[^github-graphql-mutations], and `UpdateRepositoryInput` has no image field[^github-graphql-inputs].
- A change to either SVG renders its PNG again and uploads it again.
- The npm package ships `README.md` without `assets/`, so the card on the package's npm page depends on npm resolving the relative path against the repo, unconfirmed as of 2026-12-10, since npm's page refuses a scripted read.

## Links

- [#229], the issue that added the logo and the social preview.
- [#330], the issue that rounded the logo's corners and made the README lead with the social preview.

[^github-app-badge]: GitHub's limits for a GitHub App's logo, and its badge background color.

[^github-graphql-inputs]: The fields `updateRepository` takes.

[^github-graphql-mutations]: The GraphQL API's mutations, none of which sets an app's logo or a repo's social preview.

[^github-rest-description]: The REST API's paths and their request bodies.

[^github-social-preview]: GitHub's limits and recommended size for a social preview image.

[^logo-svg]: `assets/logo.svg`, the logo's shapes and colors.

[^primer-dark-dimmed]: `--bgColor-default: #212830`.

[^social-preview-svg]: `assets/social-preview.svg`, the card's layout, type and colors.

[^wcag-non-text-contrast]: A graphic needed to understand content holds at least 3:1 against adjacent colors.

[#229]: https://github.com/jjloneman/okf-tools/issues/229
[#330]: https://github.com/jjloneman/okf-tools/issues/330
