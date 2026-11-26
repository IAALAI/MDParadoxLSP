// Pure helpers for the background-reindex and ignore settings, split out from
// lspClient.ts (which imports vscode) so the node unit tests can exercise them.

// The server reads remapped keys (ignoreFilePatterns/ignoredErrorCodes); the
// `cwtools.*` settings use different names. Map them here so both the initial
// initializationOptions and the live didChangeConfiguration payload agree.
// ignore_patterns are already globs; errors.ignorefiles lists bare file names
// or globs, which the server now matches at any depth on its own (a pattern
// with no path separator matches the name regardless of where it sits).
export function mapIgnoreOptions(
	ignorePatterns: readonly string[] | undefined,
	ignoreFiles: readonly string[] | undefined,
	ignoredCodes: readonly string[] | undefined,
): { ignoreFilePatterns: string[]; ignoredErrorCodes: string[] } {
	return {
		ignoreFilePatterns: [...(ignorePatterns ?? []), ...(ignoreFiles ?? [])],
		ignoredErrorCodes: [...(ignoredCodes ?? [])],
	};
}

// Minutes between the server's periodic background re-index passes. An unset
// setting (undefined) falls back to 30; an explicit 0 disables the loop and is
// preserved, as are the user's negative/fractional values (the server clamps).
export function normalizeBackgroundReindexMinutes(
	value: number | undefined,
): number {
	return value ?? 30;
}

// Seconds of user inactivity before a background pass is allowed to start, so
// a rescan never competes with a request the user is waiting on. Unset falls
// back to the server's own default of 15.
export function normalizeBackgroundReindexIdleSeconds(
	value: number | undefined,
): number {
	return value ?? 15;
}

export type HoverScopeDisplay = "context" | "resolved";

export type FormattingIndentStyle = "space" | "tab";

export interface LiveServerSettings {
	diagnosticsBaseline: string;
	localisationLanguages: string[];
	workspaceWideDiagnostics: boolean;
	hoverShowAllLanguages: boolean;
	hoverDebug: boolean;
	hoverScopeDisplay: HoverScopeDisplay;
	formattingIndentStyle: FormattingIndentStyle;
	formattingIndentSize: number;
	formattingMaxLineWidth: number;
	formattingTrimTrailingWhitespace: boolean;
	formattingInsertFinalNewline: boolean;
}

// Settings that take effect without restarting the language server. The graph
// and trace settings are handled by their respective VS Code clients; the
// remaining keys are sent in the mapped didChangeConfiguration payload.
export const LIVE_SETTINGS_KEYS = [
	"cwt.errors.ignore",
	"cwt.errors.ignorefiles",
	"cwt.diagnostics.workspaceWide",
	"cwt.diagnostics.baselineFile",
	"cwt.ignore_patterns",
	"cwt.backgroundReindex.intervalMinutes",
	"cwt.backgroundReindex.idleSeconds",
	"cwt.localisation.languages",
	"cwt.localisation.hoverShowAllLanguages",
	"cwt.hover.debug",
	"cwt.hover.scopeDisplay",
	"cwt.formatting.indentStyle",
	"cwt.formatting.indentSize",
	"cwt.formatting.maxLineWidth",
	"cwt.formatting.trimTrailingWhitespace",
	"cwt.formatting.insertFinalNewline",
	"cwt.trace.server",
	// Consumed locally by the rules-file watcher; it needs no server setting.
	"cwt.rules.autoReload",
	// Resolved into `rulesCache` and reloaded by the server configuration path.
	"cwt.rulesFolder",
] as const;

// These settings are read only while the extension or server starts. Keep this
// list disjoint from LIVE_SETTINGS_KEYS so every contributed setting has one
// clear change path.
export const RELOAD_SETTINGS_KEYS = [
	"cwt.enable",
	"cwt.inlayHints.locTitles",
	"cwt.inlayHints.scopes",
	"cwt.cache.vic3",
	"cwt.profiling",
] as const;

export function isLiveSettingsChange(e: {
	affectsConfiguration(section: string): boolean;
}): boolean {
	return LIVE_SETTINGS_KEYS.some((k) => e.affectsConfiguration(k));
}

export function isReloadSettingsChange(e: {
	affectsConfiguration(section: string): boolean;
}): boolean {
	return RELOAD_SETTINGS_KEYS.some((k) => e.affectsConfiguration(k));
}

// The didChangeConfiguration payload pushed on a live settings edit: mapped
// ignore/reindex settings plus the localisation, diagnostics, and hover settings
// the server accepts after startup.
export function buildSettingsPayload<T extends object>(
	ignoreOptions: T,
	minutes: number | undefined,
	idleSeconds: number | undefined,
	liveSettings: LiveServerSettings,
): T & {
	backgroundReindexIntervalMinutes: number;
	backgroundReindexIdleSeconds: number;
} & LiveServerSettings {
	return {
		...ignoreOptions,
		backgroundReindexIntervalMinutes:
			normalizeBackgroundReindexMinutes(minutes),
		backgroundReindexIdleSeconds:
			normalizeBackgroundReindexIdleSeconds(idleSeconds),
		...liveSettings,
	};
}
