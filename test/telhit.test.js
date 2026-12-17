import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const f of ["index.html", "beta.html"]) test("поиск по телефону: " + f, () => {
  const src = readFileSync(new URL("../" + f, import.meta.url), "utf8"), m = /const telHit=[\s\S]*?\.startsWith\(c\)\};/.exec(src);
  assert.ok(m); const telHit = new Function(m[0] + "return telHit")(), P = "+380 67 111 22 33";
  for (const q of ["0671112233", "+380671112233", "80671112233", "380 67 111", "067-111", "671112233", "2233"]) assert.equal(telHit(P, q), true, q);
  for (const q of ["0991112233", "067 222", "12", "", "ольга", "67a", "+380"]) assert.equal(telHit(P, q), q === "+380", q);
  assert.equal(telHit("", "0671112233"), false); assert.equal(telHit("+49 151 234", "49151"), true);
});
