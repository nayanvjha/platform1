import { HEADER } from '@tatva/contracts';
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { currentJobFields } from '../request-context';
import { requestIdMiddleware } from './request-id';

/**
 * 104 V1 (option 1): `x-tatva-job-fields` is the opt-in that keeps already-installed builds able to
 * read the jobs list at all. It follows `x-tatva-message-kinds` (D-TB-31): absent means none, and
 * the value is bounded and filtered, because it arrives from a client.
 */
const run = (header?: string): readonly string[] | undefined => {
  const req = {
    get: (name: string) => (name === HEADER.jobFields ? header : undefined),
  } as unknown as Request;
  const res = { setHeader: () => undefined } as unknown as Response;
  let seen: readonly string[] | undefined;
  requestIdMiddleware(req, res, (() => {
    seen = currentJobFields();
  }) as NextFunction);
  return seen;
};

describe('x-tatva-job-fields', () => {
  it('is the header name every client shares', () => {
    expect(HEADER.jobFields).toBe('x-tatva-job-fields');
  });

  it('reads the fields a client names', () => {
    expect(run('waiting_count')).toEqual(['waiting_count']);
  });

  it('is empty when the header is absent, which is what older builds send', () => {
    expect(run()).toEqual([]);
    expect(run('')).toEqual([]);
  });

  it('drops anything that is not a plain field name, and caps the list', () => {
    expect(run('waiting_count, WAITING_COUNT ,bad-name,<script>,,')).toEqual([
      'waiting_count',
      'waiting_count',
    ]);
    expect(run(Array.from({ length: 20 }, () => 'a').join(','))).toHaveLength(10);
  });
});
