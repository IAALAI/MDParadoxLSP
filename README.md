# CWT Victoria 3

Single-mod Victoria 3 language support for VS Code, built on the standalone
`cwtools-server` Rust language server.

This is a Victoria 3 downstream fork of
[CWTools MD Edition](https://github.com/MillenniumDawn/cwtools-vscode).
`engine/` contains the Rust workspace and `extension/` contains the VS Code
client. The extension package bundles `cwtools-server` and the Victoria 3 rules.

## Requirements

- Rust 1.88 or newer and Node.js 26 or newer for development.
- A Victoria 3 mod workspace with `.metadata/metadata.json` at its root.
- Set `cwt.cache.vic3` to the Victoria 3 `game` directory when Steam
  auto-discovery cannot find it.

The extension is intentionally single-workspace and Victoria 3 only. It does
not require or support another CWTools extension.

It activates only when the opened workspace root directly contains
`.metadata/metadata.json`.

## Development

```bash
source "$HOME/.cargo/env"
npm ci
npm run compile:code
npm run build -- package
```

The packaged VSIX is written to `artifacts/vsix/`.

See [the fork handoff](docs/VICTORIA3_FORK.md) for architecture, source
locations, verification and upstream contribution guidance.

## Features

- Diagnostics for Victoria 3 script.
- Completion, go-to-definition, references and rename.
- Semantic highlighting for keys, operators, literals, variables, `@constants`,
  types, enums, scopes and effect/trigger functions. The extension contributes
  semantic classification only; the active VS Code theme supplies colours.
- Hover documentation with localisation and source file locations.
- Bundled Victoria 3 rules with an optional `cwt.rulesFolder` override.
