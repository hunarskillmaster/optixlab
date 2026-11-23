import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS_CATALOG, FILTER_CATEGORIES, getFilterById } from './effectsCatalog';

test('catalog contains at least 20 unique visual effects across all categories', () => {
  assert.ok(EFFECTS_CATALOG.length >= 20, `Expected >=20 effects, got ${EFFECTS_CATALOG.length}`);
  assert.equal(EFFECTS_CATALOG.length, 24);

  const ids = new Set(EFFECTS_CATALOG.map((e) => e.id));
  assert.equal(ids.size, EFFECTS_CATALOG.length, 'Effect IDs must be unique');

  const validCats = new Set(FILTER_CATEGORIES.filter((c) => c.id !== 'all').map((c) => c.id));
  for (const effect of EFFECTS_CATALOG) {
    assert.ok(validCats.has(effect.category), `Invalid category for ${effect.id}`);
    assert.ok(effect.name.trim().length > 0);
    assert.ok(effect.description.trim().length > 10);
    assert.ok(effect.gestureHint.trim().length > 10);
    assert.ok(effect.defaultParams.intensity >= 0 && effect.defaultParams.intensity <= 100);
    assert.ok(effect.defaultParams.radius >= 0 && effect.defaultParams.radius <= 100);
    assert.ok(effect.defaultParams.speed >= 0 && effect.defaultParams.speed <= 100);
  }
});

test('getFilterById resolves known filters and safely falls back for unknown ids', () => {
  const thermal = getFilterById('thermal_infrared');
  assert.equal(thermal.name, 'Thermal Infrared');

  const fallback = getFilterById('non_existent_filter');
  assert.equal(fallback.id, EFFECTS_CATALOG[0].id);
});
