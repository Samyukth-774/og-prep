// Run after editing deadlines.js:  node data/check.js
const assert = require("assert"); global.window = {};
require("./deadlines.js");
const {checked, programs} = window.GMAT_DEADLINES, day = s => /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(Date.parse(s));
assert(day(checked), "checked date");
for (const p of programs){ const who = p.school+" "+p.name;
  assert(["mba","mim","mif","other"].includes(p.kind), who+": kind"); assert(["required","optional","accepted","check"].includes(p.gmat), who+": gmat");
  assert(/^https:\/\//.test(p.url), who+": url"); assert(p.region, who+": region");
  p.rounds.forEach((r,i) => { assert(day(r[1]), who+": "+r); assert(!i || r[1] >= p.rounds[i-1][1], who+": rounds out of order"); }); }
assert.equal(new Set(programs.map(p => p.school+p.name)).size, programs.length, "duplicate program");
console.log(programs.length+" programs ok, "+programs.filter(p => !p.rounds.length).length+" without dates");
