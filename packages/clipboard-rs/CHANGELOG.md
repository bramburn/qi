# Changelog

## [Unreleased]

## [0.87.4] - 2026-12-06

## [0.87.3] - 2026-12-05

## [0.87.2] - 2026-12-05

## [0.87.1] - 2026-12-05

## [0.87.0] - 2026-11-30

## [0.86.3] - 2026-11-24

## [0.86.2] - 2026-11-23

## [0.86.1] - 2026-11-23

## [0.86.0] - 2026-11-23

## [0.85.3] - 2026-11-21

## [0.85.2]

### Fixed

- Corrected the package name to `@bramburn/qi-clipboard-rs` so the coding-agent native loader resolves it instead of always falling back to `@mariozechner/clipboard`.
- Added `require` and `default` export conditions so CommonJS `require("@bramburn/qi-clipboard-rs")` no longer throws `ERR_PACKAGE_PATH_NOT_EXPORTED`.

## [0.85.1]

### Changed

- Published to the public npm registry as `@bramburn/qi-clipboard-rs` at `0.85.1`, the first release under the `@bramburn` scope.