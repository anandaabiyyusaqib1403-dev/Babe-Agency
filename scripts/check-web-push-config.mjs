import { pathToFileURL } from "node:url";
import { loadStagingWorkerEnvironment } from "./worker-environment.mjs";

export function checkWebPushConfiguration({ selection = process.env.BABE_WORKER_ENV, cwd = process.cwd(), contents } = {}) {
  return loadStagingWorkerEnvironment({ selection, cwd, contents });
}

export function safeCheckReport(result) {
  return [
    `PASS environment=${result.environment}`,
    `PASS project_ref=${result.projectRef}`,
    ...Object.entries(result.checks).map(([name, passed]) => `${passed ? "PASS" : "FAIL"} ${name}`),
  ];
}

function main() {
  try {
    const result = checkWebPushConfiguration();
    for (const line of safeCheckReport(result)) console.log(line);
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : "staging_configuration_invalid";
    console.error(`FAIL ${code}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
