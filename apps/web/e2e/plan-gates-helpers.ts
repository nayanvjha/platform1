import { type Page, type Route } from '@playwright/test';
import type { PlanScene } from '@tatva/contracts';

/**
 * PS-02, PS-04 and PS-05 in a real browser: an account plan opened from its address, the account API
 * answered in the browser (page.route; no server, no SMS). The three switches are on only in the stub
 * run `PLAN_GATES_E2E=on`:
 *   PLAN_STUDIO_E2E=on PLAN_GATES_E2E=on pnpm --filter @tatva/web exec playwright test --project=plan-gates
 */
export const BASE = 'http://localhost:3000';
export const PLAN = '44444444-4444-4444-8444-444444444444';
const USER = '22222222-2222-4222-8222-222222222222';
export const NOW = '2026-12-23T10:00:00.000Z';

export interface AccountPlan {
  scene: PlanScene;
  version: number;
}
type Answer = { status: number; body: unknown } | null;

export async function openAccountPlan(
  page: Page,
  scene: PlanScene,
  /** Answers for the calls a spec is about; null leaves the call to the defaults. */
  answer: (method: string, path: string, s: AccountPlan, body: unknown) => Answer = () => null,
): Promise<AccountPlan> {
  const s: AccountPlan = { scene, version: 1 };
  const send = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const detail = () => ({
    id: PLAN,
    title: 'Home',
    current_version: s.version,
    status: 'user_edited',
    errors: 0,
    warnings: 0,
    updated_at: NOW,
    project_id: null,
    scene: s.scene,
    findings: [],
    ladder: [],
  });
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');
    const method = req.method();
    const own = answer(method, path, s, method === 'POST' ? req.postDataJSON() : null);
    if (own) return send(route, own.status, own.body);
    if (path === '/auth/web/status') return send(route, 200, { enabled: true });
    if (path === '/me')
      return send(route, 200, {
        id: USER,
        name: null,
        phone_last2: '10',
        email: null,
        email_verified: false,
        email_pending: false,
        locale: 'en-IN',
        roles: ['homeowner'],
        active_role: 'homeowner',
        status: 'active',
        push_quiet_hours: false,
        contact_warning_seen: false,
        consent: { required: false, reason: null, notice_ids: [] },
        onboarding: {
          name_done: true,
          role_done: true,
          homeowner_done: true,
          professional_step: null,
          professional_done: null,
        },
        suspension: null,
        deletion: null,
        professional: null,
        created_at: NOW,
      });
    if (path === `/plans/${PLAN}/locks`) return send(route, 200, { items: [] });
    if (path === `/plans/${PLAN}/issues`) return send(route, 200, { items: [] });
    if (path === `/plans/${PLAN}` && method === 'PUT') {
      s.scene = (req.postDataJSON() as { scene: PlanScene }).scene;
      s.version += 1;
      return send(route, 200, detail());
    }
    if (path === `/plans/${PLAN}`) return send(route, 200, detail());
    return route.fallback();
  });
  // The first-sign-in "move your designs" question was already answered on this browser.
  await page.addInitScript((user) => {
    localStorage.setItem('tatva.plans.move-asked.v1', JSON.stringify([user]));
  }, USER);
  await page.goto(`${BASE}/studio/plan?plan=${PLAN}`, { waitUntil: 'load' });
  await page.locator('svg[role="application"]').waitFor();
  return s;
}

/** A plan point (mm) as a place on the screen. */
export const at = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) => {
      const svg = document.querySelector('svg[role="application"]') as SVGSVGElement;
      const m = svg.getScreenCTM()!;
      return { x: m.a * px! + m.c * py! + m.e, y: m.b * px! + m.d * py! + m.f };
    },
    [x, y],
  );
