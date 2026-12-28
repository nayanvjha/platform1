import {
  AiCapability,
  type AiModelResult,
  type AiModelsSetting,
  type AiRoute,
  type AiRoutesSetting,
} from '@tatva/contracts';

const share = (r: AiModelResult) => r.passed / r.tried;

/**
 * The models that may do a task, in the order to try them: the cheapest that reached the task's mark
 * in our own test, then each one that did better than the one before it, for when the first fails.
 * Only results of the set the mark names are compared. Empty when no model has passed: the caller then
 * uses the route in `ai.routes`.
 */
export function rankModels(
  task: string,
  models: AiModelsSetting | undefined,
  runs: (r: AiModelResult) => boolean = () => true,
): AiModelResult[] {
  const mark = models?.marks[task];
  if (!models || !mark) return [];
  const newest = new Map<string, AiModelResult>();
  for (const r of models.results) {
    if (r.task !== task || r.set !== mark.set) continue;
    const key = [r.provider, r.model_id, r.region, r.size].join('|');
    if (r.on >= (newest.get(key)?.on ?? '')) newest.set(key, r);
  }
  const passed = [...newest.values()]
    .filter((r) => runs(r) && r.passed > 0 && r.tried >= mark.tried && share(r) >= mark.share)
    // The cost of one good answer, not of one call.
    .sort((a, b) => a.cost_paise / share(a) - b.cost_paise / share(b) || share(b) - share(a));
  const order: AiModelResult[] = [];
  for (const r of passed) if (!order.length || share(r) > share(order.at(-1)!)) order.push(r);
  return order;
}

/**
 * The routes with the tested model first wherever a task has a mark and a model that reached it. The
 * route as it was set stays behind it, for when the tested one cannot run.
 */
export function testedRoutes(
  routes: AiRoutesSetting,
  models: AiModelsSetting | undefined,
): AiRoutesSetting {
  const out = { ...routes };
  for (const task of Object.keys(models?.marks ?? {})) {
    const cap = AiCapability.safeParse(task);
    const [first, ...rest] = rankModels(task, models);
    if (!cap.success || !first) continue;
    const was = routes[cap.data];
    const next = [
      ...rest,
      ...(was ? [{ provider: was.primary, model_id: was.model_id }] : []),
      ...(was?.fallback
        ? [{ provider: was.fallback, model_id: was.fallback_model_id ?? was.model_id }]
        : []),
    ].find((m) => m.provider !== first.provider);
    const route: AiRoute = {
      primary: first.provider,
      model_id: first.model_id,
      region: first.region,
      ...(next ? { fallback: next.provider, fallback_model_id: next.model_id } : {}),
    };
    out[cap.data] = route;
  }
  return out;
}
