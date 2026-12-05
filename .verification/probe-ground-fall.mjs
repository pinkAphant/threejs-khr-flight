import { chromium } from '../../threejs-khr-world/node_modules/playwright/index.mjs';

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (error) => console.error('PAGE ERROR', error.message));
try {
  const params = new URLSearchParams();
  if (process.argv.includes('--no-friction')) params.set('noTireFriction', '');
  if (process.argv.includes('--center-mass')) params.set('centerMass', '');
  if (process.argv.includes('--ray')) params.set('raySuspension', '');
  const query = params.size ? `?${params}` : '';
  await page.goto(`http://127.0.0.1:4177${query}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Build', exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.locator('button[title^="Kolmogorov AH-6 Scout Helicopter ("]').click();
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.waitForFunction(() => window.__khrFlightTest?.snapshot()?.archetype === 'helicopter', undefined, { timeout: 30000 });
  const vacuum = page.getByRole('button', { name: '0g Vacuum', exact: true });
  if (await vacuum.count()) await vacuum.click();
  const samples = await page.evaluate(async () => {
    window.__khrFlightTest.setPropulsionEnabled(false);
    if (new URLSearchParams(location.search).has('centerMass')) window.__khrFlightTest.centerMassAtBodyOriginForDiagnostics();
    window.__khrFlightTest.resetGround();
    const output = [];
    for (let frame = 0; frame < 240; frame++) {
      await new Promise(requestAnimationFrame);
      if (frame % 5 !== 0 && frame < 12) continue;
      const s = window.__khrFlightTest.snapshot();
      output.push({
        frame,
        position: s.position,
        velocity: s.velocity,
        angularVelocity: s.angularVelocity,
        worldCom: s.worldCom,
        rotorDirection: s.propellers[0].worldDirection,
        chassisClearance: s.chassisClearance,
        chassisContacts: s.chassisContacts,
        wheels: s.wheels.map(({ name, contact, compression, attachmentError, hitPosition, supportImpulse, rayOriginVelocity, dampingVelocity, springK, dampingC, rayUpDirection, trueComVelocity, comVelocityError, floatImpulse, lngFrictionImpulse, latFrictionImpulse }) => ({ name, contact, compression, attachmentError, hitPosition, supportImpulse, rayOriginVelocity, dampingVelocity, springK, dampingC, rayUpDirection, trueComVelocity, comVelocityError, floatImpulse, lngFrictionImpulse, latFrictionImpulse })),
        joints: s.joints.map(({ name, hingeError }) => ({ name, hingeError })),
      });
    }
    return output;
  });
  console.log(JSON.stringify(samples, null, 2));
} finally {
  await browser.close();
}
