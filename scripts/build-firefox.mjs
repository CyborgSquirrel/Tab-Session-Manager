#!/usr/bin/env node
// Builds the Firefox version of the custom Tab Session Manager fork.
//
// Usage: node scripts/build-firefox.mjs <repo-dir> <out-dir> [--sign]
//
// Environment:
//   BUILD_NUMBER    4th version part, appended to the upstream version (default: 0)
//   AMO_API_KEY     addons.mozilla.org API key (JWT issuer), needed with --sign
//   AMO_API_SECRET  addons.mozilla.org API secret (JWT secret), needed with --sign
//
// Output in <out-dir>: the .xpi (signed with --sign, unsigned zip otherwise), source.zip,
// updates.json and version.txt.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const EXT_ID = "tab-session-manager@cyborgsquirrel";
const EXT_NAME = "Tab Session Manager (custom)";
const RELEASES_URL = "https://github.com/CyborgSquirrel/Tab-Session-Manager/releases";
const UPDATE_URL = `${RELEASES_URL}/latest/download/updates.json`;
const WEB_EXT = "web-ext@10.10.0";

const [repoArg, outArg, ...flags] = process.argv.slice(2);
if (!repoArg || !outArg) {
  console.error("Usage: node scripts/build-firefox.mjs <repo-dir> <out-dir> [--sign]");
  process.exit(1);
}
const repoDir = path.resolve(repoArg);
const outDir = path.resolve(outArg);
const shouldSign = flags.includes("--sign");
const buildNumber = process.env.BUILD_NUMBER || "0";

const run = (command, args, options = {}) =>
  execFileSync(command, args, { stdio: "inherit", cwd: repoDir, ...options });

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// The dist config builds Chrome, Firefox and a source copy, and each part cleans dist/ and
// temp/ first, so building them together loses outputs. Build only the Firefox part.
const credentialsPath = path.join(repoDir, "src/credentials.js");
if (!fs.existsSync(credentialsPath)) {
  // Google Drive sync needs real OAuth credentials, see the README of the original repo
  fs.writeFileSync(credentialsPath, 'export const clientId = "xxx"\nexport const clientSecret = "xxx"\n');
}
const webpackConfigPath = path.join(repoDir, "webpack.firefox.tmp.cjs");
fs.writeFileSync(
  webpackConfigPath,
  'module.exports = require("./webpack.config.dist.js").filter(config => /firefox$/.test(config.output?.path || ""));\n'
);
try {
  run("npx", ["webpack", "--config", webpackConfigPath]);
} finally {
  fs.rmSync(webpackConfigPath, { force: true });
}

// Give the fork its own identity, so it can be signed and installed next to the original
const buildDir = path.join(repoDir, "temp/firefox");
const manifestPath = path.join(buildDir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const upstreamVersion = manifest.version;
if (upstreamVersion.split(".").length != 3) {
  throw new Error(`Expected a 3-part upstream version, got ${upstreamVersion}`);
}
const version = `${upstreamVersion}.${buildNumber}`;
manifest.version = version;
manifest.name = EXT_NAME;
manifest.browser_specific_settings.gecko = {
  ...manifest.browser_specific_settings.gecko,
  id: EXT_ID,
  update_url: UPDATE_URL,
  strict_min_version: "140.0",
  // Builds without real Google OAuth credentials cannot sync, so no data leaves the browser
  data_collection_permissions: { required: ["none"] }
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
console.log(`Built ${EXT_NAME} ${version}`);

// Fails on problems that would make signing fail. update_url is fine for self-hosted add-ons.
run("npx", ["--yes", WEB_EXT, "lint", "--self-hosted", `--source-dir=${buildDir}`]);

// Human readable source for the reviewers at addons.mozilla.org, the build output is minified.
// other/ only holds promotional images.
const sourcePath = path.join(outDir, "source.zip");
run("git", ["archive", "--format=zip", "-o", sourcePath, "HEAD", "--", ".", ":!other"]);

const xpiName = `tab-session-manager-custom-${version}.xpi`;
const artifactsDir = path.join(outDir, "web-ext-artifacts");
if (shouldSign) {
  const { AMO_API_KEY, AMO_API_SECRET } = process.env;
  if (!AMO_API_KEY || !AMO_API_SECRET) throw new Error("AMO_API_KEY and AMO_API_SECRET are required");
  run("npx", [
    "--yes",
    WEB_EXT,
    "sign",
    "--channel=unlisted",
    `--source-dir=${buildDir}`,
    `--artifacts-dir=${artifactsDir}`,
    `--upload-source-code=${sourcePath}`,
    `--api-key=${AMO_API_KEY}`,
    `--api-secret=${AMO_API_SECRET}`,
    "--approval-timeout=1800000"
  ]);
} else {
  run("npx", ["--yes", WEB_EXT, "build", `--source-dir=${buildDir}`, `--artifacts-dir=${artifactsDir}`]);
}
const [artifact] = fs.readdirSync(artifactsDir).filter(name => /\.(xpi|zip)$/.test(name));
if (!artifact) throw new Error(`No build artifact in ${artifactsDir}`);
fs.renameSync(path.join(artifactsDir, artifact), path.join(outDir, xpiName));
fs.rmSync(artifactsDir, { recursive: true, force: true });

// Firefox checks this file through update_url to find new versions
const updates = {
  addons: {
    [EXT_ID]: {
      updates: [{ version, update_link: `${RELEASES_URL}/download/v${version}/${xpiName}` }]
    }
  }
};
fs.writeFileSync(path.join(outDir, "updates.json"), JSON.stringify(updates, null, 2) + "\n");
fs.writeFileSync(path.join(outDir, "version.txt"), version + "\n");
console.log(`Wrote ${xpiName} and updates.json to ${outDir}`);
