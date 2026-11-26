# CWT Victoria 3 Fork Handoff

This repository is a Victoria 3-specific downstream fork of
[`MillenniumDawn/cwtools-vscode`](https://github.com/MillenniumDawn/cwtools-vscode).
It is one monorepo containing both the Rust language engine and the VS Code
extension.

Do not treat this as two independent repositories:

```text
MDParadoxLSP/
├── engine/     # Rust workspace, cwtools CLI and cwtools-server LSP
├── extension/  # VS Code host, grammars, bundled rules and tests
├── scripts/    # build and VSIX packaging
└── docs/       # extension and engine documentation
```

The extension launches the bundled `cwtools-server` language server over stdio. The server is
compiled from `engine/` and copied into the VSIX during packaging.

## Product boundary

- Victoria 3 only.
- Exactly one workspace root.
- The root must directly contain `.metadata/metadata.json`.
- No multi-mod, parent-mod merge, multi-root or graph user workflow.
- `gameplay/` is read-only official game content.
- Do not add `contributes.themes` or a “Set Color Theme” command.
- The LSP classifies semantic tokens; the user's selected VS Code theme owns
  the colours.

## Startup path

```text
workspace/.metadata/metadata.json
  -> extension/package/package.json activationEvents
  -> extension/src/host/extension.ts
  -> extension/src/host/lspClient.ts
  -> bin/server/cwtools-server/cwtools-server --stdio
  -> engine/crates/lsp/src/main.rs
  -> cwtools_lsp::run()
  -> workspace + base-game scan
  -> completion, hover, goto, semantic tokens, diagnostics
```

Important initialization values:

```text
language = vic3
rulesCache = extension/package/resources/rules/vic3
vanilla = Victoria 3/game
cacheDir = globalStorage/.../.cwt/vanilla
workspaceWideDiagnostics
localisationLanguages
```

## Source map

| Area | Source |
|---|---|
| Extension activation | `extension/src/host/extension.ts` |
| LSP client and init options | `extension/src/host/lspClient.ts` |
| Server executable resolution | `extension/src/host/engine.ts` |
| Extension manifest | `extension/package/package.json` |
| Server process entry | `engine/crates/lsp/src/main.rs` |
| LSP server state | `engine/crates/lsp/src/server.rs` |
| LSP configuration | `engine/crates/lsp/src/config.rs` |
| Completion request | `engine/crates/lsp/src/completion/request.rs` |
| Completion builders | `engine/crates/lsp/src/completion/builders.rs` |
| Hover | `engine/crates/lsp/src/hover.rs` |
| Go to definition | `engine/crates/lsp/src/navigation/goto.rs` |
| Semantic tokens | `engine/crates/lsp/src/semantic.rs` |
| Inlay hints | `engine/crates/lsp/src/inlay.rs` |
| Diagnostics | `engine/crates/lsp/src/validate.rs` |
| Type indexing | `engine/crates/index/src/collect.rs` |
| Alias validation | `engine/crates/validation/src/rule_core/alias.rs` |

## Current Victoria 3 work

- `c:`, `cu:`, `s:`, `sr:`, `g:`, `law_type:`, `scope:`, `var:` and other
  link prefixes complete indexed members.
- Completion token ranges include `:`, so replacing `c:` does not produce
  `c:c:BAF`.
- Prefixed alias patterns expand regional iterators such as
  `any_state_in_india` and `every_state_in_north_africa`.
- Empty-key completion does not expand every prefixed pattern and crowd out
  ordinary effects such as `set_variable`.
- Hover shows source and scope information for `ROOT`, `THIS`, `PREV`, `FROM`,
  variables and link members such as `c:BAF`.
- Ctrl+Click resolves full link tokens to indexed definitions.
- `name_field = "-"` uses the node key, which is required by several Victoria 3
  geographic and namespace definitions.
- `alias[trigger:scope_field]` keeps every overload, avoiding false CW240 on
  expressions such as `c:BAF ?= ROOT`.
- `@constant` is classified as the standard LSP `macro` token.

The bundled Victoria 3 rules include compatibility fixes for geographic region
short keys and the `terrain_manipulator` definition. Rules remain a separate
upstream repository and should generally be fixed in
`cwtools/cwtools-vic3-config`, not hard-coded into the Rust engine.

## Verification

From `MDParadoxLSP/`:

```bash
npm test
npm run check
```

From `MDParadoxLSP/engine/`:

```bash
source "$HOME/.cargo/env"
cargo fmt --all -- --check
cargo test --locked -p cwtools_lsp --test lsp
cargo test --locked -p cwtools_index -p cwtools_rules -p cwtools_validation
```

Package and inspect the VSIX:

```bash
cd MDParadoxLSP
npm run build -- package
python3 scripts/smoke_test_vsix.py artifacts/vsix --expected-version 0.1.5
```

The package must contain:

```text
bin/server/cwtools-server/cwtools-server
resources/rules/vic3/
```

It must not contain `themes/`.

## Debugging a live VS Code window

```bash
code --list-extensions --show-versions | rg cwt
pgrep -af 'cwtools-server/cwtools-server --stdio'
```

The extension log is under:

```text
~/.config/Code/logs/<session>/window*/exthost/ialaai.cwt-victoria3/CWT Victoria 3.log
```

If the installed extension is disabled, check:

```bash
sqlite3 ~/.config/Code/User/globalStorage/state.vscdb \
  "select value from ItemTable where key='extensionsIdentifiers/disabled';"
```

After installing or changing the extension, reload the VS Code window manually.

## Known gaps

The current semantic model is usable but not yet as rich as Paradox Chronicle:

- There is no standard `parameter` semantic token yet.
- Definition declarations and references are not consistently marked as
  declaration/reference.
- Some nested `root`/`ROOT` values can still degrade to a string token.
- Some trigger/effect keys can still degrade to `property`.
- Localisation references are not as finely classified as definition
  references.
- Inlay hints mainly cover localisation titles and scope transitions.

Do not solve these gaps by shipping a colour theme. Fix token classification and
let the active editor theme render it.

## Upstream strategy

The fork is selectively upstream-worthy. Do not send the entire product branch
as one upstream PR because many differences are intentional Victoria 3 product
decisions.

Good standalone upstream candidates:

1. `name_field = "-"` indexing.
2. Prefixed alias-pattern completion expansion.
3. Empty-token protection against prefixed-pattern completion flooding.
4. Data-link completion, hover and navigation for `c:`, `var:`, `scope:`, etc.
5. Including the prefix colon in the completion replacement range.
6. Retaining every scope-field alias overload.
7. `@constant` as a semantic `macro`.
8. Future generic `parameter` and declaration/reference improvements.

Keep out of generic upstream PRs:

- `.metadata` single-project activation.
- Victoria 3-only branding and settings.
- Removal of graph, multi-game and multi-root workflows.
- The decision not to ship colour themes.

Submit Victoria 3 rule corrections to `cwtools/cwtools-vic3-config`.

## Working rule for another AI

Before editing:

1. Read this document.
2. Check the current uncommitted diff.
3. Keep the Victoria 3 single-project boundary.
4. Add a regression test before or with a behaviour change.
5. Run the focused Rust, TypeScript and packaging tests.
6. Do not commit, push or rewrite history unless the user explicitly asks.
