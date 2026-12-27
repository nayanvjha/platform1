import { AsyncLocalStorage } from 'node:async_hooks';
import type { FirmScope } from '@tatva/db';

/** Per-request context: the correlation id travels into logs, errors and audit rows. */
export interface RequestContext {
  requestId: string;
  /**
   * TB-3 (D-TB-31): the extra message kinds this client says it can draw (`x-tatva-message-kinds`).
   * Absent means none: a `brief` message is then read as a plain text line.
   */
  messageKinds?: readonly string[];
  /**
   * TB-8 (D-TB-56): the design scene schema versions this client can read
   * (`x-tatva-scene-versions`). Absent means version 1 only: installed apps parse v1 strictly.
   */
  sceneVersions?: readonly number[];
  /**
   * 104 V1 (option 1): the extra job-row fields this client can read (`x-tatva-job-fields`).
   * Absent means none: an installed build parses a job row with `.strict()`, so sending it a key
   * it does not know fails the whole read rather than being ignored.
   */
  jobFields?: readonly string[];
  /**
   * R-05-snag: the newer response shapes this client understands (`x-tatva-client-features`).
   * Absent means none: an installed build that predates a shape change still parses its answers.
   */
  clientFeatures?: readonly string[];
  /** The app read again by itself (`x-tatva-background-read`): nothing the person did. */
  backgroundRead?: boolean;
  /** Whom this request's database work is for. Set once a firm is named, never by a client. */
  firm?: FirmScope;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function currentFirmScope(): FirmScope | undefined {
  return storage.getStore()?.firm;
}

export function setCurrentFirmScope(scope: FirmScope): void {
  const store = storage.getStore();
  if (store) store.firm = scope;
}

export function currentRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}

/** True only when this request's client listed `kind` in `x-tatva-message-kinds` (D-TB-31). */
export function clientDrawsKind(kind: string): boolean {
  return storage.getStore()?.messageKinds?.includes(kind) === true;
}

/** The job-row fields this request's client named, for tests and for `clientReadsJobField`. */
export function currentJobFields(): readonly string[] | undefined {
  return storage.getStore()?.jobFields;
}

/** True only when this request's client listed `field` in `x-tatva-job-fields` (104 V1). */
export function clientReadsJobField(field: string): boolean {
  return storage.getStore()?.jobFields?.includes(field) === true;
}

/** True only when this request's client listed 2 in `x-tatva-scene-versions` (D-TB-56). */
export function clientAcceptsSceneV2(): boolean {
  return storage.getStore()?.sceneVersions?.includes(2) === true;
}

/** True when the app, not the person, asked: analytics must not count it. */
export function isBackgroundRead(): boolean {
  return storage.getStore()?.backgroundRead === true;
}

/** False for app 0.4.0 as it was installed: it sends no `x-tatva-client-features` at all. */
export function clientNamesFeatures(): boolean {
  return (storage.getStore()?.clientFeatures?.length ?? 0) > 0;
}

/** True only when this request's client listed `feature` in `x-tatva-client-features`. */
export function clientHasFeature(feature: string): boolean {
  return storage.getStore()?.clientFeatures?.includes(feature) === true;
}
