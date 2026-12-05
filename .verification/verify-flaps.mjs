import assert from 'node:assert/strict';
import { chromium } from '../../threejs-khr-world/node_modules/playwright/index.mjs';

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

try {
  await page.goto('http://127.0.0.1:4177', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Bush Plane/ }).click();
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.waitForFunction(() => {
    const state = window.__khrFlightTest?.snapshot();
    return state && state.flaps.left !== null && state.flaps.right !== null;
  }, { timeout: 30000 });

  const run = async (angle) => {
    await page.evaluate((value) => window.__khrFlightTest.setFlapTarget(value), angle);
    await page.evaluate(() => window.__khrFlightTest.resetBody());
    await page.waitForFunction((value) => {
      const state = window.__khrFlightTest.snapshot();
      return state && Math.abs(state.flaps.left - value) < 0.06 && Math.abs(state.flaps.right - value) < 0.06;
    }, angle, { timeout: 15000 });
    const start = await page.evaluate(() => {
      window.__khrFlightTest.resetBody();
      return window.__khrFlightTest.snapshot();
    });
    await page.waitForFunction((startZ) => {
      const state = window.__khrFlightTest.snapshot();
      return state && state.position.z - startZ >= 12;
    }, start.position.z, { timeout: 30000 });
    const end = await page.evaluate(() => window.__khrFlightTest.snapshot());
    return {
      start,
      end,
      deltaVelocity: {
        x: end.velocity.x - start.velocity.x,
        y: end.velocity.y - start.velocity.y,
        z: end.velocity.z - start.velocity.z,
      },
      deltaAngularVelocity: {
        x: end.angularVelocity.x - start.angularVelocity.x,
        y: end.angularVelocity.y - start.angularVelocity.y,
        z: end.angularVelocity.z - start.angularVelocity.z,
      },
    };
  };

  const neutral = await run(0);
  const deployed = await run(-0.5);
  const result = {
    neutral,
    deployed,
    incremental: {
      verticalVelocity: deployed.deltaVelocity.y - neutral.deltaVelocity.y,
      forwardVelocity: deployed.deltaVelocity.z - neutral.deltaVelocity.z,
      pitchRate: deployed.deltaAngularVelocity.x - neutral.deltaAngularVelocity.x,
    },
    errors,
  };
  console.log(JSON.stringify(result, null, 2));
  assert.ok(result.incremental.verticalVelocity > 0.15, 'deployed flaps must add physical lift in the live aircraft');
  assert.ok(result.incremental.forwardVelocity < -0.01, 'deployed flaps must add physical drag');
  assert.ok(result.incremental.pitchRate > 0.01, 'deployed aft flaps must pitch the live aircraft nose-down');
  assert.ok(Math.abs(deployed.end.flaps.left + 0.5) < 0.08, 'left actuator must hold its target under aerodynamic load');
  assert.ok(Math.abs(deployed.end.flaps.right + 0.5) < 0.08, 'right actuator must hold its target under aerodynamic load');
  assert.deepEqual(errors, []);
  await page.screenshot({ path: 'artifacts/flap-physics.png', fullPage: true });
} catch (error) {
  console.error('Browser errors:', errors);
  console.error('Last physics state:', await page.evaluate(() => window.__khrFlightTest?.snapshot()));
  console.error('Page text:', await page.locator('body').innerText());
  await page.screenshot({ path: 'artifacts/flap-debug.png', fullPage: true });
  throw error;
} finally {
  await browser.close();
}
