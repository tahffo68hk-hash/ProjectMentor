import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(new URL("..", import.meta.url).pathname);

function read(rel) {
  return fs.readFileSync(path.join(root, rel));
}

test("root README is UTF-8 Markdown, not a Word document", () => {
  const bytes = read("README.md");
  assert.equal(bytes.subarray(0, 2).toString(), "# ");
  assert.equal(bytes.includes(0), false);
  assert.notEqual(bytes.subarray(0, 2).toString(), "PK");
  const text = bytes.toString("utf8");
  assert.match(text, /^# ProjectMentor\n/);
  assert.doesNotMatch(text, /Create Next App|Deploy on Vercel|REQUIRED SUB-SKILL|抖音|Douyin/);
});

test("removed instruction files stay deleted", () => {
  for (const rel of [
    "frontend/README.md",
    "frontend/AGENTS.md",
    "frontend/CLAUDE.md",
    "tools/course-monitor/README.md",
    "docs/superpowers/plans/2026-07-12-course-monitor.md",
    "docs/superpowers/specs/2026-07-12-douyin-doubao-extractor-design.md",
  ]) {
    assert.equal(fs.existsSync(path.join(root, rel)), false, rel);
  }
});

test("the window title is ProjectMentor", () => {
  const layout = read("frontend/src/app/layout.tsx").toString("utf8");
  assert.match(layout, /title:\s*"ProjectMentor"/);
  assert.doesNotMatch(layout, /Create Next App/);
});
