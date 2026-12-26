import { describe, expect, it } from 'vitest';
import {
  editor3dOn,
  phone3dOn,
  pictureFromViewOn,
  proRegistrationWebOn,
  storedFlagOn,
  webEnv,
  webFlagOn,
} from './web-features';

describe('web feature switches (EC-003, D-EC-01)', () => {
  it('unset takes the registry default: on in local and staging, off in production', () => {
    expect(webFlagOn('plan_generation', { APP_ENV: 'local' })).toBe(true);
    expect(webFlagOn('plan_generation', { APP_ENV: 'staging' })).toBe(true);
    expect(webFlagOn('plan_generation', { APP_ENV: 'production' })).toBe(false);
    expect(webFlagOn('plan_generation', {})).toBe(false);
    expect(webFlagOn('plan_generator_v2', { APP_ENV: 'staging' })).toBe(true);
  });

  it('the variable overrides per environment, and v2 needs Plan Studio', () => {
    expect(webFlagOn('plan_generation', { APP_ENV: 'production', PLAN_STUDIO: 'on' })).toBe(true);
    expect(webFlagOn('plan_generation', { APP_ENV: 'staging', PLAN_STUDIO: 'off' })).toBe(false);
    expect(
      webFlagOn('plan_generator_v2', {
        APP_ENV: 'staging',
        PLAN_STUDIO: 'off',
        PLAN_GENERATOR_V2: 'on',
      }),
    ).toBe(false);
  });

  it('AHS-P05.1: the web 3D editor is off by default everywhere and needs Plan Studio', () => {
    for (const APP_ENV of ['local', 'staging', 'production', 'test', undefined])
      expect(webFlagOn('editor_3d', { APP_ENV, PLAN_STUDIO: 'on' })).toBe(false);
    expect(webFlagOn('editor_3d', { APP_ENV: 'staging', EDITOR_3D: 'on' })).toBe(true);
    expect(webFlagOn('editor_3d', { APP_ENV: 'production', EDITOR_3D: 'on' })).toBe(false);
    expect(
      webFlagOn('editor_3d', { APP_ENV: 'production', PLAN_STUDIO: 'on', EDITOR_3D: 'on' }),
    ).toBe(true);
    expect(
      webFlagOn('editor_3d', { APP_ENV: 'staging', PLAN_STUDIO: 'off', EDITOR_3D: 'on' }),
    ).toBe(false);
  });

  it('reads unknown environments as production', () => {
    expect(webEnv('development')).toBe('local');
    expect(webEnv('preview')).toBe('production');
    expect(webEnv(undefined)).toBe('production');
  });
});

describe('storedFlagOn (QA-09 AC-3)', () => {
  const prod = { APP_ENV: 'production', PLAN_STUDIO: 'on' };
  it('follows the switch staff set, over an `on` or an unset variable', () => {
    expect(storedFlagOn('plan_modules', 'on', prod)).toBe(true);
    expect(storedFlagOn('plan_modules', 'off', { ...prod, PLAN_MODULES: 'on' })).toBe(false);
    expect(storedFlagOn('spatial_index', 'not_set_up', { APP_ENV: 'staging' })).toBe(false);
  });
  it('the variable `off` on this server wins', () => {
    expect(storedFlagOn('plan_modules', 'on', { ...prod, PLAN_MODULES: 'off' })).toBe(false);
    expect(storedFlagOn('plan_generation', 'on', { ...prod, PLAN_STUDIO: 'off' })).toBe(false);
  });
  it('an unreadable API, and the test servers, use the variables alone', () => {
    expect(storedFlagOn('plan_modules', null, prod)).toBe(false);
    expect(storedFlagOn('plan_modules', undefined, { ...prod, PLAN_MODULES: 'on' })).toBe(true);
    expect(storedFlagOn('plan_modules', 'off', { APP_ENV: 'test', PLAN_MODULES: 'on' })).toBe(true);
  });
});

// AHS-P05.2: the stored `editor_3d` switch decides without a web redeploy; EDITOR_3D overrides.
describe('editor3dOn precedence (AHS-P05.2)', () => {
  const prod = { APP_ENV: 'production', PLAN_STUDIO: 'on' };
  it('follows the API state when EDITOR_3D is unset', () => {
    expect(editor3dOn('on', prod)).toBe(true);
    expect(editor3dOn('off', prod)).toBe(false);
    expect(editor3dOn('not_set_up', prod)).toBe(false);
  });
  it('reads an unreadable API as off', () => {
    expect(editor3dOn(null, prod)).toBe(false);
    expect(editor3dOn(undefined, { APP_ENV: 'staging' })).toBe(false);
  });
  it('lets EDITOR_3D on or off on this server win over the stored switch', () => {
    expect(editor3dOn('off', { ...prod, EDITOR_3D: 'on' })).toBe(true);
    expect(editor3dOn('on', { ...prod, EDITOR_3D: 'off' })).toBe(false);
    expect(editor3dOn('on', { ...prod, EDITOR_3D: 'maybe' })).toBe(true);
  });
  it('always needs Plan Studio on this server', () => {
    expect(editor3dOn('on', { APP_ENV: 'production' })).toBe(false);
    expect(editor3dOn('on', { APP_ENV: 'staging', PLAN_STUDIO: 'off', EDITOR_3D: 'on' })).toBe(
      false,
    );
    expect(editor3dOn('on', { APP_ENV: 'staging' })).toBe(true);
  });
});

describe('phone3dOn precedence (AHS-P08.2)', () => {
  const prod = { APP_ENV: 'production', PLAN_STUDIO: 'on' };
  it('is off by default: unreadable API, stored off, or Plan Studio off', () => {
    expect(phone3dOn(null, prod)).toBe(false);
    expect(phone3dOn('off', prod)).toBe(false);
    expect(phone3dOn('not_set_up', prod)).toBe(false);
    expect(phone3dOn('on', { APP_ENV: 'production' })).toBe(false);
    expect(phone3dOn('on', { ...prod, PLAN_STUDIO: 'off', PHONE_3D: 'on' })).toBe(false);
  });
  it('follows the stored switch, and PHONE_3D on this server wins', () => {
    expect(phone3dOn('on', prod)).toBe(true);
    expect(phone3dOn('off', { ...prod, PHONE_3D: 'on' })).toBe(true);
    expect(phone3dOn('on', { ...prod, PHONE_3D: 'off' })).toBe(false);
  });
  it('is not the web editor switch (C9)', () => {
    expect(phone3dOn(null, { ...prod, EDITOR_3D: 'on' })).toBe(false);
  });
});

describe('pictureFromViewOn (AHS-P07.1)', () => {
  const prod = { APP_ENV: 'production', PLAN_STUDIO: 'on' };
  it('is off unless the API says on, and off with Plan Studio off', () => {
    expect(pictureFromViewOn('on', prod)).toBe(true);
    expect(pictureFromViewOn('off', prod)).toBe(false);
    expect(pictureFromViewOn('not_set_up', prod)).toBe(false);
    expect(pictureFromViewOn(null, prod)).toBe(false);
    expect(pictureFromViewOn('on', { APP_ENV: 'production', PLAN_STUDIO: 'off' })).toBe(false);
  });
  it('lets PLAN_PICTURE_FROM_VIEW on or off on this server win', () => {
    expect(pictureFromViewOn('off', { ...prod, PLAN_PICTURE_FROM_VIEW: 'on' })).toBe(true);
    expect(pictureFromViewOn('on', { ...prod, PLAN_PICTURE_FROM_VIEW: 'off' })).toBe(false);
  });
});

describe('HZ-01 web registration switch', () => {
  const signIn = { WEB_MEMBER_SIGNIN: 'on' };
  it('is on only when the API says on and web sign-in is on', () => {
    expect(proRegistrationWebOn('on', signIn)).toBe(true);
    expect(proRegistrationWebOn('off', signIn)).toBe(false);
    expect(proRegistrationWebOn(null, signIn)).toBe(false);
    expect(proRegistrationWebOn('on', {})).toBe(false);
  });
  it('the server variable overrides the API, and web sign-in still has to be on', () => {
    expect(proRegistrationWebOn('on', { ...signIn, PRO_REGISTRATION_WEB: 'off' })).toBe(false);
    expect(proRegistrationWebOn(null, { ...signIn, PRO_REGISTRATION_WEB: 'on' })).toBe(true);
    expect(proRegistrationWebOn('on', { PRO_REGISTRATION_WEB: 'on' })).toBe(false);
  });
});
