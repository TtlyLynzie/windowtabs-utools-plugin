"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const loadPreload = require("../tests/load-preload.cjs");

async function main() {
  assert.equal(process.platform, "win32");
  const root = path.resolve(__dirname, "..");
  const oldBundle = process.env.WINDOWTABS_OLD_BUNDLE;
  assert.ok(oldBundle && fs.existsSync(path.join(oldBundle, "dist", "market", "helper", "current.json")),
    "The verified 11.24 fixture must come from its pinned release commit");
  const oldMarket = path.join(oldBundle, "dist", "market");
  const newBundle = path.join(root, "helper");
  const oldManifest = JSON.parse(fs.readFileSync(path.join(oldMarket, "helper/current.json"), "utf8"));
  const newManifest = JSON.parse(fs.readFileSync(path.join(newBundle, "current.json"), "utf8"));
  assert.equal(oldManifest.version, "ss_2026.11.24");
  assert.equal(newManifest.version, "ss_2026.11.29");
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "wt-upgrade-rollback-"));
  const settingsPath = path.join(temporary, "WindowTabsSettings.json");
  const { PipeClient } = loadPreload(root);
  async function run(bundle, manifest, stage, verify) {
    const source = path.join(bundle, "helper", path.dirname(manifest.path));
    const directory = path.join(temporary, stage);
    fs.cpSync(source, directory, {recursive:true});
    const pipe = `\\\\.\\pipe\\wt-upgrade-${process.pid}-${stage}`;
    const client = new PipeClient(pipe);
    const child = spawn(path.join(directory, "WindowTabs.exe"),
      [`--windowtabs-ipc-pipe=${pipe}`, `--windowtabs-settings=${settingsPath}`],
      {cwd:directory, windowsHide:true, stdio:"ignore"});
    const exited = new Promise(resolve => child.once("exit", resolve));
    try {
      const deadline = Date.now() + 20000;
      while (true) {
        if (child.exitCode !== null) throw new Error(`${stage} exited early: ${child.exitCode}`);
        try { await client.connect(500); break; }
        catch (error) {
          if (Date.now() >= deadline) throw error;
          await new Promise(resolve => setTimeout(resolve, 150));
        }
      }
      const hello = await client.request("hello");
      assert.equal(hello.buildId, manifest.buildId);
      await verify(client);
      assert.equal((await client.request("shutdown", {}, 5000)).accepted, true);
      await Promise.race([exited, new Promise((_,reject) => setTimeout(() => reject(new Error(`${stage} did not exit`)), 10000))]);
      assert.equal(client.legacyResponseIdCount, 0);
    } finally {
      client.close();
      if (child.exitCode === null) { child.kill(); await exited; }
    }
  }
  try {
    let original;
    await run(oldMarket, oldManifest, "old", async client => {
      const snapshot = await client.request("settingsSnapshot");
      original = snapshot.values.HideInactiveTabs;
      const changed = !original;
      const saved = await client.request("settingsApply", {changes:[{path:"HideInactiveTabs",before:original,value:changed}]});
      assert.equal(saved.values.HideInactiveTabs, changed);
    });
    await run(root, newManifest, "upgrade", async client => {
      const snapshot = await client.request("settingsSnapshot");
      assert.equal(snapshot.values.HideInactiveTabs, !original, "upgrade lost old settings");
      assert.equal(snapshot.values.SnapDetectionMode, "windowtabs", "new field migration failed");
      const saved = await client.request("settingsApply", {changes:[{path:"SnapButtonOnlyMargin",before:snapshot.values.SnapButtonOnlyMargin,value:false}]});
      assert.equal(saved.values.SnapButtonOnlyMargin, false);
    });
    await run(oldMarket, oldManifest, "rollback", async client => {
      const snapshot = await client.request("settingsSnapshot");
      assert.equal(snapshot.values.HideInactiveTabs, !original, "rollback could not read old setting");
    });
    await run(root, newManifest, "reupgrade", async client => {
      const snapshot = await client.request("settingsSnapshot");
      assert.equal(snapshot.values.HideInactiveTabs, !original);
      assert.equal(snapshot.values.SnapButtonOnlyMargin, false, "rollback lost new field");
    });
    console.log("Real-core upgrade and rollback passed");
  } finally { fs.rmSync(temporary, {recursive:true,force:true,maxRetries:5,retryDelay:200}); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
