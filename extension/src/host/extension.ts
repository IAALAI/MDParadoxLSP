/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as path from "path";
import * as vscode from "vscode";
import type { ExtensionContext, WorkspaceFolder } from "vscode";
import { workspace, window, commands, l10n } from "vscode";
import type { LanguageClient } from "vscode-languageclient/node";

import { serverExe as resolveServerExe } from "./engine";
import { resolveRulesCache, fetchRulesInBackground } from "./rulesSetup";
import { prepareClientStart } from "./startupPreparation";
import {
	createLanguageClient,
	observeRulesFileNotifications,
	observeWatchedFileEvents,
	readVic3CacheSetting,
} from "./lspClient";
import { registerServerNotifications, type InitialScanOutcome } from "./serverNotifications";
import { registerDocumentLanguage } from "./documentLanguage";
import { gameContentRoots } from "./gameContentRoots";
import { registerCommands } from "./commands";
import { registerNotStartedReport, registerSetupReport } from "./setupReport";
import { setTrustedRoots } from "./trustedPaths";
import { initializeLogger, logInfo, logError, errorMessage } from "./logger";
import { showServerBlockedDialog } from "./serverBlockedDialog";
import type * as GraphPanelModule from "./graphPanel";

let defaultClient: LanguageClient;
// The dir resolveRulesCache/fetchRulesInBackground clone into, keyed by
// language below it. Exposed via CwtoolsApi so the rules-sync host suite
// can find what activation chose without guessing globalStorage's path.
let rulesCacheRoot: string | undefined;
// The status item's text getter, once registerServerNotifications has run.
let statusText: (() => string | undefined) | undefined;
let notifyStopped: (() => void) | undefined;

// What activate() hands back to the host tests.
export interface CwtoolsApi {
	graphPanel(): Promise<typeof GraphPanelModule>;
	/** Commands the running server advertised, empty if it never started. */
	serverCommands(): readonly string[];
	/** The running client's output, without exposing the client itself. */
	serverOutputChannel():
		| Pick<vscode.LogOutputChannel, "appendLine" | "info">
		| undefined;
	/** The rules cache root dir, once activation has resolved it. */
	rulesCacheRoot(): string | undefined;
	/** The status bar item's current text, once activation has created it. */
	serverStatusText(): string | undefined;
	/** PID of the child owned by this client, for lifecycle diagnostics. */
	serverProcessId(): number | undefined;
	/** Observe watched-file events for one URI forwarded to LSP in host tests. */
	observeServerWatchedFileEvents(uri: string): {
		count: () => number;
		dispose: () => void;
	};
	/** Observe outgoing external-rules notifications for host tests. */
	observeRulesFileNotifications(): ReturnType<typeof observeRulesFileNotifications>;
	/** This module's deactivate(), which no VS Code API lets a test call. */
	deactivate(): Thenable<void> | undefined;
}

export async function activate(context: ExtensionContext): Promise<CwtoolsApi> {
	const api: CwtoolsApi = {
		graphPanel: () => import("./graphPanel"),
		serverCommands: () =>
			defaultClient?.initializeResult?.capabilities.executeCommandProvider
				?.commands ?? [],
		serverOutputChannel: () => defaultClient?.outputChannel,
		rulesCacheRoot: () => rulesCacheRoot,
		serverStatusText: () => statusText?.(),
		serverProcessId: () => defaultClient?.serverProcess?.pid,
		observeServerWatchedFileEvents: observeWatchedFileEvents,
		observeRulesFileNotifications,
		deactivate,
	};
	if (
		workspace.getConfiguration("cwt").get<boolean>("enable", true) === false
	) {
		registerNotStartedReport(context, "the cwt.enable setting is false");
		return api;
	}
	const folders = workspace.workspaceFolders ?? [];
	const selectedRoot = folders.length === 1 ? folders[0] : undefined;
	let hasMetadata = false;
	if (selectedRoot) {
		try {
			const stat = await workspace.fs.stat(
				vscode.Uri.joinPath(selectedRoot.uri, ".metadata", "metadata.json"),
			);
			hasMetadata = (stat.type & vscode.FileType.File) !== 0;
		} catch {
			hasMetadata = false;
		}
	}
	void commands.executeCommand(
		"setContext",
		"cwtEnabled",
		hasMetadata,
	);
	if (!selectedRoot || !hasMetadata) {
		registerNotStartedReport(
			context,
			selectedRoot
				? "the workspace root has no .metadata/metadata.json file"
				: "CWT Victoria 3 requires exactly one workspace folder",
		);
		return api;
	}
	const root = selectedRoot;

	const outputChannel = window.createOutputChannel("CWT Victoria 3", { log: true });
	context.subscriptions.push(outputChannel);
	initializeLogger(outputChannel);

	// Writable, per-extension cache dir. globalStorage survives extension
	// updates and is writable everywhere; the install dir (extensionPath) is
	// wiped on every update and can be read-only.
	const cacheDir = path.join(context.globalStorageUri.fsPath, ".cwt");
	rulesCacheRoot = cacheDir;

	const init = async function (
		language: string,
		workspaceFolder: WorkspaceFolder,
		detectedBy: "markers" | "executable" | "default",
	) {
		// Include `.` in the word pattern so a dotted event/decision id
		// (`namespace.1`) selects whole on double-click and resolves via
		// go-to-definition, instead of splitting at the dot. (#39)
		const langConfigDisposable = vscode.languages.setLanguageConfiguration(
			"cwt-victoria3",
			{ wordPattern: /"?([^\s]+)"?/ },
		);
		context.subscriptions.push(langConfigDisposable);

		// The Rust language server, bundled per-platform. Resolve the binary for
		// this platform or bail with a clear message.
		const serverExe = resolveServerExe(context);
		registerSetupReport(context, () => defaultClient, {
			language,
			detectedBy,
			serverExe,
			cacheDir,
			workspaceFolder,
		});
		if (!serverExe) {
			// Not awaited: an error notification stays up until it is dismissed, so
			// awaiting it parks activation forever wherever nobody can click it,
			// which is exactly the headless extension host the tests run in.
			void window.showErrorMessage(
				l10n.t(
					"CWTools: no language server binary found. Re-install the extension or build the server.",
				),
			);
			return;
		}
		logInfo(`Using server: ${serverExe}`);

		const bundledRules = context.asAbsolutePath(
			path.join("resources", "rules", "vic3"),
		);
		const resolveRules = () =>
			Promise.resolve(resolveRulesCache(
				language,
				workspaceFolder.uri.fsPath,
				bundledRules,
			));
		const { rulesCache, fetchUpstream } = await prepareClientStart(
			serverExe,
			resolveRules,
		);

		// Where a location the server reports is allowed to point. Anything else
		// needs the user to confirm before it opens (see trustedPaths.ts).
		const trustedRulesRoots = (rulesPath: string) =>
			setTrustedRoots([
				cacheDir,
				rulesPath,
				readVic3CacheSetting(),
			]);
		trustedRulesRoots(rulesCache);
		// No notifications yet, so nothing may authorize a rules reload.
		let initialScanDone: () => Promise<InitialScanOutcome> = () =>
			Promise.resolve({ kind: "stopped", isCurrent: () => false });
		const fetchRules = (client: LanguageClient) => {
			void fetchRulesInBackground(
				language,
				cacheDir,
				client,
				initialScanDone,
				context.globalState,
			);
		};

		// registerServerNotifications (below) owns markStopped, but the
		// errorHandler that calls it has to be in clientOptions before the
		// client exists, so this holder lets the client be created first.
		const client = createLanguageClient(
			context,
			{
				language,
				serverExe,
				cacheDir,
				rulesCache,
				resolveRulesCache: resolveRules,
				onRulesCacheChanged: trustedRulesRoots,
				fetchRules,
				workspaceFolder,
			},
			() => notifyStopped?.(),
		);
		defaultClient = client;
		client.registerProposedFeatures();

		const readContentRoots = () => {
			return gameContentRoots(workspaceFolder.uri.fsPath, [], undefined);
		};
		const tracker = await registerDocumentLanguage(
			context,
			client,
			"cwt-victoria3",
			readContentRoots,
		);
		const notifications = registerServerNotifications(context, client, tracker.updateServerContentRoots);
		initialScanDone = notifications.initialScanDone;
		statusText = notifications.statusText;
		notifyStopped = notifications.markStopped;

		registerCommands(context, client, tracker, serverExe, language, workspaceFolder);
		// Activation returns before this point when CWT Victoria 3 is disabled,
		// has no metadata marker, or has no server binary. The palette hides the client-owned
		// commands until they exist, so they cannot dead-end in "command not found".
		void commands.executeCommand("setContext", "cwtCommandsRegistered", true);

		// Subscriptions are pushed here so the client is disposed with the extension.
		context.subscriptions.push(client);
		try {
			await client.start();
			// Classify the already-focused editor now that getFileTypes can be
			// answered. Not awaited: activation shouldn't wait on a server round-trip.
			void tracker.classifyActiveEditor();
			// Clone/pull the rules repo without blocking activation; the server
			// reloads its rules once the fetch lands (see rulesSetup.ts).
			if (fetchUpstream) fetchRules(client);
		} catch (err) {
			const msg = errorMessage(err);
			logError("client.start() error", err);
			if (showServerBlockedDialog(err, serverExe)) {
				return;
			}
			window.showErrorMessage(
				l10n.t("CWTools language server failed to start: {0}", msg),
			);
			return;
		}
	};

	await init("vic3", root, "markers");

	return api;
}

// VS Code awaits a thenable returned from deactivate(), but it does not await
// the disposal of context.subscriptions, so returning stop() here is what lets
// the LSP shutdown/exit handshake finish and the server exit on its own rather
// than dying with the extension host. (#502)
export function deactivate(): Thenable<void> | undefined {
	notifyStopped?.();
	// stop() throws unless the client is Running, same as restart()'s stop half.
	return defaultClient?.isRunning() ? defaultClient.stop() : undefined;
}
