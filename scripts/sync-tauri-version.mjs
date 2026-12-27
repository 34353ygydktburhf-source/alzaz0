import { readFile, writeFile } from "node:fs/promises";

const packagePath = new URL("../package.json", import.meta.url);
const tauriConfigPath = new URL("../src-tauri/tauri.conf.json", import.meta.url);

const packageJson = JSON.parse(await readFile(packagePath, "utf8"));
const tauriConfig = JSON.parse(await readFile(tauriConfigPath, "utf8"));

if (typeof packageJson.version !== "string" || !/^\\d+\\.\\d+\\.\\d+/.test(packageJson.version)) {
  throw new Error("package.json must contain a valid semantic version.");
}

if (tauriConfig.version !== packageJson.version) {
  tauriConfig.version = packageJson.version;
  await writeFile(tauriConfigPath, `${JSON.stringify(tauriConfig, null, 2)}\\n`, "utf8");
  process.stdout.write(`Synchronized Tauri version to ${packageJson.version}\\n`);
} else {
  process.stdout.write(`Tauri version already matches package.json: ${packageJson.version}\\n`);
}
