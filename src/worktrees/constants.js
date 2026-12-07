/** @module worktrees/constants Limits and identifiers of the worktree cleanup. */

/** Skips the uncommitted-changes guard; never the other guards. */
export const FORCE_FLAG = "--force";

/** Upper bound for each git command, so a stuck repository never stalls the cleanup. */
export const GIT_COMMAND_TIMEOUT_MS = 30_000;

/** Room for `git worktree list` and `git status` output in large repositories. */
export const GIT_COMMAND_MAX_BUFFER_BYTES = 8 * 1024 * 1024;

/**
 * Attempts of `fs.rmSync` when Windows reports a file busy or not empty, which happens while an antivirus or an
 * indexer briefly holds a file inside `node_modules`.
 */
export const DIRECTORY_REMOVAL_MAX_RETRIES = 5;

/** Pause between those attempts; `fs.rmSync` grows it linearly on each retry. */
export const DIRECTORY_REMOVAL_RETRY_DELAY_MS = 200;

/**
 * Folders a failed `git worktree remove` leaves behind. Git deletes the worktree's `.git` file and its record before
 * it reaches the long paths, so what remains is an unregistered folder holding only these; they are rebuilt by an
 * install, so removing a folder that holds nothing else loses no work.
 */
export const LEFTOVER_ENTRY_NAMES = ["node_modules"];

/** Prefixes of ignored, regenerable root directories and their contents. */
export const REBUILDABLE_IGNORED_DIRECTORIES = ["node_modules/", ".next/"];

/**
 * Variables that point git at a specific repository, index or work tree, as `git rev-parse --local-env-vars` lists
 * them. Inherited from a git hook or a git-aware wrapper, they would make git inspect another worktree than the one
 * asked for, so the safety checks run without them.
 */
export const LOCAL_GIT_ENVIRONMENT_VARIABLES = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CONFIG",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_OBJECT_DIRECTORY",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_GRAFT_FILE",
  "GIT_INDEX_FILE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_REPLACE_REF_BASE",
  "GIT_PREFIX",
  "GIT_SHALLOW_FILE",
  "GIT_COMMON_DIR",
];

/** Folder inside a worktree's administrative directory where git keeps its initialized submodules. */
export const SUBMODULES_FOLDER_NAME = "modules";

/** Prefix of every message this cleanup prints. */
export const WORKTREES_LOG_PREFIX = "[@golfo/cleaner:worktrees]";

/**
 * Why a worktree is not removed.
 * @type {{
 *   NOT_A_WORKTREE: "not-a-worktree",
 *   MAIN_WORKTREE: "main-worktree",
 *   LOCKED: "locked",
 *   CONTAINS_CURRENT_DIRECTORY: "contains-current-directory",
 *   UNCOMMITTED_CHANGES: "uncommitted-changes",
 *   PROTECTED_LOCAL_PATH: "protected-local-path",
 *   STATUS_UNKNOWN: "status-unknown",
 *   MISSING_DIRECTORY: "missing-directory",
 *   CONTAINS_SUBMODULES: "contains-submodules",
 * }}
 */
export const REFUSAL_REASONS = {
  NOT_A_WORKTREE: "not-a-worktree",
  MAIN_WORKTREE: "main-worktree",
  LOCKED: "locked",
  CONTAINS_CURRENT_DIRECTORY: "contains-current-directory",
  UNCOMMITTED_CHANGES: "uncommitted-changes",
  PROTECTED_LOCAL_PATH: "protected-local-path",
  STATUS_UNKNOWN: "status-unknown",
  MISSING_DIRECTORY: "missing-directory",
  CONTAINS_SUBMODULES: "contains-submodules",
};

/**
 * Time a worktree must stay idle (no new entry in its HEAD reflog) before the finished-worktrees cleanup closes it,
 * so a session that is still working in it, even after its pull request merged, is not cut off.
 */
export const FINISHED_WORKTREE_GRACE_PERIOD_MS = 30 * 60 * 1000;

/** Upper bound for `git fetch` and each `gh` call, which reach the network. */
export const NETWORK_COMMAND_TIMEOUT_MS = 60_000;

/** Pull requests asked to `gh` for each branch; a branch rarely has more than a couple. */
export const PULL_REQUEST_LOOKUP_LIMIT = 20;

/** Remote-tracking refs tried, in order, when `origin/HEAD` is not set. */
export const DEFAULT_BRANCH_FALLBACK_REFS = ["origin/main", "origin/master"];

/**
 * Why a worktree counts as finished.
 * @type {{ PULL_REQUEST_MERGED: "pull-request-merged", PULL_REQUEST_CLOSED: "pull-request-closed",
 *   IN_DEFAULT_BRANCH: "in-default-branch" }}
 */
export const FINISHED_REASONS = {
  PULL_REQUEST_MERGED: "pull-request-merged",
  PULL_REQUEST_CLOSED: "pull-request-closed",
  IN_DEFAULT_BRANCH: "in-default-branch",
};

/**
 * Why a worktree does not count as finished yet.
 * @type {{ MAIN_WORKTREE: "main-worktree", LOCKED: "locked", RECENTLY_ACTIVE: "recently-active",
 *   ACTIVITY_UNKNOWN: "activity-unknown", OPEN_PULL_REQUEST: "open-pull-request", NO_OWN_COMMITS: "no-own-commits",
 *   WORK_NOT_INTEGRATED: "work-not-integrated" }}
 */
export const UNFINISHED_REASONS = {
  MAIN_WORKTREE: "main-worktree",
  LOCKED: "locked",
  RECENTLY_ACTIVE: "recently-active",
  ACTIVITY_UNKNOWN: "activity-unknown",
  OPEN_PULL_REQUEST: "open-pull-request",
  NO_OWN_COMMITS: "no-own-commits",
  WORK_NOT_INTEGRATED: "work-not-integrated",
};

/**
 * States `gh` reports for a pull request.
 * @type {{ OPEN: "OPEN", MERGED: "MERGED", CLOSED: "CLOSED" }}
 */
export const PULL_REQUEST_STATES = { OPEN: "OPEN", MERGED: "MERGED", CLOSED: "CLOSED" };
