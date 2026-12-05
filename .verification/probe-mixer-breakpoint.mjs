import { chromium } from '../../threejs-khr-world/node_modules/playwright/index.mjs';

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const cdp = await page.context().newCDPSession(page);
const captures = [];
let breakpointId;
try {
  await cdp.send('Debugger.enable');
  cdp.on('Debugger.paused', async (event) => {
    try {
      const frame = event.callFrames[0];
      const expression = `JSON.stringify({
        name: p.name,
        base,
        ffMix,
        pdMix,
        raw,
        indX,
        indY,
        indZ,
        pot: JSON.parse(JSON.stringify(pot)),
        torqueBody: { x: torqueBody.current.x, y: torqueBody.current.y, z: torqueBody.current.z },
        liftRotorCountGuess,
        activeAirMode,
        angular: JSON.parse(JSON.stringify(vehicleAngVel.current)),
        p: { ly: p.ly, ay: p.ay, maxThrust: p.maxThrust }
      })`;
      const result = await cdp.send('Debugger.evaluateOnCallFrame', { callFrameId: frame.callFrameId, expression, returnByValue: true });
      captures.push(result.exceptionDetails ? { exception: result.exceptionDetails } : JSON.parse(result.result.value));
      if (captures.length >= 8 && breakpointId) {
        await cdp.send('Debugger.removeBreakpoint', { breakpointId });
        breakpointId = undefined;
      }
    } catch (error) {
      captures.push({ error: String(error) });
    } finally {
      await cdp.send('Debugger.resume');
    }
  });
  await page.goto('http://127.0.0.1:4177', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Build', exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.locator('button[title^="Kolmogorov AH-6 Scout Helicopter ("]').click();
  const breakpoint = await cdp.send('Debugger.setBreakpointByUrl', {
    urlRegex: 'vehicle-B_PClbTR\\.js$',
    lineNumber: 944,
  });
  breakpointId = breakpoint.breakpointId;
  console.log('BREAKPOINT', JSON.stringify(breakpoint));
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.waitForFunction(() => window.__khrFlightTest?.snapshot()?.archetype === 'helicopter', undefined, { timeout: 30000 });
  for (let i = 0; i < 40 && captures.length < 8; i++) await page.waitForTimeout(50);
  console.log(JSON.stringify(captures, null, 2));
} finally {
  if (breakpointId) await cdp.send('Debugger.removeBreakpoint', { breakpointId }).catch(() => {});
  await cdp.send('Debugger.resume').catch(() => {});
  await browser.close();
}
