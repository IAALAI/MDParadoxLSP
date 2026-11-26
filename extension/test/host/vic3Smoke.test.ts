import * as assert from "assert";
import * as path from "path";
import * as vscode from "vscode";
import { activate, EXTENSION_ID } from "../support/utils";

const workspaceRoot = () => {
	const root = vscode.workspace.workspaceFolders?.[0]?.uri;
	assert.ok(root, "the Vic3 smoke fixture must be open");
	return root;
};

const waitFor = async <T>(
	read: () => T | Promise<T | undefined>,
	timeoutMs = 30_000,
): Promise<T> => {
	const deadline = Date.now() + timeoutMs;
	let last: T | undefined;
	while (Date.now() < deadline) {
		last = await read();
		if (last !== undefined) return last;
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error("timed out waiting for the Vic3 language server");
};

suite("CWT Victoria 3 host smoke", function (this: Mocha.Suite) {
	this.timeout(90_000);

	test("activates from .metadata and exposes the single-core server", async function () {
		const api = await activate();
		assert.ok(api);
		const extension = vscode.extensions.getExtension(EXTENSION_ID);
		assert.strictEqual(extension?.isActive, true);
		assert.ok(api.serverProcessId(), "the cwtools-server process should be running");
		await waitFor(() =>
			api.serverCommands().includes("getFileTypes") ? true : undefined,
		);
		const commands = await vscode.commands.getCommands();
		for (const command of [
			"cwt.restartServer",
			"cwt.showOutput",
			"cwt.reindexWorkspace",
			"cwt.validateWorkspace",
		]) {
			assert.ok(commands.includes(command), `${command} should be registered`);
		}
	});

	test("opens Vic3 scripts with the dedicated language and semantic highlighting", async function () {
		const uri = vscode.Uri.joinPath(
			workspaceRoot(),
			"common",
			"scripted_effects",
			"32_revolution_origin.txt",
		);
		const document = await vscode.workspace.openTextDocument(uri);
		await vscode.window.showTextDocument(document);
		assert.strictEqual(document.languageId, "cwt-victoria3");
		assert.notStrictEqual(
			vscode.workspace
				.getConfiguration("editor", uri)
				.get<boolean | string>("semanticHighlighting.enabled"),
			false,
		);
	});

	test("Ctrl+Click resolves a scripted-effect call and hover reports its source", async function () {
		const eventUri = vscode.Uri.joinPath(
			workspaceRoot(),
			"events",
			"32_revolution_origin.txt",
		);
		const definitionUri = vscode.Uri.joinPath(
			workspaceRoot(),
			"common",
			"scripted_effects",
			"32_revolution_origin.txt",
		);
		const document = await vscode.workspace.openTextDocument(eventUri);
		await vscode.window.showTextDocument(document);
		const line = document
			.getText()
			.split("\n")
			.findIndex((text) => text.includes("ttl_revolution_origin_refresh"));
		assert.ok(line >= 0);
		const column = document.lineAt(line).text.indexOf("ttl_revolution_origin_refresh");
		const position = new vscode.Position(line, column + 2);

		const locations = await waitFor(async () => {
			const result = await vscode.commands.executeCommand<vscode.Location[]>(
				"vscode.executeDefinitionProvider",
				eventUri,
				position,
			);
			return result?.length ? result : undefined;
		});
		const target = locations.find(
			(location) => location.uri.fsPath === definitionUri.fsPath,
		);
		assert.ok(target, "definition should point at the scripted effect file");

		const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
			"vscode.executeHoverProvider",
			eventUri,
			position,
		);
		const text = (hovers ?? [])
			.flatMap((hover) => hover.contents)
			.map((content) => (typeof content === "string" ? content : content.value))
			.join("\n");
		assert.match(text, /Source:/);
		assert.ok(text.includes(path.basename(definitionUri.fsPath)));
	});

	test("provides effect completions inside a scripted effect body", async function () {
		const uri = vscode.Uri.joinPath(
			workspaceRoot(),
			"common",
			"scripted_effects",
			"completion_probe.txt",
		);
		const document = await vscode.workspace.openTextDocument(uri);
		await vscode.window.showTextDocument(document);
		const list = await waitFor(async () => {
			const result = await vscode.commands.executeCommand<vscode.CompletionList>(
				"vscode.executeCompletionItemProvider",
				uri,
				new vscode.Position(1, 5),
			);
			const labels = result?.items.map((item) =>
				typeof item.label === "string" ? item.label : item.label.label,
			);
			return labels?.includes("set_variable") ? result : undefined;
		});
		const labels = list.items.map((item) =>
			typeof item.label === "string" ? item.label : item.label.label,
		);
		assert.ok(labels.includes("set_variable"));
	});

	test("offers country tags after c: and documents ROOT/c:TAG", async function () {
		const completionUri = vscode.Uri.joinPath(
			workspaceRoot(),
			"common",
			"scripted_effects",
			"cwt_scope_probe.txt",
		);
		const completionDoc = await vscode.workspace.openTextDocument(completionUri);
		await vscode.window.showTextDocument(completionDoc);
		const list = await waitFor(async () => {
			const result = await vscode.commands.executeCommand<vscode.CompletionList>(
				"vscode.executeCompletionItemProvider",
				completionUri,
				new vscode.Position(1, 3),
			);
			const labels = result?.items.map((item) =>
				typeof item.label === "string" ? item.label : item.label.label,
			);
			return labels?.includes("c:BAF") ? result : undefined;
		});
		const labels = list.items.map((item) =>
			typeof item.label === "string" ? item.label : item.label.label,
		);
		assert.ok(labels.includes("c:BAF"), `country tags missing: ${labels.join(", ")}`);

		const hoverUri = vscode.Uri.joinPath(
			workspaceRoot(),
			"common",
			"scripted_effects",
			"30_baf.txt",
		);
		const hoverDoc = await vscode.workspace.openTextDocument(hoverUri);
		await vscode.window.showTextDocument(hoverDoc);
		const hoverText = async (word: string): Promise<string> => {
			const line = hoverDoc
				.getText()
				.split("\n")
				.findIndex((text) => text.includes(word));
			assert.ok(line >= 0, `${word} should be present in the smoke fixture`);
			const column = hoverDoc.lineAt(line).text.indexOf(word);
			const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
				"vscode.executeHoverProvider",
				hoverUri,
				new vscode.Position(line, column + 1),
			);
			return (hovers ?? [])
				.flatMap((hover) => hover.contents)
				.map((content) => (typeof content === "string" ? content : content.value))
				.join("\n");
		};
		const tagHover = await hoverText("c:RUS");
		assert.match(tagHover, /Link member/);
		assert.match(tagHover, /Source:/);
		const rootHover = await hoverText("ROOT");
		assert.match(rootHover, /Scope keyword/);
	});
});
