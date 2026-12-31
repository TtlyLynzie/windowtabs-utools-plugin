"use strict";
const assert = require("assert").strict;
const nav = require("../settings-navigation.js");
const schema = require("../settings-schema.json");
function check({pages, sections, hidden}, fields) {
  const ids = new Set(pages.map(([id])=>id));
  assert.equal(ids.size,pages.length,"重复页面");
  const paths = new Set(fields.map(f=>f.path));
  assert.equal(paths.size,fields.length,"schema 有重复字段");
  const assigned = new Set();
  const routes = new Set();
  function claim(path) {
    assert.ok(paths.has(path),"未知或已删除字段 "+path);
    assert.ok(!assigned.has(path),"重复归属 "+path);
    assigned.add(path);
  }
  const counts = {};
  for(const {page,id,label,edge,paths:keys} of sections) {
    const route=[page,id,edge].join("/");
    assert.ok(ids.has(page) && id && label && keys.length && !routes.has(route),route);
    routes.add(route);
    for(const key of keys) {
      claim(key);
      const side=/^TabEdge(Top|Left|Right|Bottom)\./.exec(key);
      if(side) assert.equal(edge,side[1],key);
      counts[page]=(counts[page]||0)+1;
    }
  }
  for(const [path,reason] of Object.entries(hidden)) {
    assert.ok(reason.trim(),path);
    claim(path);
  }
  assert.deepEqual([...paths].filter(k=>!assigned.has(k)),[],"未分类字段");
  return counts;
}
const counts=check(nav,schema.fields);
assert.throws(()=>check(nav,[...schema.fields,{path:"NewSetting"}]),/未分类/);
assert.throws(()=>check({...nav,hidden:{...nav.hidden, [nav.sections[0].paths[0]]:"test"}},schema.fields),/重复归属/);
assert.throws(()=>check({...nav,hidden:{...nav.hidden,RemovedField:"test"}},schema.fields),/未知或已删除/);
console.log(schema.upstream,counts,"hidden",Object.keys(nav.hidden).length,"total",schema.fields.length);
