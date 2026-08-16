//#region host
/**
 * dsh-archive-manager host half.
 *
 * Registers two HTTP routes on the web server (same origin as the GUI):
 *
 *   POST /__dsh-archive-manager/unarchive  { sessionIds: string[] }
 *     Durably removes the ids from the workspace registry's archive set
 *     (the same domain write the Archive action uses). No restart.
 *
 *   POST /__dsh-archive-manager/restore     { sessionIds: string[] }
 *     Unarchives, then closes the GUI, restarts the service with the exact
 *     command line that launched it, and reopens the browser once the port
 *     answers. The restart is driven by a detached trampoline process so it
 *     survives this process's exit.
 *
 * The browser half only renders the settings section and calls these routes.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";

const ROUTE_BASE = "/__dsh-archive-manager";
const TRAMPOLINE_NAME = "dsh-archive-manager-restart.cjs";

/**
 * Detached restart trampoline (Node .cjs). argv: <oldPid> <url> <argvJson>.
 * Waits for the old process to exit, re-runs the original `dsh web` command
 * in a fresh console window, then polls the URL and opens the browser.
 * No template literals inside on purpose — this string is embedded verbatim.
 */
const TRAMPOLINE = `"use strict";
const { spawn, execFile } = require("node:child_process");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const logPath = path.join(require("node:os").tmpdir(), "dsh-archive-manager-restart.log");
const log = (msg) => {
  try { fs.appendFileSync(logPath, "[" + new Date().toISOString() + "] " + msg + "\\n"); } catch (e) { /* best effort */ }
};

const oldPid = Number(process.argv[2]);
const url = process.argv[3];
const restartArgv = JSON.parse(process.argv[4]);
const nodeBin = process.execPath;

log("trampoline up; oldPid=" + oldPid + " url=" + url + " argv=" + JSON.stringify(restartArgv));

const isGone = (pid) => {
  try { process.kill(pid, 0); return false; } catch (e) { return true; }
};

function startServer() {
  const cwd = process.cwd();
  // Raw args: node's spawn does the Windows quoting itself. Pre-quoting here
  // double-wraps the paths and start then misparses the command (verified
  // empirically: the pre-quoted form never launches the server).
  const args = ["/c", "start", "DeepSeek Harness", "/D", cwd, nodeBin, restartArgv[0]];
  for (let i = 1; i < restartArgv.length; i++) args.push(restartArgv[i]);
  log("spawning: cmd " + args.join(" "));
  try {
    const child = spawn("cmd", args, { detached: true, stdio: "ignore", windowsHide: true, env: process.env });
    child.unref();
    child.on("error", (err) => log("spawn error: " + String(err)));
  } catch (err) {
    log("spawn threw: " + String(err));
  }
}

function openBrowser(u) {
  log("opening browser: " + u);
  try {
    if (process.platform === "win32") {
      execFile("cmd", ["/c", "start", "", u], { windowsHide: true }, (err) => { if (err) log("browser open error: " + String(err)); });
    } else {
      execFile("xdg-open", [u], (err) => { if (err) log("browser open error: " + String(err)); });
    }
  } catch (err) {
    log("browser open threw: " + String(err));
  }
}

let waited = 0;
const waitTimer = setInterval(() => {
  if (isGone(oldPid)) {
    clearInterval(waitTimer);
    log("old process exited; starting server");
    startServer();
    let tries = 0;
    const poll = setInterval(() => {
      tries += 1;
      const probe = http.get(url, (res) => {
        res.resume();
        clearInterval(poll);
        log("server responded; opening browser");
        setTimeout(() => openBrowser(url), 600);
        setTimeout(() => process.exit(0), 4000);
      });
      probe.on("error", () => {});
      if (tries > 30) {
        clearInterval(poll);
        log("server did not respond in time; opening browser anyway");
        openBrowser(url);
        setTimeout(() => process.exit(0), 3000);
      }
    }, 1000);
  } else {
    waited += 1;
    if (waited > 60) {
      clearInterval(waitTimer);
      log("old process never exited; aborting without restart");
      process.exit(1);
    }
  }
}, 400);
`;
//#endregion

//#region http helpers
function writeJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-cache"
  });
  res.end(body);
}

async function readJsonBody(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (raw === "") return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function stringIds(value) {
  return Array.isArray(value)
    ? value.filter((id) => typeof id === "string" && id !== "")
    : [];
}
//#endregion

//#region workspace registry
/**
 * Durably remove session ids from the registry-global archive set. The
 * registry keeps each archived session's workspace slot, so unarchiving
 * restores its position in the sidebar — the exact inverse of
 * workspaceRegistry.archiveSession.
 * @param registry - the workspaceRegistry service.
 * @param sessionIds - ids to unarchive (already-absent ids are skipped).
 * @returns the full updated archive set, in archive order.
 */
async function unarchiveSessionIds(registry, sessionIds) {
  const ids = new Set(sessionIds);
  await registry.enqueueOperation(async () => {
    const state = registry.requireState();
    const archivedSessionIds = state.archivedSessionIds.filter((id) => !ids.has(id));
    if (archivedSessionIds.length === state.archivedSessionIds.length) return;
    await registry.setState({ ...state, archivedSessionIds });
  });
  return [...registry.archivedSessionIds];
}
//#endregion

//#region restart
/**
 * Schedule the GUI restart: write the trampoline, spawn it detached, then
 * close this process after the HTTP response has flushed.
 * @param server - the webServer service (for the bound host/port).
 */
function scheduleRestart(server) {
  const host = server.host === "0.0.0.0" ? "127.0.0.1" : server.host;
  const url = `http://${host}:${server.port}`;
  const restartArgv = [process.argv[1], ...process.argv.slice(2)];
  const trampolinePath = join(tmpdir(), TRAMPOLINE_NAME);
  try {
    writeFileSync(trampolinePath, TRAMPOLINE, "utf8");
    const child = spawn(process.execPath, [trampolinePath, String(process.pid), url, JSON.stringify(restartArgv)], {
      detached: true,
      stdio: "ignore",
      env: process.env
    });
    child.unref();
    child.on("error", (error) => {
      console.warn(`dsh-archive-manager: failed to spawn restart trampoline: ${String(error)}`);
    });
  } catch (error) {
    console.warn(`dsh-archive-manager: failed to write/spawn restart trampoline: ${String(error)}`);
  }
  // Give the HTTP response time to reach the browser, then close the GUI.
  setTimeout(() => process.exit(0), 900);
}
//#endregion

//#region plugin
const inject = ["webServer", "workspaceRegistry"];

/**
 * Register the two routes. Degrades to a warning when the web profile does
 * not mount webServer or workspaceRegistry (e.g. another profile).
 * @param ctx - plugin context.
 */
function apply(ctx) {
  const server = ctx.get("webServer");
  const registry = ctx.get("workspaceRegistry");
  if (server === void 0 || registry === void 0) {
    ctx.logger.warn("dsh-archive-manager: webServer or workspaceRegistry unavailable; host routes not registered");
    return;
  }

  const unarchiveHandler = async (req, res) => {
    if (req.method !== "POST") {
      writeJson(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    const sessionIds = stringIds((await readJsonBody(req)).sessionIds);
    if (sessionIds.length === 0) {
      writeJson(res, 400, { ok: false, error: "sessionIds must be a non-empty string array" });
      return;
    }
    try {
      const archivedSessionIds = await unarchiveSessionIds(registry, sessionIds);
      writeJson(res, 200, { ok: true, archivedSessionIds });
    } catch (error) {
      writeJson(res, 500, { ok: false, error: String(error?.message ?? error) });
    }
  };

  const restoreHandler = async (req, res) => {
    if (req.method !== "POST") {
      writeJson(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    const sessionIds = stringIds((await readJsonBody(req)).sessionIds);
    if (sessionIds.length === 0) {
      writeJson(res, 400, { ok: false, error: "sessionIds must be a non-empty string array" });
      return;
    }
    try {
      await unarchiveSessionIds(registry, sessionIds);
    } catch (error) {
      writeJson(res, 500, { ok: false, error: String(error?.message ?? error) });
      return;
    }
    writeJson(res, 200, { ok: true });
    scheduleRestart(server);
  };

  ctx.effect(() => server.register({
    kind: "exact",
    path: `${ROUTE_BASE}/unarchive`,
    handler: unarchiveHandler
  }), "dsh-archive-manager: unarchive route");

  ctx.effect(() => server.register({
    kind: "exact",
    path: `${ROUTE_BASE}/restore`,
    handler: restoreHandler
  }), "dsh-archive-manager: restore route");
}
//#endregion

export { apply, inject, unarchiveSessionIds };
