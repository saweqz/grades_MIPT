const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
process.chdir(root);
fs.mkdirSync(path.join(root, "data"), { recursive: true });
const log = fs.openSync(path.join(root, "data", "server.log"), "a");
for (const method of ["log", "error", "warn"]) {
  console[method] = (...args) => fs.writeSync(log, new Date().toISOString() + " " +
    args.map(arg => typeof arg === "string" ? arg : JSON.stringify(arg)).join(" ") + "\n");
}
process.env.NODE_ENV = "production";
const prepared = spawnSync(process.execPath, [path.join(__dirname, "prepare-database.mjs")], {
  cwd: root, stdio: ["ignore", log, log], windowsHide: true,
});
if (prepared.status !== 0) process.exit(1);
require("next/dist/server/lib/start-server").startServer({
  dir: root, isDev: false, hostname: "127.0.0.1", port: 3210,
  allowRetry: false, keepAliveTimeout: 5000,
}).catch(error => { console.error(error.stack); process.exit(1); });
