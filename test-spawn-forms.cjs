// Empirical test: which spawn form reliably relaunches the server via cmd start.
"use strict";
const { spawn } = require("node:child_process");
const http = require("node:http");

const nodeBin = process.execPath;
// Resolve the dsh CLI entry portably: prefer the DSH_BIN env var (set by the
// caller when testing), otherwise fall back to `npm root -g` + the dsh package.
const binJs = process.env.DSH_BIN
  || (() => {
    const { execFileSync } = require("node:child_process");
    try {
      const root = execFileSync("npm", ["root", "-g"], { encoding: "utf8", windowsHide: true }).trim();
      return require("node:path").join(root, "@deepseek-ai", "dsh", "lib", "bin.js");
    } catch { return "dsh"; }
  })();
const cwd = process.env.DSH_TEST_CWD || process.cwd();
const quoted = (s) => "\"" + s + "\"";

function probe(port, cb) {
  const req = http.get({ host: "127.0.0.1", port, timeout: 1500 }, (res) => {
    res.resume();
    cb(true);
  });
  req.on("error", () => cb(false));
  req.on("timeout", () => { req.destroy(); cb(false); });
}

function waitUp(port, tries, cb) {
  probe(port, (up) => {
    if (up) return cb(true);
    if (tries <= 0) return cb(false);
    setTimeout(() => waitUp(port, tries - 1, cb), 800);
  });
}

// Variant A: pre-quoted args (current trampoline) — port 3096
const argsA = ["/c", "start", "DeepSeek Harness", "/D", quoted(cwd), quoted(nodeBin), quoted(binJs), "web", "--port", "3096"];
// Variant B: raw args, node does the quoting — port 3097
const argsB = ["/c", "start", "DeepSeek Harness", "/D", cwd, nodeBin, binJs, "web", "--port", "3097"];

function run(label, args, port, done) {
  console.log(`[${label}] spawning: cmd ${args.join(" ")}`);
  const child = spawn("cmd", args, { detached: true, stdio: "ignore", windowsHide: true, env: process.env });
  child.unref();
  child.on("error", (err) => console.log(`[${label}] spawn error: ${err}`));
  waitUp(port, 20, (up) => {
    console.log(`[${label}] port ${port} up after spawn: ${up}`);
    done();
  });
}

run("A-pre-quoted", argsA, 3096, () => run("B-raw", argsB, 3097, () => {
  console.log("done; leaving instances running for cleanup");
  process.exit(0);
}));
