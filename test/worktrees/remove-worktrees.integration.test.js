import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import { REFUSAL_REASONS } from "../../src/worktrees/constants.js";
import { gitWorktreeSystem } from "../../src/worktrees/git-worktree-system.js";
import { removeWorktrees } from "../../src/worktrees/remove-worktrees.js";

const execFileAsync = promisify(execFile);
/** Deeper than Windows' 260-character MAX_PATH once joined to the temporary folder. */
const LONG_PATH_MIN_LENGTH = 300;
/** Identity for the fixture commits, so the test does not depend on the machine's git config. */
const GIT_IDENTITY = ["-c", "user.name=golfo-cleaner test", "-c", "user.email=test@example.invalid"];

/**
 * Runs git in a folder.
 * @param {string} folderPath - Folder git runs in.
 * @param {string[]} gitArguments - Arguments after `-C <folder>`.
 * @returns {Promise<string>} Standard output.
 */
async function git(folderPath, gitArguments) {
  const { stdout } = await execFileAsync("git", [...GIT_IDENTITY, "-C", folderPath, ...gitArguments]);
  return stdout;
}

/** Collects messages sent to `log` and `warn`. */
function createOutput() {
  /** @type {string[]} */
  const warnings = [];
  return {
    warnings,
    log: () => {},
    /** @param {string} message */
    warn: (message) => warnings.push(message),
  };
}

describe("removeWorktrees with real git", () => {
  /** @type {string} */
  let fixtureFolder;
  /** @type {string} */
  let mainPath;

  before(async () => {
    // The native real path expands short (8.3) names, such as the Windows runner's RUNNER~1, into the long path git
    // and the cleanup report.
    fixtureFolder = realpathSync.native(mkdtempSync(path.join(tmpdir(), "golfo-cleaner-worktrees-")));
    mainPath = path.join(fixtureFolder, "app");
    mkdirSync(mainPath);
    await git(mainPath, ["init", "--initial-branch=main"]);
    writeFileSync(path.join(mainPath, ".gitignore"), "node_modules/\n");
    await git(mainPath, ["add", ".gitignore"]);
    await git(mainPath, ["commit", "-m", "initial commit"]);
    appendFileSync(path.join(mainPath, ".git", "info", "exclude"), "/.env.local\n.next/\n");
  });

  after(() => {
    rmSync(fixtureFolder, { recursive: true, force: true, maxRetries: 5 });
  });

  /**
   * Adds a linked worktree on its own branch.
   * @param {string} name - Folder and branch name.
   * @returns {Promise<string>} Worktree folder.
   */
  async function addWorktree(name) {
    const worktreePath = path.join(fixtureFolder, name);
    await git(mainPath, ["worktree", "add", "-b", name, worktreePath]);
    return worktreePath;
  }

  it("removes a worktree whose node_modules goes beyond Windows' path limit and keeps its branch", async () => {
    const worktreePath = await addWorktree("feature-long-paths");
    let deepFolder = path.join(worktreePath, "node_modules");
    while (deepFolder.length < LONG_PATH_MIN_LENGTH) deepFolder = path.join(deepFolder, "nested-package-folder");
    mkdirSync(deepFolder, { recursive: true });
    writeFileSync(path.join(deepFolder, "index.js"), "module.exports = {};\n");

    mkdirSync(path.join(worktreePath, ".next"));
    writeFileSync(path.join(worktreePath, ".next", "cache.txt"), "generated\n");

    const output = createOutput();
    const result = await removeWorktrees({ paths: [worktreePath], currentDirectory: fixtureFolder, ...output });

    assert.deepEqual(result, { removedPaths: [worktreePath], refused: [], failed: [] }, output.warnings.join("\n"));
    assert.equal(existsSync(worktreePath), false);
    const worktreeList = await git(mainPath, ["worktree", "list", "--porcelain"]);
    assert.doesNotMatch(worktreeList, /feature-long-paths/u);
    assert.match(await git(mainPath, ["branch", "--list", "feature-long-paths"]), /feature-long-paths/u);
  });

  it("removes the folder a failed git worktree remove leaves behind, holding only node_modules", async () => {
    // Reproduces what `git worktree remove` leaves on Windows after "Filename too long": git already dropped the
    // record and the .git file, so only node_modules remains in an unregistered folder.
    const worktreePath = await addWorktree("feature-failed-remove");
    mkdirSync(path.join(worktreePath, "node_modules", "some-package"), { recursive: true });
    await git(mainPath, ["worktree", "remove", "--force", worktreePath]).catch(() => {});
    if (existsSync(worktreePath)) rmSync(path.join(worktreePath, ".git"), { force: true });
    mkdirSync(path.join(worktreePath, "node_modules", "some-package"), { recursive: true });
    await git(mainPath, ["worktree", "prune"]);

    const result = await removeWorktrees({ paths: [worktreePath], currentDirectory: fixtureFolder, ...createOutput() });
    assert.deepEqual(result.removedPaths, [worktreePath]);
    assert.equal(existsSync(worktreePath), false);
  });

  it("keeps a worktree with an untracked file unless forced", async () => {
    const worktreePath = await addWorktree("feature-untracked");
    writeFileSync(path.join(worktreePath, "notes.txt"), "work in progress\n");

    const kept = await removeWorktrees({ paths: [worktreePath], currentDirectory: fixtureFolder, ...createOutput() });
    assert.deepEqual(kept.refused, [{ path: worktreePath, reason: REFUSAL_REASONS.UNCOMMITTED_CHANGES }]);
    assert.equal(existsSync(path.join(worktreePath, "notes.txt")), true);

    const forced = await removeWorktrees({
      paths: [worktreePath],
      force: true,
      currentDirectory: fixtureFolder,
      ...createOutput(),
    });
    assert.deepEqual(forced.removedPaths, [worktreePath]);
    assert.equal(existsSync(worktreePath), false);
  });

  it("keeps locally ignored files even when removal is forced", async () => {
    const worktreePath = await addWorktree("feature-local-environment");
    const localFile = path.join(worktreePath, ".env.local");
    writeFileSync(localFile, "local settings\n");

    const output = createOutput();
    const result = await removeWorktrees({
      paths: [worktreePath],
      force: true,
      currentDirectory: fixtureFolder,
      ...output,
    });

    assert.deepEqual(result.refused, [{ path: worktreePath, reason: "protected-local-path" }]);
    assert.deepEqual(result.removedPaths, []);
    assert.match(output.warnings.join("\n"), /\.env\.local/u);
    assert.equal(readFileSync(localFile, "utf8"), "local settings\n");
  });

  it("keeps ignored directories outside the root artifact locations in a dry run", async () => {
    const worktreePath = await addWorktree("feature-nested-artifact");
    const nestedFolder = path.join(worktreePath, "project", ".next");
    mkdirSync(nestedFolder, { recursive: true });
    writeFileSync(path.join(nestedFolder, "personal.txt"), "local data\n");

    const result = await removeWorktrees({
      paths: [worktreePath],
      dryRun: true,
      currentDirectory: fixtureFolder,
      ...createOutput(),
    });

    assert.deepEqual(result.refused, [{ path: worktreePath, reason: "protected-local-path" }]);
    assert.deepEqual(result.removedPaths, []);
  });

  it("keeps a worktree if the adapter cannot inspect ignored files", async () => {
    const worktreePath = await addWorktree("feature-older-adapter");
    const localFile = path.join(worktreePath, ".env.local");
    writeFileSync(localFile, "local settings\n");
    const { findProtectedLocalPath, ...legacySystem } = gitWorktreeSystem;
    const output = createOutput();

    const result = await removeWorktrees({
      paths: [worktreePath],
      currentDirectory: fixtureFolder,
      system: legacySystem,
      ...output,
    });

    assert.deepEqual(result.refused, [{ path: worktreePath, reason: "status-unknown" }]);
    assert.match(output.warnings.join("\n"), /findProtectedLocalPath/u);
    assert.equal(existsSync(localFile), true);
  });

  it("keeps ignored files when git cannot read the exclude file", {
    skip: (process.platform === "win32" || process.getuid?.() === 0) && "requires Unix file permissions",
  }, async () => {
    const worktreePath = await addWorktree("feature-unreadable-exclude");
    const localFile = path.join(worktreePath, ".env.local");
    const excludeFile = path.join(mainPath, ".git", "info", "exclude");
    writeFileSync(localFile, "local settings\n");
    chmodSync(excludeFile, 0o000);
    const output = createOutput();

    try {
      const result = await removeWorktrees({
        paths: [worktreePath],
        force: true,
        currentDirectory: fixtureFolder,
        ...output,
      });

      assert.deepEqual(result.refused, [{ path: worktreePath, reason: "status-unknown" }]);
      assert.match(output.warnings.join("\n"), /git ls-files.*exclude/u);
      assert.equal(existsSync(localFile), true);
    } finally {
      chmodSync(excludeFile, 0o644);
    }
  });

  it("permits ignored descendants of a rebuildable root directory", async () => {
    const worktreePath = await addWorktree("feature-root-artifact-pattern");
    const artifactFolder = path.join(worktreePath, ".next", "cache");
    // The override means Git reports .next/cache/ rather than .next/.
    appendFileSync(path.join(mainPath, ".git", "info", "exclude"), "!/.next/\n/.next/*\n");
    mkdirSync(artifactFolder, { recursive: true });
    writeFileSync(path.join(artifactFolder, "page.bin"), "generated\n");

    const result = await removeWorktrees({ paths: [worktreePath], currentDirectory: fixtureFolder, ...createOutput() });

    assert.deepEqual(result.removedPaths, [worktreePath]);
    assert.equal(existsSync(worktreePath), false);
  });

  it("protects separate directories with similar artifact names even if Git ignores case", async (testContext) => {
    const worktreePath = await addWorktree("feature-artifact-casing");
    const rebuildableFolder = path.join(worktreePath, "node_modules");
    const differentFolder = path.join(worktreePath, "NODE_MODULES");
    mkdirSync(rebuildableFolder);
    if (existsSync(differentFolder)) {
      testContext.skip("requires a case-sensitive filesystem");
      return;
    }
    await git(worktreePath, ["config", "core.ignoreCase", "true"]);
    mkdirSync(differentFolder);
    const localFile = path.join(differentFolder, "local.txt");
    writeFileSync(localFile, "local data\n");

    const result = await removeWorktrees({ paths: [worktreePath], currentDirectory: fixtureFolder, ...createOutput() });

    assert.deepEqual(result.refused, [{ path: worktreePath, reason: "protected-local-path" }]);
    assert.equal(existsSync(localFile), true);
  });

  it("permits an artifact directory's alternate casing on a case-insensitive filesystem", async (testContext) => {
    const worktreePath = await addWorktree("feature-artifact-alias");
    const artifactFolder = path.join(worktreePath, "NODE_MODULES");
    mkdirSync(artifactFolder);
    if (!existsSync(path.join(worktreePath, "node_modules"))) {
      testContext.skip("requires a case-insensitive filesystem");
      return;
    }
    writeFileSync(path.join(artifactFolder, "generated.js"), "generated\n");

    const result = await removeWorktrees({ paths: [worktreePath], currentDirectory: fixtureFolder, ...createOutput() });

    assert.deepEqual(result.removedPaths, [worktreePath]);
    assert.equal(existsSync(worktreePath), false);
  });

  it("keeps a nested Git repository with otherwise hidden ignored data even with force", async () => {
    const worktreePath = await addWorktree("feature-nested-repository");
    const nestedPath = path.join(worktreePath, "folder", "nested");
    mkdirSync(nestedPath, { recursive: true });
    await git(nestedPath, ["init"]);
    appendFileSync(path.join(mainPath, ".git", "info", "exclude"), "*.env\n");
    const localFile = path.join(nestedPath, "local.env");
    writeFileSync(localFile, "local data\n");

    const result = await removeWorktrees({
      paths: [worktreePath],
      force: true,
      currentDirectory: fixtureFolder,
      ...createOutput(),
    });

    assert.deepEqual(result.refused, [{ path: worktreePath, reason: "protected-local-path" }]);
    assert.equal(existsSync(localFile), true);
  });

  it("keeps a locked worktree and the main worktree", async () => {
    const worktreePath = await addWorktree("feature-locked");
    await git(mainPath, ["worktree", "lock", worktreePath]);

    const result = await removeWorktrees({
      paths: [worktreePath, mainPath],
      force: true,
      currentDirectory: fixtureFolder,
      ...createOutput(),
    });
    assert.deepEqual(result.refused, [
      { path: worktreePath, reason: REFUSAL_REASONS.LOCKED },
      { path: mainPath, reason: REFUSAL_REASONS.MAIN_WORKTREE },
    ]);
    assert.equal(existsSync(worktreePath), true);
    assert.equal(existsSync(path.join(mainPath, ".git")), true);
    await git(mainPath, ["worktree", "unlock", worktreePath]);
  });

  it(
    "matches a worktree given by its Windows short (8.3) name",
    { skip: process.platform !== "win32" && "only Windows has short names" },
    async (testContext) => {
      const worktreePath = await addWorktree("feature-short-name");
      const shortPath = (
        await execFileAsync("powershell", [
          "-NoProfile",
          "-Command",
          `(New-Object -ComObject Scripting.FileSystemObject).GetFolder('${worktreePath}').ShortPath`,
        ])
      ).stdout.trim();
      if (shortPath.toLowerCase() === worktreePath.toLowerCase()) {
        testContext.skip("this volume does not generate short names");
        return;
      }
      const result = await removeWorktrees({ paths: [shortPath], currentDirectory: fixtureFolder, ...createOutput() });
      assert.deepEqual(result.refused, []);
      assert.equal(existsSync(worktreePath), false);
    },
  );

  it("keeps a worktree with initialized submodules, as git does", async () => {
    const libraryPath = path.join(fixtureFolder, "library");
    mkdirSync(libraryPath);
    await git(libraryPath, ["init", "--initial-branch=main"]);
    writeFileSync(path.join(libraryPath, "index.js"), "module.exports = {};\n");
    await git(libraryPath, ["add", "index.js"]);
    await git(libraryPath, ["commit", "-m", "library"]);
    const worktreePath = await addWorktree("feature-submodule");
    await git(worktreePath, ["-c", "protocol.file.allow=always", "submodule", "add", libraryPath, "library"]);
    await git(worktreePath, ["commit", "-m", "add library submodule"]);

    const result = await removeWorktrees({
      paths: [worktreePath],
      force: true,
      currentDirectory: fixtureFolder,
      ...createOutput(),
    });
    assert.deepEqual(result.refused, [{ path: worktreePath, reason: REFUSAL_REASONS.CONTAINS_SUBMODULES }]);
    assert.equal(existsSync(path.join(worktreePath, "library", "index.js")), true);
  });

  it("checks the worktree itself even when an inherited GIT_DIR points at the main repository", async () => {
    // The worktree's branch commits a new version of .gitignore and then reverts it locally without committing: its own
    // status shows the change, but read through the main repository's index (which still holds the original), it
    // looks clean, and that uncommitted change would be lost.
    const worktreePath = await addWorktree("feature-inherited-git-dir");
    const gitignorePath = path.join(worktreePath, ".gitignore");
    // The exact bytes the main repository committed and holds in its index, without the CRLF a checkout may add.
    const originalGitignore = "node_modules/\n";
    writeFileSync(gitignorePath, "node_modules/\ndist/\n");
    await git(worktreePath, ["commit", "-am", "ignore dist"]);
    writeFileSync(gitignorePath, originalGitignore);
    const inheritedGitDirectory = process.env.GIT_DIR;
    process.env.GIT_DIR = path.join(mainPath, ".git");
    try {
      const result = await removeWorktrees({ paths: [worktreePath], currentDirectory: fixtureFolder, ...createOutput() });
      assert.deepEqual(result.refused, [{ path: worktreePath, reason: REFUSAL_REASONS.UNCOMMITTED_CHANGES }]);
    } finally {
      if (inheritedGitDirectory === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = inheritedGitDirectory;
    }
    assert.equal(readFileSync(gitignorePath, "utf8"), originalGitignore);
  });

  it("refuses a plain folder that is not a worktree", async () => {
    const plainFolder = path.join(fixtureFolder, "plain-folder");
    mkdirSync(plainFolder);
    const result = await removeWorktrees({ paths: [plainFolder], currentDirectory: fixtureFolder, ...createOutput() });
    assert.deepEqual(result.refused, [{ path: plainFolder, reason: REFUSAL_REASONS.NOT_A_WORKTREE }]);
    assert.equal(existsSync(plainFolder), true);
  });
});
