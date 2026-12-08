import assert from "node:assert/strict";
import { test } from "node:test";
import { DICTS } from "../src/i18n";
import { qrCode, qrSvg } from "../src/qr";

test("a table url fits a version 4 code with the three finder patterns", () => {
  const m = qrCode("https://dav1dushka.github.io/comanda/#/table/12");
  assert.equal(m.length, 33); // version 4 = 17 + 4 * 4
  const finderAt = (x: number, y: number) =>
    [0, 6].every((d) => m[y][x + d] && m[y + d][x]) && m[y + 1][x + 1] === false && m[y + 3][x + 3] === true;
  assert.ok(finderAt(0, 0) && finderAt(26, 0) && finderAt(0, 26));
  for (let i = 8; i < 25; i++) assert.equal(m[6][i], i % 2 === 0, "timing pattern alternates");
  assert.equal(m[33 - 8][8], true, "dark module");
});

test("the same text always gives the same code, longer text a bigger one", () => {
  assert.deepEqual(qrCode("table 5"), qrCode("table 5"));
  assert.ok(qrCode("x".repeat(150)).length > qrCode("x").length);
  assert.throws(() => qrCode("x".repeat(400)), /too long/);
  assert.match(qrSvg("hi"), /^<svg [^>]*viewBox="0 0 29 29"/); // 21 modules + quiet zone
});

test("every language has every string, with Ukrainian plurals", () => {
  const keys = Object.keys(DICTS.en).sort();
  for (const lang of ["it", "uk"] as const) assert.deepEqual(Object.keys(DICTS[lang]).sort(), keys);
  assert.match(DICTS.uk.send(1, "8 €"), /1 позиція/);
  assert.match(DICTS.uk.send(3, "8 €"), /3 позиції/);
  assert.match(DICTS.uk.send(11, "8 €"), /11 позицій/);
  assert.match(DICTS.it.send(2, "8 €"), /2 articoli/);
});
