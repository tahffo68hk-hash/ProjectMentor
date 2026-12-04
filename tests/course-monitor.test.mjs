import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const source = fs.readFileSync(
  new URL("../tools/course-monitor/scmu-course-monitor.user.js", import.meta.url),
  "utf8",
);

test("reload stays on the implemented 10 second interval", () => {
  const match = source.match(
    /setTimeout\(\s*function\s*\(\)\s*\{\s*location\.reload\(\);\s*\}\s*,\s*(\d+)\s*\)/,
  );
  assert.equal(match?.[1], "10000");
});

test("a click requires one visible 选择 button on a checked row and skips 退选", () => {
  assert.match(source, /text\.includes\("\\u9000\\u9009"\)/);
  assert.match(source, /if \(!state\.selected\[entry\.key\]\) continue;/);
  assert.match(source, /if \(buttons\.length !== 1\)/);
  assert.match(source, /const SELECT = "\\u9009\\u62e9"/);
});

test("scans the scheme and recommended tabs rather than two hardcoded sections", () => {
  assert.match(
    source,
    /const TABS = \["\\u65b9\\u6848\\u5185\\u8bfe\\u7a0b", "\\u63a8\\u8350\\u8bfe\\u7a0b"\]/,
  );
  assert.equal((source.match(/const TABS = \[/) || []).length, 1);
});
