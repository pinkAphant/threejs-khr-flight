import { chromium } from '../../threejs-khr-world/node_modules/playwright/index.mjs';

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (error) => console.error('PAGE ERROR', error.message));
try {
  await page.goto('http://127.0.0.1:4177', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Build', exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.locator('button[title^="Kolmogorov AH-6 Scout Helicopter ("]').click();
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.waitForFunction(() => window.__khrFlightTest?.snapshot()?.archetype === 'helicopter', undefined, { timeout: 30000 });
  const vacuum = page.getByRole('button', { name: '0g Vacuum', exact: true });
  if (await vacuum.count()) await vacuum.click();
  const samples = await page.evaluate(async () => {
    window.__khrFlightTest.resetGround();
    const output = [];
    const captureAt = new Set([0, 1, 2, 3, 4, 5]);
    for (let frame = 0; frame < 6; frame++) {
      await new Promise(requestAnimationFrame);
      if (!captureAt.has(frame)) continue;
      const s = window.__khrFlightTest.snapshot();
      output.push({
        frame,
        position: s.position,
        velocity: s.velocity,
        angularVelocity: s.angularVelocity,
        controllerAngularVelocity: s.controllerAngularVelocity,
        droneTune: s.droneTune,
        flightTune: s.flightTune,
        chassisClearance: s.chassisClearance,
        chassisContacts: s.chassisContacts,
        contacts: s.contacts,
        input: s.input,
        wheels: s.wheels.map(({ name, contact, compression, attachmentError, hitPosition }) => ({ name, contact, compression, attachmentError, hitPosition })),
        mass: s.mass,
        centerOfMass: s.centerOfMass,
        principalInertia: s.principalInertia,
        propellers: s.propellers.map(({ name, maxThrust, forcePotential, torquePotential, finalThrottle, thrustImpulseMagnitude, torqueImpulseMagnitude, worldPosition, worldDirection }) => ({ name, maxThrust, forcePotential, torquePotential, finalThrottle, thrustImpulseMagnitude, torqueImpulseMagnitude, worldPosition, worldDirection })),
      });
    }
    return output;
  });
  console.log(JSON.stringify(samples, null, 2));
} finally {
  await browser.close();
}
