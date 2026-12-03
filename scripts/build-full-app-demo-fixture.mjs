import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, "..");
const fixturePath = resolve(projectRoot, "fixtures/full-app-demo-fixture.json");
const financePath = resolve(projectRoot, "fixtures/finance/finance-dummy-full.json");

async function main() {
  const fixtureText = await readFile(fixturePath, "utf8");
  const fixture = JSON.parse(fixtureText);

  if (!fixture || typeof fixture !== "object" || !fixture._meta || !fixture.finance) {
    throw new Error("full_app_demo_fixture_missing_required_sections");
  }

  await mkdir(dirname(financePath), { recursive: true });
  await writeFile(financePath, `${JSON.stringify(fixture.finance, null, 2)}\n`);

  console.log(`Demo bundle ready: ${fixture._meta.title} v${fixture._meta.version}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
