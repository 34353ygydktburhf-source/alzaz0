import { readFile, writeFile } from "node:fs/promises";

const packagePath = new URL("../package.json", import.meta.url);
const tauriConfigPath = new URL("../src-tauri/tauri.conf.json", import.meta.url);
const cargoManifestPath = new URL("../src-tauri/Cargo.toml", import.meta.url);

const packageJson = JSON.parse(await readFile(packagePath, "utf8"));
const tauriConfig = JSON.parse(await readFile(tauriConfigPath, "utf8"));
const cargoManifest = await readFile(cargoManifestPath, "utf8");

if (typeof packageJson.version !== "string" || !/^\d+\.\d+\.\d+/.test(packageJson.version)) {
  throw new Error("package.json must contain a valid semantic version.");
}

const version = packageJson.version;
const packageVersionPattern = /^(\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m;
if (!packageVersionPattern.test(cargoManifest)) {
  throw new Error("Could not find the [package] version in src-tauri/Cargo.toml.");
}
const nextCargoManifest = cargoManifest.replace(packageVersionPattern, `$1${version}$2`);

let changed = false;
if (tauriConfig.version !== version) {
  tauriConfig.version = version;
  await writeFile(tauriConfigPath, `${JSON.stringify(tauriConfig, null, 2)}\n`, "utf8");
  changed = true;
}
if (nextCargoManifest !== cargoManifest) {
  await writeFile(cargoManifestPath, nextCargoManifest, "utf8");
  changed = true;
}

if (changed) {
  process.stdout.write(`Synchronized Tauri and Rust package versions to ${version}\n`);
} else {
  process.stdout.write(`Application, Tauri and Rust versions already match: ${version}\n`);
}
