// Exercise real frame generation and contact classification without production test controls.
export async function startSimulation(page) {
  await page.waitForFunction(() => !!window.__flockDebug.motion.controller?.panel);
  await page.evaluate(() => window.__flockDebug.motion.activate(false));
}
export async function setGloves(page, settings) {
  await page.evaluate(settings => window.__flockDebug.motion.controller.panel.synthetic.set(settings), settings);
}
export async function contactPulse(page, duration = 100) {
  await page.evaluate(async duration => {
    const contact = window.__flockDebug.contact;
    contact.simulateContact(true);
    await new Promise(resolve => setTimeout(resolve, duration));
    contact.simulateContact(false);
  }, duration);
}
