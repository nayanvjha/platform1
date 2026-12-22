import { describe, expect, it, vi } from 'vitest';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ResolveProjectService, toResolved } from './resolve-project.service';

const ID = '00000000-0000-4000-8000-000000000001';
const HOME = '00000000-0000-4000-8000-000000000002';
const actor = { userId: '00000000-0000-4000-8000-000000000003' } as UserActor;

const service = (on: boolean, rows: unknown[] = []) => {
  const execute = vi.fn().mockResolvedValue(rows);
  const isOn = vi.fn().mockResolvedValue(on);
  return {
    execute,
    svc: new ResolveProjectService({ db: { execute } } as never, { isOn } as never),
  };
};

describe('resolve a project id (UX-07)', () => {
  it('gives each kind its web path', () => {
    expect(toResolved(ID, { kind: 'project' }).href_hint).toBe(`/projects/${ID}`);
    expect(toResolved(ID, { kind: 'job', project_id: HOME }).href_hint).toBe(
      `/projects/${HOME}/jobs/${ID}`,
    );
    expect(toResolved(ID, { kind: 'portfolio_work', slug: 'asha-interiors' }).href_hint).toBe(
      `/professionals/asha-interiors/work/${ID}`,
    );
  });

  it('gives no path for a job whose Project the member cannot view', () => {
    expect(toResolved(ID, { kind: 'job', project_id: null })).toEqual({
      kind: 'job',
      id: ID,
      project_id: null,
      href_hint: null,
    });
  });

  it('reads nothing while the switch is off', async () => {
    const { svc, execute } = service(false);
    await expect(svc.resolve(actor, ID)).rejects.toMatchObject({ code: 'FEATURE_OFF' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('answers not found for an id that is nothing to this member', async () => {
    const { svc, execute } = service(true, []);
    await expect(svc.resolve(actor, ID)).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
