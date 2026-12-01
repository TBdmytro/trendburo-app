import { test } from "node:test";
import assert from "node:assert/strict";
import { priceFor } from "../lib/pipeline.js";

const p = (title, boutique, cat = "bags") => priceFor({ sourceKind: "official", boutique, region: "DE", currency: "EUR", flatMarkup: 0.1 }, null, null, cat, "Rimowa", { title }).ua;

test("Rimowa: +10% и ровная сумма по размеру чемодана", () => {
  assert.equal(p("Essential Cabin", 770), 880);          // 847 + 30 = 877 → 880
  assert.equal(p("Essential Check-In M", 880), 1010);    // 968 + 40
  assert.equal(p("Classic Check-In L", 1550), 1755);     // 1705 + 50
  assert.equal(p("Original Trunk Plus", 1950), 2195);    // 2145 + 50
  assert.equal(p("Original Trunk S", 1650), 1855);     // 1815 + 40 — средний
  assert.equal(p("Original Pilot", 1300), 1460);        // 1430 + 30 — маленький
  assert.equal(p("Original Trunk XL", 2070), 2330);     // 2277 + 50 = 2327 → 2330
  assert.equal(p("Harness Backpack for Cabin Suitcase", 490), 540); // аксессуар «для Cabin» — не чемодан
  assert.equal(p("Travel Pouch", 120), 135);             // не чемодан — общее правило
});
