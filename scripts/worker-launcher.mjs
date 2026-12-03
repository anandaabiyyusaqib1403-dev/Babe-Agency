import { spawn } from "node:child_process";
import { loadStagingWorkerEnvironment } from "./worker-environment.mjs";

let validated;
try {
  validated = loadStagingWorkerEnvironment({ selection: process.argv[2] });
} catch (error) {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : "staging_configuration_invalid";
  console.error(`worker_start_rejected ${code}`);
  process.exit(1);
}

const inheritedOsVariables = ["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "LANG", "TZ"];
const childEnvironment = { BABE_WORKER_ENV: validated.environment };
for (const name of inheritedOsVariables) {
  if (process.env[name] !== undefined) childEnvironment[name] = process.env[name];
}

console.log(JSON.stringify({ event: "worker_environment_validated", environment: validated.environment, projectRef: validated.projectRef }));
const child = spawn(process.execPath, ["scripts/background-worker.mjs"], {
  cwd: process.cwd(),
  env: childEnvironment,
  stdio: "inherit",
});

let stopping = false;
function forwardSignal(signal) {
  if (stopping) return;
  stopping = true;
  child.kill(signal);
}
process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));

child.on("error", () => {
  console.error("worker_process_start_failed");
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  if (signal) process.exitCode = signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 1;
  else process.exitCode = code ?? 1;
});
