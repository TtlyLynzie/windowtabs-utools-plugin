"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { createHash } = require("crypto");
const loadPreload = require("../tests/load-preload.cjs");

async function main() {
  assert.equal(process.platform, "win32", "Run the real-core smoke on Windows");
  const root = path.resolve(process.argv[2] || path.join(__dirname, "../dist/market"));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "helper/current.json"), "utf8").replace(/^\uFEFF/, ""));
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "wt-client-smoke-"));
  const coreDirectory = path.join(temporary, "core");
  fs.cpSync(path.dirname(path.join(root, "helper", manifest.path)), coreDirectory, { recursive: true });
  const pipeName = `\\\\.\\pipe\\windowtabs-client-smoke-${process.pid}-${Date.now()}`;
  const settingsPath = path.join(temporary, "WindowTabsSettings.json");
  const { PipeClient } = loadPreload(root);
  const client = new PipeClient(pipeName);
  async function updateThemes(items, revision, themeSelection) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await client.request("themesUpdate", {items, revision, ...(themeSelection ? {themeSelection} : {})}, 8000);
      } catch (error) {
        if (error.code !== "SETTINGS_CONFLICT" || attempt === 2) throw error;
        revision = (await client.request("settingsSnapshot", {}, 8000)).revision;
      }
    }
  }
  const child = spawn(path.join(coreDirectory, "WindowTabs.exe"),
    [`--windowtabs-ipc-pipe=${pipeName}`, `--windowtabs-settings=${settingsPath}`], {
    cwd: coreDirectory, windowsHide: true, stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", data => { output = (output + data).slice(-8000); });
  child.stderr.on("data", data => { output = (output + data).slice(-8000); });
  let spawnError;
  child.on("error", error => { spawnError = error; });
  const exited = new Promise(resolve => child.once("exit", resolve));
  try {
    const deadline = Date.now() + 20000;
    while (true) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) throw new Error(`Core exited before connect: ${child.exitCode}`);
      try { await client.connect(500); break; }
      catch (error) {
        if (Date.now() >= deadline) throw error;
        await new Promise(resolve => setTimeout(resolve, 150));
      }
    }
    const hello = await client.request("hello");
    assert.equal(hello.protocolVersion, 1);
    assert.equal(hello.coreVersion, manifest.version);
    assert.equal(hello.buildId, manifest.buildId);
    assert.ok(hello.capabilities.includes("integrated-settings-v1"));
    assert.equal(hello.pid, child.pid, "Must connect to the core started by this test");
    assert.equal((await client.request("status")).running, true);
    const schema = JSON.parse(fs.readFileSync(path.join(root, "settings-schema.json"), "utf8"));
    const schemaSha256 = createHash("sha256").update(fs.readFileSync(path.join(root, "settings-schema.json"))).digest("hex");
    const initial = await client.request("settingsSnapshot", {}, 8000);
    assert.equal(initial.contractVersion, 3);
    assert.deepEqual(Object.keys(initial.values).sort(), schema.fields.map(field => field.path).sort());
    for (const key of ["SnapDetectionMode", "CloseAllTabsButtonMode", "TabEdgeTop.addTabButton",
      "TabEdgeTop.closeAllButtonStart", "TabEdgeTop.closeAllButtonEnd",
      "TabEdgeLeft.closeAllButtonStart", "EnableWheelSwitchTab", "TabEdgeTop.tabPlacement",
      "ToolButtonItems.SnapUp", "ToolButtonItems.Settings", "TaskbarOrderMode", "SnapAnimation"]) {
      const field = schema.fields.find(item => item.path === key);
      assert.ok(field, `New upstream setting is missing: ${key}`);
      const before = initial.values[key];
      const value = field.type === "boolean" ? !before : field.options.find(item => item.value !== before).value;
      const applied = await client.request("settingsApply", {changes:[{path:key,before,value}]}, 8000);
      assert.deepEqual(applied.values[key], value, `${key} must round-trip`);
      const reverted = await client.request("settingsApply", {changes:[{path:key,before:value,value:before}]}, 8000);
      assert.deepEqual(reverted.values[key], before, `${key} must restore`);
    }
    assert.equal(initial.presets.length, 39, "All upstream color presets must be exposed");
    for (const edge of ["Top", "Left", "Right", "Bottom"]) {
      const placement = schema.fields.find(field=>field.path===`TabEdge${edge}.tabPlacement`);
      assert.deepEqual(placement.options.map(option=>option.value), ["Start", "Center", "End"]);
      for (const end of ["Start", "End"])
        assert.ok(schema.fields.some(field=>field.path===`TabEdge${edge}.closeAllButton${end}`));
    }
    for (const field of schema.fields.filter(item => item.type === "color")) {
      const before = initial.values[field.path];
      assert.match(before, /^[0-9A-F]{6}$/i, `Effective color missing: ${field.path}`);
      const value = before === "123456" ? "654321" : "123456";
      const saved = await client.request("settingsApply", {changes:[{path:field.path,before,value}]}, 8000);
      assert.equal(saved.values[field.path], value, `${field.path} failed color writeback: selected=${JSON.stringify(saved.selectedTheme)}`);
      const reread = await client.request("settingsSnapshot");
      assert.equal(reread.values[field.path], value);
      await client.request("settingsApply", {changes:[{path:field.path,before:value,value:before}]}, 8000);
    }
    const target = schema.fields.find(field => field.path === "EnableDarkMode");
    const before = initial.values[target.path], changed = !before;
    const applied = await client.request("settingsApply", { changes: [{path:target.path,before,value:changed}] }, 8000);
    assert.equal(applied.values[target.path], changed, "setting must be read back after save");
    await assert.rejects(client.request("settingsApply", { changes: [{path:target.path,before,value:before}] }, 8000), error => error.code === "SETTINGS_CONFLICT");
    await assert.rejects(client.request("settingsApply", { changes: [{path:"TabPreviewDelay",before:applied.values.TabPreviewDelay,value:-1}] }, 8000), error => error.code === "INVALID_SETTING");
    const restored = await client.request("settingsApply", { changes: [{path:target.path,before:changed,value:before}] }, 8000);
    assert.equal(restored.values[target.path], before);
    assert.ok(fs.existsSync(settingsPath), "isolated settings must be written");
    const apps = await client.request("applications", {}, 8000);
    assert.ok(Array.isArray(apps.apps));
    const testApp = path.join(temporary, "WindowTabsSmokeApp.exe");
    let updatedApps = await client.request("applicationUpdate", {path:testApp,enabled:true,autoGroup:true,category:7}, 8000);
    const sameWindowsPath = (left, right) =>
      path.win32.normalize(left).toLowerCase() === path.win32.normalize(right).toLowerCase();
    let testRule = updatedApps.apps.find(app => sameWindowsPath(app.path, testApp));
    assert.ok(testRule && testRule.enabled && testRule.autoGroup && testRule.category === 7, "application rule must round-trip");
    updatedApps = await client.request("applicationUpdate", {path:testApp,remove:true}, 8000);
    assert.equal(updatedApps.apps.some(app => sameWindowsPath(app.path, testApp)), false, "test application rule must be removable");
    const afterApps = await client.request("settingsSnapshot", {}, 8000);
    const theme = { name:"Runtime smoke theme" };
    for (const field of schema.fields.filter(field => field.type === "color")) {
      const name = field.path.slice("TabAppearance.".length);
      const key = name.startsWith("tab") ? name[3].toLowerCase()+name.slice(4) : name;
      theme[key] = (parseInt(initial.values[field.path], 16) | 0xff000000);
    }
    const themed = await updateThemes([theme], afterApps.revision);
    assert.equal(themed.customThemes.length, 1, "custom theme must round-trip");
    const userThemeChanges = schema.fields.filter(field => field.type === "color").map(field => {
      const name=field.path.slice("TabAppearance.".length);
      const key=name.startsWith("tab")?name[3].toLowerCase()+name.slice(4):name;
      const value=(theme[key]>>>0)&0xffffff;
      return {path:field.path,before:themed.values[field.path],value:value.toString(16).padStart(6,"0").toUpperCase()};
    });
    const selectedUser = await client.request("settingsApply", {changes:userThemeChanges,themeSelection:{kind:"User",name:theme.name}}, 8000);
    assert.deepEqual(selectedUser.selectedTheme,{kind:"User",name:theme.name},"named custom theme selection must persist");
    const renamedTheme={...theme,name:"Runtime smoke renamed theme"};
    const renamed=await updateThemes([renamedTheme],selectedUser.revision,{kind:"User",name:renamedTheme.name});
    assert.deepEqual(renamed.selectedTheme,{kind:"User",name:renamedTheme.name},"renaming selected theme must update saved theme name");
    const themesCleared = await updateThemes([], renamed.revision);
    assert.equal(themesCleared.customThemes.length, 0);
    assert.deepEqual(themesCleared.selectedTheme,{kind:"Custom",name:""},"deleting selected theme must preserve it as Custom");
    for (const field of schema.fields.filter(field=>field.type==="color"))
      assert.equal(themesCleared.values[field.path],selectedUser.values[field.path],`delete selected theme lost ${field.path}`);
    const preset=selectedUser.presets[0];
    const presetChanges=schema.fields.filter(field=>field.type==="color").map(field=>({path:field.path,before:themesCleared.values[field.path],value:preset.colors[field.path.split(".")[1]]}));
    const selectedPreset=await client.request("settingsApply",{changes:presetChanges,themeSelection:{kind:"Preset",name:preset.name}},8000);
    assert.deepEqual(selectedPreset.selectedTheme,{kind:"Preset",name:preset.name},"named preset selection must persist");
    const workspaces = await client.request("workspaces", {}, 8000);
    assert.ok(Array.isArray(workspaces.items));
    const workspaceReadback = await client.request("workspaceUpdate", {items:workspaces.items,revision:workspaces.revision}, 8000);
    assert.deepEqual(workspaceReadback.items, workspaces.items, "workspace definitions must round-trip");
    const storage = await client.request("storageInfo", {}, 8000);
    assert.ok(sameWindowsPath(fs.realpathSync.native(storage.path), fs.realpathSync.native(settingsPath)),
      "storage must resolve to the isolated settings file");
    await assert.rejects(client.request("notAnIpcMethod"), error => error.code === "INVALID_REQUEST");
    assert.equal((await client.request("shutdown", {}, 5000)).accepted, true);
    assert.equal(client.legacyResponseIdCount, 0, "New builds must echo exact IDs; legacy fallback may not hide a native regression");
    let timer;
    try {
      await Promise.race([exited, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Core failed to exit after shutdown")), 10000);
      })]);
    } finally { clearTimeout(timer); }
    const proof = { passed:true, suite:"integrated-settings-v1", buildId:manifest.buildId,
      sha256:manifest.sha256, schemaSha256, updaterDisabled:true, testedAt:new Date().toISOString() };
    if (process.argv[3]) fs.writeFileSync(path.resolve(process.argv[3]), JSON.stringify(proof, null, 2)+"\n");
    console.log(`Integrated settings runtime passed: ${manifest.patchId} (${manifest.sha256})`);
  } catch (error) {
    console.error("IPC trace:", JSON.stringify(client.trace));
    console.error("Core output:", output);
    try {
      const debug=JSON.parse(fs.readFileSync(settingsPath,"utf8"));
      console.error("Isolated theme debug:",JSON.stringify({selected:debug.SelectedColorTheme,appearance:debug.TabAppearance?.tabNormalTextColor,saved:debug.SavedCustomColors?.normalTextColor}));
    } catch (_) {}
    throw error;
  } finally {
    client.close();
    if (child.exitCode === null) {
      child.kill();
      await exited;
    }
    fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
