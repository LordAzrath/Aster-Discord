# Aster Companion 1.2.15

## Termux command-result reliability

- Interpret Termux's documented `err = Activity.RESULT_OK` (-1) sentinel as a successful internal result.
- Treat missing result bundles and all other internal-error values as failures.
- Keep the actual shell exit status as the command success check, but do not display routine exit-code metadata in the output panel.
- Preserve stdout, stderr and Termux error details for diagnosis.
- Keep command queue, activity history and Home status aligned with the normalized result.

## Companion visual refresh

- Replace independent accent and launcher-icon pickers with five complete visual themes: Minimal, Celestial, Fantasy, Aurora and Ember.
- Visual themes control the palette, backgrounds, surfaces, highlights and matching launcher icon.
- Keep Light and Ash Dark as a separate brightness-mode choice within each visual theme.
- Restore Minimal to the earlier deep navy / teal Aster appearance.
- Restyle the command output window to follow the active theme, with a distinct operation header and improved output spacing.

## Settings interaction repair

- Keep every settings row tappable and add a clearly visible, independently clickable **Open** button. This covers visual theme, display mode, density, Home customisation, notifications, privacy and advanced settings.

## Theme artwork refresh

- Restore Minimal's reference identity: a luminous four-point star inside a curved diamond outline on deep navy.
- Redesign Celestial as a moon-and-orbit motif, Fantasy as an ornate arcane crest, Aurora as layered northern-light ribbons, and Ember as a rising flame with a bright core.
- Provide a separate Light and Ash Dark launcher icon for every visual theme (10 launcher variants total).
- Keep visual theme and brightness mode independent; changing either updates the app palette and matching launcher icon.
- Give each theme a more vivid, higher-contrast palette while retaining the selected theme's identity in both brightness modes.

## Release

- Android Companion version: 1.2.15.
- Android version code: 46.
- Node package and Windows Companion versions remain unchanged.
