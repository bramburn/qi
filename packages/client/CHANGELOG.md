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

### Changed

- Published to the public npm registry as `@bramburn/qi-client` at `0.85.1`, the first release under the `@bramburn` scope.

## [0.85.0-b1] - 2026-09-14

## [0.84.5] - 2026-08-30

## [0.84.4] - 2026-08-28

## [0.84.3] - 2026-08-24

## [0.84.2] - 2026-08-14

## [0.84.1] - 2026-08-07

## [0.84.0] - 2026-08-06

### Breaking Changes

- Replaced `SessionSummary` with durable `SessionMetadata` for `PiClient.listSessions()` and server snapshots; runtime state is available only from acquired session snapshots ([#7708](https://github.com/earendil-works/pi/pull/7708)).

### Added

- Added the experimental transport-neutral `PiClient` and multi-session `PiSessionHandle` APIs with structured `PiServerError` responses.
