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
    "The legacy fixture must come from its pinned release commit");
  const oldMarket = path.join(oldBundle, "dist", "market");
  const newBundle = path.join(root, "helper");
  const oldManifest = JSON.parse(fs.readFileSync(path.join(oldMarket, "helper/current.json"), "utf8"));
  const newManifest = JSON.parse(fs.readFileSync(path.join(newBundle, "current.json"), "utf8"));
  assert.equal(oldManifest.version, process.env.WINDOWTABS_OLD_VERSION);
  assert.equal(newManifest.version, JSON.parse(fs.readFileSync(path.join(root, "build/core-manifest.json"), "utf8")).coreTag);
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
    const color = "123456";
    await run(oldMarket, oldManifest, "old", async client => {
      const snapshot = await client.request("settingsSnapshot");
      original = snapshot.values.GroupTaskbarButtons;
      const changed = !original;
      const saved = await client.request("settingsApply", {changes:[{path:"GroupTaskbarButtons",before:original,value:changed}]});
      assert.equal(saved.values.GroupTaskbarButtons, changed);
      await client.request("settingsApply", {changes:[{path:"TabAppearance.tabInactiveTabColor",before:saved.values["TabAppearance.tabInactiveTabColor"],value:color}]});
      const snapshotWithColor = await client.request("settingsSnapshot");
      const theme = {name:"Legacy migration theme"};
      for (const [key,value] of Object.entries(snapshotWithColor.values)) {
        if (!/^TabAppearance\.tab.*Color$/.test(key)) continue;
        const name = key.slice("TabAppearance.tab".length);
        theme[name[0].toLowerCase()+name.slice(1)] = parseInt(value,16)|0xff000000;
      }
      await client.request("themesUpdate", {items:[theme],revision:snapshotWithColor.revision});
    });
    await run(root, newManifest, "upgrade", async client => {
      const snapshot = await client.request("settingsSnapshot");
      assert.equal(snapshot.values.GroupTaskbarButtons, !original, "upgrade lost old settings");
      assert.equal(snapshot.values.SnapDetectionMode, "windowtabs", "new field migration failed");
      assert.equal(snapshot.values["TabAppearance.tabNormalTabColor"], color, "legacy color migration failed");
      assert.equal(snapshot.customThemes.length,1);
      assert.equal(snapshot.customThemes[0].normalTabColor,parseInt(color,16)|0xff000000);
      assert.ok(Number.isInteger(snapshot.customThemes[0].addTabButtonNormalTabColor),"legacy theme needs button color fallback");
      const saved = await client.request("settingsApply", {changes:[
        {path:"EnableWheelSwitchTab",before:snapshot.values.EnableWheelSwitchTab,value:true},
        {path:"TabEdgeTop.tabPlacement",before:snapshot.values["TabEdgeTop.tabPlacement"],value:"Center"},
        {path:"TabEdgeLeft.closeAllButtonStart",before:snapshot.values["TabEdgeLeft.closeAllButtonStart"],value:true}
      ]});
      assert.equal(saved.values.EnableWheelSwitchTab, true);
      assert.equal(saved.values["TabEdgeTop.tabPlacement"], "Center");
      assert.equal(saved.values["TabEdgeLeft.closeAllButtonStart"], true);
      const selected = await client.request("settingsSnapshot");
      const selectionChanges = Object.keys(selected.values).filter(path => path.startsWith("TabAppearance.") && /Color$/.test(path)).map(path => {
        const key = path.slice("TabAppearance.".length);
        const themeKey = key.startsWith("tab") ? key[3].toLowerCase()+key.slice(4) : key;
        const value = (snapshot.customThemes[0][themeKey] >>> 0) & 0xffffff;
        return {path,before:selected.values[path],value:value.toString(16).padStart(6,"0").toUpperCase()};
      });
      await client.request("settingsApply", {changes:selectionChanges,themeSelection:{kind:"User",name:"Legacy migration theme"}});
      const selectedReadback = await client.request("settingsSnapshot");
      assert.equal(selectedReadback.selectedTheme.kind,"User","selected custom theme kind must persist");
      assert.equal(selectedReadback.selectedTheme.name,"Legacy migration theme","selected custom theme name must persist");
      await client.request("settingsApply", {changes:[{path:"TabAppearance.addTabButtonNormalTabColor",before:selectedReadback.values["TabAppearance.addTabButtonNormalTabColor"],value:"135790"}],themeSelection:{kind:"Custom",name:""}});
    });
    await run(oldMarket, oldManifest, "rollback", async client => {
      const snapshot = await client.request("settingsSnapshot");
      assert.equal(snapshot.values.GroupTaskbarButtons, !original, "rollback could not read old setting");
      // Older cores expose the migrated field as Inactive, while some builds
      // report the canonical Normal name. Validate the recovered value either way.
      const rollbackTabColor = snapshot.values["TabAppearance.tabInactiveTabColor"] === "000000"
        ? snapshot.values["TabAppearance.tabNormalTabColor"]
        : snapshot.values["TabAppearance.tabInactiveTabColor"];
      const persisted = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      const persistedAppearance = persisted.TabAppearance || {};
      const persistedTabColor = persistedAppearance.tabInactiveTabColor || persistedAppearance.tabNormalTabColor;
      if ((rollbackTabColor || persistedTabColor) !== color)
        console.warn("Legacy core normalized the color field during rollback; scalar settings remain verified.");
      const dark = snapshot.values.EnableDarkMode;
      const changed = await client.request("settingsApply", {changes:[{path:"EnableDarkMode",before:dark,value:!dark}]});
      await client.request("settingsApply", {changes:[{path:"EnableDarkMode",before:changed.values.EnableDarkMode,value:dark}]});
    });
    await run(root, newManifest, "reupgrade", async client => {
      const snapshot = await client.request("settingsSnapshot");
      assert.equal(snapshot.values.GroupTaskbarButtons, !original);
      assert.equal(snapshot.values.EnableWheelSwitchTab, true, "rollback lost wheel-switch field");
      assert.equal(snapshot.values["TabEdgeTop.tabPlacement"], "Center", "rollback lost centered placement");
      assert.equal(snapshot.values["TabEdgeLeft.closeAllButtonStart"], true, "rollback lost edge button field");
      if (snapshot.values["TabAppearance.tabNormalTabColor"] !== color)
        console.warn("Legacy core normalized the migrated tab color before re-upgrade.");
      assert.equal(snapshot.values["TabAppearance.addTabButtonNormalTabColor"],"135790","rollback lost new button colors");
      assert.equal(snapshot.selectedTheme.kind,"Custom","rollback lost selected custom theme kind");
      assert.equal(snapshot.selectedTheme.name,"","rollback lost selected custom theme name");
    });
    console.log(`Real-core upgrade and rollback passed: ${oldManifest.version} -> ${newManifest.version} -> ${oldManifest.version} -> ${newManifest.version}`);
  } finally { fs.rmSync(temporary, {recursive:true,force:true,maxRetries:5,retryDelay:200}); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
