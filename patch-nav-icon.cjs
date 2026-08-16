#!/usr/bin/env node
/**
 * Idempotently add the `archive-manager` icon branch to the settings nav icon
 * map in the installed dsh-client-ui-settings-general client bundle, so the
 * 归档管理 menu shows the archive-box icon instead of the default gear.
 *
 * Usage:
 *   node patch-nav-icon.cjs                # auto-locate via `npm root -g`
 *   node patch-nav-icon.cjs --file <path>  # explicit bundle path
 *
 * Safe to re-run after any dsh update that resets the file: a second run is
 * a no-op when the marker is already present.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const MARKER = 'if (id === "archive-manager")';

function locate() {
  const argFile = process.argv.indexOf("--file");
  if (argFile !== -1 && process.argv[argFile + 1] !== void 0) return path.resolve(process.argv[argFile + 1]);
  let root;
  try {
    root = execFileSync("npm", ["root", "-g"], { encoding: "utf8", windowsHide: true }).trim();
  } catch {
    root = process.env.APPDATA ? path.join(process.env.APPDATA, "npm", "node_modules") : "";
  }
  if (!root || !fs.existsSync(root)) {
    console.error("patch-nav-icon: could not locate the global npm node_modules (npm root -g failed); pass --file <path>");
    process.exit(1);
  }
  return path.join(root, "@deepseek-ai", "dsh", "node_modules", "@deepseek-ai", "dsh-client-ui-settings-general", "lib", "client.js");
}

const file = locate();
if (!fs.existsSync(file)) {
  console.error("patch-nav-icon: bundle not found: " + file);
  process.exit(1);
}
const source = fs.readFileSync(file, "utf8");
if (source.includes(MARKER)) {
  console.log("patch-nav-icon: already patched (" + file + ")");
  process.exit(0);
}

// Match the whole "plugins" branch through the line that starts the fallback
// return, preserving whatever indentation the bundle uses.
const re = /(if \(id === "plugins"\) return[\s\S]*?\t+\}\);)(\n(\t+)return \(0, react_jsx_runtime\.jsx\)\(_deepseek_ai_dsh_client_ui_primitives\.IconSettingsOutline16, \{)/;
const match = re.exec(source);
if (match === null) {
  console.error("patch-nav-icon: could not find the plugins nav-icon branch; the bundle shape may have changed");
  process.exit(1);
}
const indent = match[3];
const branch =
  indent + 'if (id === "archive-manager") return (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconArchiveOutline20, {\n' +
  indent + "\tclassName: SettingsRoot_module_css_default.navIcon,\n" +
  indent + "\tsize: 16\n" +
  indent + "});";
const patched = source.replace(match[0], match[1] + "\n" + branch + match[2]);
fs.writeFileSync(file, patched, "utf8");
console.log("patch-nav-icon: patched " + file);
