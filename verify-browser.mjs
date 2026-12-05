import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '../threejs-khr-world/node_modules/playwright/index.mjs';

const baseUrl = process.env.FLIGHT_TEST_URL ?? 'http://127.0.0.1:4177';
const requested = process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length);
const phases = new Set((requested ?? 'matrix,tail,trace,export,edges').split(','));
const artifacts = new URL('./artifacts/', import.meta.url);
await mkdir(artifacts, { recursive: true });

const archetypes = [
  { id: 'helicopter', label: 'Kolmogorov AH-6 Scout Helicopter', wheels: 4 },
  { id: 'quad-drone', label: 'Kolmogorov Heavy Quadrotor', wheels: 4 },
  { id: 'prop-plane', label: 'Kolmogorov STOL Bush Plane', wheels: 3 },
  { id: 'supersonic-jet', label: 'Kolmogorov Delta Spaceplane', wheels: 3 },
  { id: 'starfighter', label: 'Kolmogorov 6DOF Interceptor', wheels: 3 },
  { id: 'jetpack', label: 'Kolmogorov Twin-Bell Jetpack', wheels: 4 },
];

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
const downloads = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
page.on('download', (download) => downloads.push(download.suggestedFilename()));

const snapshot = () => page.evaluate(() => window.__khrFlightTest?.snapshot());
const selectArchetype = async ({ label }) => {
  await page.locator(`button[title^="${label} ("]`).click();
};
const enterTestPad = async (craft) => {
  await selectArchetype(craft);
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.waitForFunction((id) => window.__khrFlightTest?.snapshot()?.archetype === id, craft.id, { timeout: 30000 });
  const vacuum = page.getByRole('button', { name: '0g Vacuum', exact: true });
  if (await vacuum.count()) await vacuum.click();
  await page.waitForFunction(() => (window.__khrFlightTest?.snapshot()?.wheels.length ?? 0) > 0);
};
const resetGround = async (height = 0.65) => {
  await page.evaluate((y) => window.__khrFlightTest.resetGround(y), height);
};
const setPropulsionEnabled = async (enabled) => {
  await page.evaluate((value) => window.__khrFlightTest.setPropulsionEnabled(value), enabled);
};
const waitSettled = async (timeout = 20000) => {
  await page.waitForFunction(() => {
    const s = window.__khrFlightTest?.snapshot();
    return s && s.wheels.length > 0 && s.wheels.every((wheel) => wheel.contact) &&
      Math.abs(s.velocity.y) < 0.2 && Math.abs(s.angularVelocity.x) < 0.3 && Math.abs(s.angularVelocity.z) < 0.3;
  }, undefined, { timeout });
  await page.waitForTimeout(500);
  return snapshot();
};
const assertGrounded = (s, expectedWheels) => {
  assert.ok(s, 'missing physical snapshot');
  assert.equal(s.wheels.length, expectedWheels);
  assert.ok(s.wheels.every((wheel) => wheel.contact), `wheel contact missing: ${JSON.stringify(s.wheels)}`);
  assert.ok(s.wheels.every((wheel) => wheel.compression > -0.025 && wheel.compression <= wheel.travel + 0.025),
    `suspension outside travel: ${JSON.stringify(s.wheels)}`);
  assert.ok(s.wheels.every((wheel) => wheel.attachmentError < 0.035),
    `wheel detached from authored mount: ${JSON.stringify(s.wheels)}`);
  assert.equal(s.chassisContacts, 0, `chassis is resting on the runway: ${JSON.stringify(s.position)}`);
  assert.ok(s.chassisClearance > 0.015, `insufficient chassis clearance: ${s.chassisClearance}`);
  assert.ok(s.joints.every((joint) => joint.hingeError < 0.035),
    `articulated pivot drift: ${JSON.stringify(s.joints)}`);
};
const measureDrop = async () => {
  await resetGround(2.5);
  return page.evaluate(async () => {
    const started = performance.now();
    let maxCompression = 0;
    let maxChassisContacts = 0;
    let finalState = null;
    while (performance.now() - started < 5000) {
      await new Promise(requestAnimationFrame);
      finalState = window.__khrFlightTest.snapshot();
      for (const wheel of finalState.wheels) maxCompression = Math.max(maxCompression, wheel.compression);
      maxChassisContacts = Math.max(maxChassisContacts, finalState.chassisContacts);
    }
    return { maxCompression, maxChassisContacts, finalState };
  });
};
const measureRender = async (milliseconds = 2500) => {
  await page.evaluate(() => window.__khrFlightRenderTest.reset());
  await page.waitForTimeout(milliseconds);
  return page.evaluate(() => window.__khrFlightRenderTest.snapshot());
};
const tracedFixture = () => {
  const vertices = [];
  const panels = [];
  let nextVertexId = 1;
  const addPanel = (name, role, points, mirrorX, bridgeCenter, hinged) => {
    const vertexIds = points.map((pos) => {
      const id = nextVertexId++;
      vertices.push({ id, pos, normal: [0, 1, 0], centerline: Math.abs(pos[0]) < 1e-8 });
      return id;
    });
    panels.push({
      id: `${name}_browser`, name, role, colorHex: '#22d3ee', vertexIds,
      thicknessM: 0.04, mirrorX, bridgeCenter, hingeEdgeIndex: hinged ? 0 : null,
    });
  };
  addPanel('canopy', 'canopy', [[0, 1.4, 1], [0.6, 1.2, 0.8], [0.6, 1.2, 0], [0, 1.4, -0.2]], false, true, true);
  addPanel('wing_l', 'static_part', [[0.35, 0.78, 0.5], [2, 0.78, 0.1], [2, 0.78, -0.75], [0.35, 0.78, -0.65]], true, false, false);
  addPanel('flap_l', 'flap_l', [[0.5, 0.78, -0.68], [1.8, 0.78, -0.78], [1.8, 0.78, -1.18], [0.5, 0.78, -1.08]], true, false, true);
  addPanel('door_fl', 'door_fl', [[0.72, 0.72, 0.65], [0.72, 1.18, 0.65], [0.72, 1.18, -0.1], [0.72, 0.72, -0.1]], true, false, true);
  return { vertices, panels, draftVertexIds: [], openEdges: [], activeOpenEdgeIdx: 0, nextVertexId };
};

const report = { matrix: [], tail: null, trace: null, export: null, edges: null, errors, downloads };
try {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Build', exact: true }).waitFor({ timeout: 30000 });

  if (phases.has('matrix')) {
    for (const craft of archetypes) {
      await page.getByRole('button', { name: 'Build', exact: true }).click();
      await enterTestPad(craft);
      await setPropulsionEnabled(false);
      await resetGround();
      const settled = await waitSettled();
      assertGrounded(settled, craft.wheels);
      assert.ok(settled.propellers.length > 0);
      assert.ok(settled.propellers.every((propeller) => propeller.attachmentError < 0.025),
        `thruster mount mismatch: ${JSON.stringify(settled.propellers)}`);
      if (craft.id === 'helicopter') {
        assert.ok(typeof settled.rotorMastError === 'number' && settled.rotorMastError < 0.03,
          `mast/hub gap ${settled.rotorMastError}`);
      }
      assert.ok(settled.plumes.every((plume) => plume.exitError < 0.02),
        `plume does not start at nozzle exit: ${JSON.stringify(settled.plumes)}`);

      if (settled.joints.some((joint) => joint.angle !== null)) {
        await page.getByRole('button', { name: /Canopy\/Flaps/ }).click();
        await page.waitForTimeout(1200);
        const opened = await snapshot();
        assert.ok(opened.joints.every((joint) => joint.hingeError < 0.04),
          `open articulated pivot drift: ${JSON.stringify(opened.joints)}`);
        assert.ok(opened.joints.some((joint) => joint.angle !== null && Math.abs(joint.angle) > 0.05),
          'articulated surfaces did not move');
        await page.getByRole('button', { name: /Canopy\/Flaps/ }).click();
        await page.waitForTimeout(700);
      }

      const drop = await measureDrop();
      assertGrounded(drop.finalState, craft.wheels);
      assert.ok(drop.maxCompression > Math.max(...settled.wheels.map((wheel) => wheel.compression)) + 0.005,
        `drop did not exercise suspension: ${drop.maxCompression}`);

      const startY = drop.finalState.position.y;
      await setPropulsionEnabled(true);
      await page.keyboard.down('Space');
      try {
        await page.waitForFunction((y) => {
          const s = window.__khrFlightTest?.snapshot();
          return s && s.position.y > y + 0.65 && s.velocity.y > 0.05;
        }, startY, { timeout: 25000 });
      } finally {
        await page.keyboard.up('Space');
      }
      const takeoff = await snapshot();
      assert.ok(takeoff.propellers.some((propeller) => propeller.finalThrottle > 0 || propeller.thrustImpulseMagnitude > 0));
      assert.equal(takeoff.plumes.length, settled.propellers.filter((propeller) => !propeller.spinVisual).length,
        'powered nozzle telemetry is incomplete');
      assert.ok(takeoff.plumes.every((plume) => plume.exitError < 0.02),
        `powered plume does not start at nozzle exit: ${JSON.stringify(takeoff.plumes)}`);

      await page.keyboard.down('Space');
      await page.keyboard.down('Shift');
      const performance = await measureRender(2500);
      await page.keyboard.up('Shift');
      await page.keyboard.up('Space');
      const active = await snapshot();
      assert.ok(performance.samples >= 10, `insufficient frame samples: ${JSON.stringify(performance)}`);
      assert.ok(performance.drawCalls.max > 0 && Number.isFinite(performance.frameMs.p95));
      if (active.plumes.length > 0) assert.ok(active.activeSparks > 0, 'boosted nozzles emitted no live sparks');
      await page.screenshot({ path: new URL(`${craft.id}-acceptance.png`, artifacts).pathname, fullPage: true });
      report.matrix.push({ id: craft.id, settled, drop, takeoff, performance, activeSparks: active.activeSparks });
      console.log(`PASS matrix ${craft.id}: clearance=${settled.chassisClearance.toFixed(3)}m, drop=${drop.maxCompression.toFixed(3)}m, drawCalls=${performance.drawCalls.max}, p95=${performance.frameMs.p95.toFixed(1)}ms`);
    }
  }

  if (phases.has('tail')) {
    await page.getByRole('button', { name: 'Build', exact: true }).click();
    await enterTestPad(archetypes[0]);
    await setPropulsionEnabled(false);
    await resetGround();
    await waitSettled();
    await setPropulsionEnabled(true);
    await page.waitForTimeout(500);
    const spinBefore = await snapshot();
    await page.waitForTimeout(400);
    const spinRunning = await snapshot();
    assert.ok(Math.abs(spinRunning.tailRotor.spinAngle - spinBefore.tailRotor.spinAngle) > 0.01, 'tail rotor was not visibly spinning');
    await page.getByRole('button', { name: /Shoot Tail Rotor/ }).click();
    const disabled = await snapshot();
    assert.equal(disabled.tailRotor.enable, false);
    assert.equal(disabled.tailRotor.thrustImpulseMagnitude, 0);
    assert.equal(disabled.tailRotor.torqueImpulseMagnitude, 0);
    assert.equal(disabled.tailRotor.finalThrottle, 0);
    await page.waitForTimeout(2200);
    const stoppedA = await snapshot();
    await page.waitForTimeout(400);
    const stoppedB = await snapshot();
    assert.ok(Math.abs(stoppedB.tailRotor.spinAngle - stoppedA.tailRotor.spinAngle) < 0.002,
      `disabled tail rotor kept spinning: ${stoppedA.tailRotor.spinAngle} -> ${stoppedB.tailRotor.spinAngle}`);
    await page.keyboard.down('Space');
    await page.waitForTimeout(1400);
    await page.keyboard.up('Space');
    const yaw = await snapshot();
    assert.ok(yaw.tailRotor.thrustImpulseMagnitude === 0 && yaw.tailRotor.finalThrottle === 0);
    assert.ok(yaw.propellers.find((propeller) => propeller.name === 'main_rotor').thrustImpulseMagnitude > 0);
    assert.ok(Math.abs(yaw.angularVelocity.y) > 0.01, `tail failure produced no yaw response: ${yaw.angularVelocity.y}`);
    report.tail = { spinBefore, spinRunning, disabled, stoppedA, stoppedB, yaw };
    console.log('PASS tail-rotor physical disablement and visual stop');
  }

  if (phases.has('trace')) {
    await page.getByRole('button', { name: 'Build', exact: true }).click();
    await page.evaluate((state) => window.__khrFlightGarageTest.loadTraceState(state), tracedFixture());
    await page.waitForFunction(() => window.__khrFlightTest?.snapshot()?.rootName === 'KHR_traced_shell', undefined, { timeout: 30000 });
    await resetGround();
    const traced = await waitSettled();
    assertGrounded(traced, 4);
    assert.ok(traced.propellers.every((propeller) => propeller.name.startsWith('traced_jet_')));
    assert.ok(traced.joints.some((joint) => joint.name === 'flap_l') && traced.joints.some((joint) => joint.name === 'door_fr'));
    report.trace = traced;
    console.log('PASS traced fixture compiled, exported, reloaded, and settled in Rapier');
  }

  if (phases.has('export')) {
    await page.getByRole('button', { name: 'Build', exact: true }).click();
    await selectArchetype(archetypes[2]);
    const beforeDownloads = downloads.length;
    await page.evaluate(() => window.__khrFlightGarageTest.failNextExport());
    await page.getByRole('button', { name: '.glb', exact: true }).click();
    await page.getByRole('button', { name: /Export rejected:/ }).waitFor({ timeout: 15000 });
    await page.waitForTimeout(400);
    assert.equal(downloads.length, beforeDownloads, 'invalid export was downloaded');
    report.export = { status: await page.getByRole('button', { name: /Export rejected:/ }).innerText(), downloadsBlocked: true };
    console.log('PASS invalid export rejected without download');
  }

  if (phases.has('edges')) {
    await page.getByRole('button', { name: 'Build', exact: true }).click();
    await selectArchetype(archetypes[4]);
    const plain = await measureRender();
    await page.getByRole('button', { name: 'Crease', exact: true }).click();
    const perMesh = await measureRender();
    await page.evaluate(() => window.__khrFlightGarageTest.setBulkEdges(true));
    const bulk = await measureRender();
    assert.ok(perMesh.drawCalls.max > plain.drawCalls.max, 'per-mesh crease overlay had no rendering cost');
    assert.ok(bulk.drawCalls.max < perMesh.drawCalls.max, 'bulk edges did not reduce draw calls');
    await page.screenshot({ path: new URL('bulk-crease-acceptance.png', artifacts).pathname, fullPage: true });
    report.edges = { plain, perMesh, bulk };
    console.log(`PASS measured crease implementations: per-mesh=${perMesh.drawCalls.max}, bulk=${bulk.drawCalls.max} draw calls`);
  }

  assert.deepEqual(errors, []);
  await writeFile(new URL('flight-acceptance.json', artifacts), JSON.stringify(report, null, 2));
  console.log('All requested flight browser acceptance phases passed.');
} catch (error) {
  console.error('Browser errors:', errors);
  console.error('Last physical state:', await snapshot().catch(() => null));
  console.error('Page text:', await page.locator('body').innerText().catch(() => ''));
  await page.screenshot({ path: new URL('flight-acceptance-debug.png', artifacts).pathname, fullPage: true }).catch(() => {});
  await writeFile(new URL('flight-acceptance-failure.json', artifacts), JSON.stringify(report, null, 2)).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
