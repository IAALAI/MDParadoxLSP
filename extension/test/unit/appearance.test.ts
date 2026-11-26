import { suite, test } from "vitest";
import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";

const packageJson = JSON.parse(
	fs.readFileSync(path.resolve(__dirname, "../../package/package.json"), "utf8"),
) as {
	contributes?: Record<string, unknown>;
};

suite("editor appearance ownership", () => {
	test("the language extension does not contribute colour themes", () => {
		assert.strictEqual(packageJson.contributes?.themes, undefined);
	});

	test("semantic highlighting uses the editor's selected theme", () => {
		const defaults = packageJson.contributes?.configurationDefaults as
			| Record<string, Record<string, unknown>>
			| undefined;
		assert.strictEqual(
			defaults?.["[cwt-victoria3]"]?.["editor.semanticHighlighting.enabled"],
			true,
		);
		assert.strictEqual(
			defaults?.["[cwt-victoria3]"]?.["workbench.colorTheme"],
			undefined,
		);
	});
});
