// chromium for the test suites: every page starts as a returning visitor's, so the first-visit tour
// does not cover what is being tested. { firstVisit: true } keeps it.
import { chromium as real, devices } from 'playwright';
export { devices };
const seen = () => { try { localStorage.setItem('veditor.tour.seen', 'test'); } catch { /* opaque origin */ } };
export const chromium = {
  async launch(options) {
    const browser = await real.launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async ({ firstVisit, ...o } = {}) => { const c = await newContext(o); if (!firstVisit) await c.addInitScript(seen); return c; };
    browser.newPage = async (o) => { const c = await browser.newContext(o); const p = await c.newPage(); p.once('close', () => void c.close().catch(() => {})); return p; };
    return browser;
  },
  async launchPersistentContext(dir, options) { const c = await real.launchPersistentContext(dir, options); await c.addInitScript(seen); return c; },
};
