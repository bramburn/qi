import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONFIG_DIR_NAME, ENV_AGENT_DIR } from "../src/config.ts";
import { migrateBannedWordsSettings, runMigrations } from "../src/migrations.ts";

describe("banned-words settings migration", () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		for (const dir of tempDirs.splice(0)) {
			fs.rmSync(dir, { recursive: true, force: true });
		}
		vi.restoreAllMocks();
	});

	function createTempDir(): string {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qi-banned-words-migration-test-"));
		tempDirs.push(dir);
		return dir;
	}

	function withAgentDir(agentDir: string, fn: () => void): void {
		const previousAgentDir = process.env[ENV_AGENT_DIR];
		process.env[ENV_AGENT_DIR] = agentDir;
		try {
			fn();
		} finally {
			if (previousAgentDir === undefined) {
				delete process.env[ENV_AGENT_DIR];
			} else {
				process.env[ENV_AGENT_DIR] = previousAgentDir;
			}
		}
	}

	it("strips the retired keys from global and project settings while keeping other keys", () => {
		const agentDir = createTempDir();
		const cwd = createTempDir();
		const projectDir = path.join(cwd, CONFIG_DIR_NAME);
		fs.mkdirSync(projectDir, { recursive: true });

		fs.writeFileSync(
			path.join(agentDir, "settings.json"),
			JSON.stringify({
				filterBannedWords: false,
				bannedWordsPath: ["/tmp/words.txt"],
				bannedWords: ["term"],
				thinkingLevel: "high",
			}),
			"utf-8",
		);
		fs.writeFileSync(
			path.join(projectDir, "settings.json"),
			JSON.stringify({ filterBannedWords: true, defaultTools: ["read"] }),
			"utf-8",
		);

		withAgentDir(agentDir, () => migrateBannedWordsSettings(cwd));

		const globalSettings = JSON.parse(fs.readFileSync(path.join(agentDir, "settings.json"), "utf-8")) as Record<
			string,
			unknown
		>;
		expect(globalSettings).toEqual({ thinkingLevel: "high" });
		const projectSettings = JSON.parse(fs.readFileSync(path.join(projectDir, "settings.json"), "utf-8")) as Record<
			string,
			unknown
		>;
		expect(projectSettings).toEqual({ defaultTools: ["read"] });
	});

	it("is idempotent and leaves malformed settings untouched", () => {
		const agentDir = createTempDir();
		const cwd = createTempDir();
		const settingsPath = path.join(agentDir, "settings.json");
		fs.writeFileSync(settingsPath, JSON.stringify({ thinkingLevel: "low" }), "utf-8");
		const before = fs.readFileSync(settingsPath, "utf-8");

		withAgentDir(agentDir, () => {
			migrateBannedWordsSettings(cwd);
			migrateBannedWordsSettings(cwd);
		});

		expect(fs.readFileSync(settingsPath, "utf-8")).toBe(before);

		fs.writeFileSync(settingsPath, "{ not json", "utf-8");
		withAgentDir(agentDir, () => expect(() => migrateBannedWordsSettings(cwd)).not.toThrow());
		expect(fs.readFileSync(settingsPath, "utf-8")).toBe("{ not json");
	});

	it("runs the banned-words migration as part of startup migrations", () => {
		const agentDir = createTempDir();
		const cwd = createTempDir();
		fs.writeFileSync(
			path.join(agentDir, "settings.json"),
			JSON.stringify({ filterBannedWords: true, thinkingLevel: "high" }),
			"utf-8",
		);
		vi.spyOn(console, "log").mockImplementation(() => {});

		withAgentDir(agentDir, () => runMigrations(cwd));

		const settings = JSON.parse(fs.readFileSync(path.join(agentDir, "settings.json"), "utf-8")) as Record<
			string,
			unknown
		>;
		expect(settings.filterBannedWords).toBeUndefined();
		expect(settings.thinkingLevel).toBe("high");
	});
});
