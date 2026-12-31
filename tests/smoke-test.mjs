import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(root, "index.html"), "utf8");
const renderer = readFileSync(resolve(root, "renderer.js"), "utf8");
const preload = readFileSync(resolve(root, "preload.js"), "utf8");
const manifest = JSON.parse(readFileSync(resolve(root, "plugin.json"), "utf8"));

for (const id of ["navigation", "connection", "content", "savebar", "saveState", "dialog", "importFile"]) {
  assert.match(html, new RegExp(`id=["']${id}["']`), `index.html 缺少 ${id}`);
}
assert.equal(manifest.main, "index.html");
assert.equal(manifest.preload, "preload.js");
assert.ok(manifest.features.some((feature) => feature.code === "windowtabs"));
assert.match(html, /settings-model\.js/);
assert.match(html, /settings-navigation\.js/);
assert.doesNotMatch(html, /mock\.js/);
assert.match(html, /id="searchSettings"/);
assert.match(renderer, /searchResults/);
assert.match(renderer, /aria-label.*本页目录/);
assert.match(renderer, /aria-selected/);
assert.match(renderer, /已启用标签/);
assert.match(renderer, /应用排序方式/);
assert.match(renderer, /工作区排序方式/);
assert.match(renderer, /重启 WindowTabs/);
assert.match(renderer, /settingsSnapshot/);
assert.match(renderer, /workspaceRestoreStatus/);
assert.doesNotMatch(renderer, /openSettings/);
assert.match(preload, /JSON\.parse\(line\.replace\(\/\^\\uFEFF\//, "preload.js must tolerate a UTF-8 BOM");
assert.match(preload, /PLUGIN_VERSION = "1\.2"/);
assert.equal(manifest.version, "1.2");
assert.match(renderer, /standard-software\/WindowTabs/);

const require = createRequire(import.meta.url);
const M = require(resolve(root, "settings-model.js"));
const schema = JSON.parse(readFileSync(resolve(root, "settings-schema.json"), "utf8"));
assert.equal(schema.contractVersion, 3);
for (const [path, value] of Object.entries({
  ToolButtonsPosition: "first",
  "ToolButtonItems.GroupMenu": false,
  "ToolButtonItems.Settings": true,
  "ToolButtonItems.SnapLeft": true,
  "ToolButtonItems.SnapRight": true,
  "ToolButtonItems.SnapUp": false,
  "ToolButtonItems.SnapMaximize": false,
  "ToolButtonItems.CloseAll": true,
  TaskbarOrderMode: "position",
  SnapButtonMoveCursor: true,
  "HotKeys.closeAllTabs": 0,
  "HotKeys.stepSnapLeft": 6949,
  "HotKeys.stepSnapRight": 6951,
  "HotKeys.stepSnapUp": 6950,
  "HotKeys.stepSnapDown": 6952,
  "HotKeys.snapTopLeft": 0,
  HideGroupItemsInTabMenu: false
})) {
  assert.equal(schema.fields.find(field => field.path === path)?.default, value, `missing or changed upstream setting ${path}`);
}
const values = Object.fromEntries(schema.fields.map(field => [field.path, field.default]));
const snapshot = { contractVersion: schema.contractVersion, values, revision: "r1", presets: [], customThemes: [] };
const draft = new M.Draft(schema, snapshot);
draft.set("EnableCtrlNumberHotKey", true);
draft.set("EnableAltNumberHotKey", true);
assert.equal(draft.values.EnableCtrlNumberHotKey, false, "number-key modes remain mutually exclusive");
assert.throws(() => new M.Draft(schema, { ...snapshot, values: {} }), /设置内容不完整/);
const firstColor = schema.fields.find(field => field.type === "color");
assert.throws(() => draft.set(firstColor.path, "not-a-color"), /值不正确/);
draft.set(firstColor.path, "AABBCC");
assert.deepEqual(draft.changes().find(change => change.path === firstColor.path), {
  path: firstColor.path, before: firstColor.default, value: "AABBCC"
});
console.log("source smoke test passed");
