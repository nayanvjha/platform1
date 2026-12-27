import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { CanonicalSlug } from '../discovery';
import {
  ProfessionalExtras,
  ProfessionalExtrasSelf,
  ProfessionalPhotoChecks,
  SetProfessionalLogo,
  SetQualifications,
  SetRates,
  SetWaitingPhoto,
  WaitingPhotoKind,
} from '../professional-extras';
import { ProfessionalPage, ProfessionalPreviewFacts } from '../profile-page';
import { RegistrationState, SetAreas, SetPreferences } from '../professionals';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** Logo, qualifications and typical prices (TATVA-DOCS/51, 08; D-PM-06 to D-PM-09). */
export function registerProfessionalExtras(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const self = registry.register('ProfessionalExtrasSelf', ProfessionalExtrasSelf);
  const extras = registry.register('ProfessionalExtras', ProfessionalExtras);

  const checks = registry.register('ProfessionalPhotoChecks', ProfessionalPhotoChecks);

  const tags = ['Professionals'];
  const security = [{ session: [] }];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });
  const common = {
    401: error('Not signed in, or the session expired'),
    403: error('ROLE_REQUIRED, ACCOUNT_SUSPENDED or DELETION_PENDING'),
    404: error('NOT_FOUND: no professional profile yet (not_started)'),
    429: error('Rate limited (L-29)'),
  };
  const write = { ...common, 400: error('VALIDATION_FAILED') };

  registry.registerPath({
    method: 'get',
    path: '/professionals/me/extras',
    operationId: 'getMyProfessionalExtras',
    summary: 'My logo, qualifications and typical prices, and the price bases my trades allow',
    tags,
    security,
    responses: { 200: ok('OK', self), ...common },
  });
  registry.registerPath({
    method: 'put',
    path: '/professionals/me/logo',
    operationId: 'setMyProfessionalLogo',
    summary: 'Set or remove my logo: my own approved image, not the one used as the profile image',
    tags,
    security,
    request: { body: json(SetProfessionalLogo) },
    responses: {
      200: ok('Saved', self),
      ...write,
      422: error('FILE_NOT_READY: not scanned or not approved yet'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/professionals/me/photo-checks',
    operationId: 'getMyPhotoChecks',
    summary: 'My pictures that Tatva is still checking',
    tags,
    security,
    responses: { 200: ok('OK', checks), ...common },
  });
  registry.registerPath({
    method: 'put',
    path: '/professionals/me/photo-checks/{kind}',
    operationId: 'setMyWaitingPhoto',
    summary: 'Use this picture as my profile photo or logo as soon as it is approved, or forget it',
    tags,
    security,
    request: { params: z.object({ kind: WaitingPhotoKind }), body: json(SetWaitingPhoto) },
    responses: {
      200: ok('Saved, or already in place', checks),
      ...write,
      422: error('FILE_NOT_READY: blocked, or refused by Tatva'),
    },
  });
  registry.registerPath({
    method: 'put',
    path: '/professionals/me/qualifications',
    operationId: 'setMyQualifications',
    summary: 'Replace my qualifications. Changing the words of a checked one removes the check',
    tags,
    security,
    request: { body: json(SetQualifications) },
    responses: { 200: ok('Saved', self), ...write },
  });
  registry.registerPath({
    method: 'put',
    path: '/professionals/me/rates',
    operationId: 'setMyRates',
    summary: 'Replace my typical prices; each basis must suit a trade I hold',
    tags,
    security,
    request: { body: json(SetRates) },
    responses: { 200: ok('Saved', self), ...write },
  });
  registry.registerPath({
    method: 'get',
    path: '/professionals/{slug}/extras',
    operationId: 'getPublicProfessionalExtras',
    summary:
      'Logo, qualifications and typical prices of a verified professional; the same 404 as the profile',
    tags: ['Discovery'],
    security: [{}, { session: [] }],
    request: { params: z.object({ slug: z.string() }) },
    responses: {
      200: ok('The public extras', extras),
      301: {
        description: 'A previous slug: Location is the current one (SEO-001)',
        headers: {
          ...requestIdHeader,
          Location: { schema: { type: 'string' }, description: 'Current path' },
        },
        ...json(CanonicalSlug),
      },
      404: error('Not available'),
      429: error('Rate limited (L-14)'),
    },
  });

  // HZ-07: the profile page v2 facts (404 while features.mvx_profile_v2 is off).
  const page = registry.register('ProfessionalPage', ProfessionalPage);
  registry.registerPath({
    method: 'get',
    path: '/professionals/{slug}/page',
    operationId: 'getPublicProfessionalPage',
    summary:
      'Self-declared budget bands, languages, styles and service areas of a verified professional; the same 404 as the profile',
    tags: ['Discovery'],
    security: [{}, { session: [] }],
    request: { params: z.object({ slug: z.string() }) },
    responses: {
      200: ok('The profile page facts', page),
      301: {
        description: 'A previous slug: Location is the current one (SEO-001)',
        headers: {
          ...requestIdHeader,
          Location: { schema: { type: 'string' }, description: 'Current path' },
        },
        ...json(CanonicalSlug),
      },
      404: error('Not available, or the switch is off'),
      429: error('Rate limited (L-14)'),
    },
  });

  // HZ-02 FR-4: the same facts for the owner's own preview, listed or not.
  const previewFacts = registry.register('ProfessionalPreviewFacts', ProfessionalPreviewFacts);
  registry.registerPath({
    method: 'get',
    path: '/professionals/me/preview/facts',
    operationId: 'getMyPreviewFacts',
    summary: "What the caller's own profile page shows beside the profile, for Preview as client",
    tags: ['Discovery'],
    security: [{ session: [] }],
    responses: {
      200: ok('The page facts, prices, credentials and claims', previewFacts),
      401: error('Unauthenticated'),
      404: error('No profile yet, or the switch is off'),
      429: error('Rate limited'),
    },
  });

  // HZ-01: registration v2 (404 while features.mvx_pro_registration_v2 is off).
  const registration = registry.register('ProfessionalRegistrationState', RegistrationState);
  const regWrite = {
    ...write,
    404: error('NOT_FOUND: registration v2 is off, or no professional profile yet'),
    429: error('Rate limited (L-PRO-REG, 30 writes a minute per member)'),
  };
  registry.registerPath({
    method: 'get',
    path: '/professionals/me/registration',
    operationId: 'getMyProfessionalRegistration',
    summary: 'My registration draft, the next step and what is still missing',
    tags,
    security,
    responses: { 200: ok('OK', registration), ...common },
  });
  registry.registerPath({
    method: 'put',
    path: '/professionals/me/areas',
    operationId: 'setMyServiceAreas',
    summary: 'Where I work: localities or pincodes (up to 30), travel limit, remote consultation',
    tags,
    security,
    request: { body: json(SetAreas) },
    responses: {
      200: ok('Saved', registration),
      ...regWrite,
      422: error('CATEGORY_INACTIVE: a locality is not active'),
    },
  });
  registry.registerPath({
    method: 'put',
    path: '/professionals/me/preferences',
    operationId: 'setMyWorkPreferences',
    summary: 'Budget bands, working languages and up to five styles',
    tags,
    security,
    request: { body: json(SetPreferences) },
    responses: { 200: ok('Saved', registration), ...regWrite },
  });
}
