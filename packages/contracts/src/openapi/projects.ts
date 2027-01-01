import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  LibraryQuery,
  LibrarySearch,
  LibrarySearchQuery,
  ProjectAsset,
  ProjectAssetCreate,
  HomeProjectFromBoards,
  HomeProjectFromBoardsResult,
  ProjectSavedNotes,
  ProjectAssetList,
  ProjectAssetListQuery,
  ProjectAssetPatch,
  ProjectCoverResult,
  ProjectImageQuery,
  ProjectMember,
  ProjectMemberInvite,
  ProjectMemberList,
  ProjectMemberPatch,
  SaveToProjectRequest,
  SaveToProjectResult,
  SpineProjectList,
} from '../project-spine';
import { ProjectCardList } from '../next-step';
import { HomeProjectJobList } from '../project-record';
import { Approval, ApprovalCreate, ApprovalList } from '../approvals';
import { ApprovalInbox } from '../approval-inbox';
import { MeHomeMore } from '../home';
import {
  OnboardingHomeownerRequest,
  OnboardingHomeownerResult,
  OnboardingHomeownerState,
} from '../onboarding-homeowner';
import { HomeProjectActivity, HomeProjectActivityQuery } from '../home-project-activity';
import { ProjectBrain } from '../project-brain';
import { ProjectContext, ProjectContextQuery } from '../project-context';
import { ProjectProgress } from '../project-progress';
import { ResolvedProject } from '../project-words';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * G-10 project spine (API_PLAN section 3): assets, members, invitations, the member's projects and
 * the library. Everything answers 404 FEATURE_OFF while `features.project_spine` is off, and 404
 * PROJECT_NOT_FOUND for a project the caller cannot use (never 403).
 */
export function registerProjects(registry: OpenAPIRegistry, { error, requestIdHeader }: Helpers) {
  const tags = ['Projects'];
  const security = [{ session: [] }];
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    content: { 'application/json': { schema } },
  });
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const asset = registry.register('ProjectAsset', ProjectAsset);
  const assets = registry.register('ProjectAssetList', ProjectAssetList);
  const member = registry.register('ProjectMember', ProjectMember);
  const missing = error('FEATURE_OFF, PROJECT_NOT_FOUND');
  const limited = error('RATE_LIMITED');
  const project = z.object({ id: z.uuid() });
  const projectAsset = z.object({ id: z.uuid(), assetId: z.uuid() });
  const projectMember = z.object({ id: z.uuid(), memberId: z.uuid() });

  registry.registerPath({
    method: 'get',
    path: '/me/projects',
    operationId: 'listMyProjects',
    summary: 'The member’s own projects, the ones they are on, and open invitations (G-10)',
    tags,
    security,
    responses: {
      200: ok('Projects', registry.register('SpineProjectList', SpineProjectList)),
      404: missing,
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/project-cards',
    operationId: 'listMyProjectCards',
    summary: 'The rooms and the one next step of each project the member can view (UX-07)',
    tags,
    security,
    responses: {
      200: ok('Cards', registry.register('ProjectCardList', ProjectCardList)),
      404: missing,
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/library',
    operationId: 'getMyLibrary',
    summary:
      'Every asset across the projects the member can view, by kind, source and Made with Tatva AI (G-10)',
    tags,
    security,
    request: { query: LibraryQuery },
    responses: { 200: ok('Assets', assets), 404: missing, 429: limited },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/library/search',
    operationId: 'searchMyLibrary',
    summary: 'Items by title across the projects the member can view, with the project name (039)',
    tags,
    security,
    request: { query: LibrarySearchQuery },
    responses: {
      200: ok('Items', registry.register('LibrarySearch', LibrarySearch)),
      404: missing,
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/assets',
    operationId: 'listProjectAssets',
    summary: 'A project’s assets (view) (G-10)',
    tags,
    security,
    request: { params: project, query: ProjectAssetListQuery },
    responses: { 200: ok('Assets', assets), 404: missing, 429: limited },
  });
  registry.registerPath({
    method: 'post',
    path: '/home-projects/{id}/assets',
    operationId: 'createProjectAsset',
    summary:
      'Link a thing the caller can read into the project (edit); idempotent; provenance is server-written (G-10)',
    tags,
    security,
    request: { params: project, body: json(ProjectAssetCreate) },
    responses: {
      200: ok('Already in the project', asset),
      201: ok('Added', asset),
      400: error('IDEMPOTENCY_KEY_REQUIRED, VALIDATION_FAILED'),
      404: missing,
      409: error('PROJECT_ARCHIVED, IDEMPOTENCY_IN_PROGRESS'),
      422: error('ASSET_KIND_MISMATCH'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/home-projects/from-boards',
    operationId: 'createHomeProjectFromBoards',
    summary:
      'Link the member’s own boards to a new project, or to one they can edit; nothing is copied; idempotent; behind smc_journey (UX-06)',
    tags,
    security,
    request: { body: json(HomeProjectFromBoards) },
    responses: {
      200: ok(
        'Every board was already in the project',
        registry.register('HomeProjectFromBoardsResult', HomeProjectFromBoardsResult),
      ),
      201: ok(
        'Linked',
        registry.register('HomeProjectFromBoardsResult', HomeProjectFromBoardsResult),
      ),
      400: error('IDEMPOTENCY_KEY_REQUIRED, VALIDATION_FAILED (no board, more than 20, a repeat)'),
      403: error('FORBIDDEN (a board is not the caller’s own live board)'),
      404: missing,
      409: error('PROJECT_ARCHIVED, IDEMPOTENCY_IN_PROGRESS'),
      422: error('DESIGN_LIMIT_REACHED'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'patch',
    path: '/home-projects/{id}/assets/{assetId}',
    operationId: 'updateProjectAsset',
    summary: 'Rename an asset (edit) (G-10)',
    tags,
    security,
    request: { params: projectAsset, body: json(ProjectAssetPatch) },
    responses: {
      200: ok('Asset', asset),
      404: missing,
      409: error('PROJECT_ARCHIVED'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/home-projects/{id}/assets/{assetId}',
    operationId: 'removeProjectAsset',
    summary: 'Remove an asset from the project; what it points at is untouched (edit) (G-10)',
    tags,
    security,
    request: { params: projectAsset },
    responses: {
      204: { description: 'Removed' },
      404: missing,
      409: error('PROJECT_ARCHIVED'),
      429: limited,
    },
  });
  const signed = {
    description: 'A short signed picture link (two minutes); never cached',
    headers: {
      ...requestIdHeader,
      Location: { schema: { type: 'string' as const }, description: 'Signed picture address' },
    },
  };
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/assets/{assetId}/image',
    operationId: 'readProjectAssetImage',
    summary:
      'The picture of an upload, room version or Tatva AI image, for someone on the project (view) (G-10)',
    tags,
    security,
    request: { params: projectAsset, query: ProjectImageQuery },
    responses: { 302: signed, 400: error('VALIDATION_FAILED'), 404: missing, 429: limited },
  });
  registry.registerPath({
    method: 'post',
    path: '/home-projects/{id}/assets/{assetId}/cover',
    operationId: 'setProjectCover',
    summary: 'Make this picture the project cover (owner or editor) (G-10)',
    tags,
    security,
    request: { params: projectAsset },
    responses: {
      200: ok('Cover', registry.register('ProjectCoverResult', ProjectCoverResult)),
      404: missing,
      409: error('PROJECT_ARCHIVED'),
      422: error('ASSET_KIND_MISMATCH'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/cover/image',
    operationId: 'readProjectCoverImage',
    summary: 'The project cover picture, for someone on the project (view) (G-10)',
    tags,
    security,
    request: { params: project, query: ProjectImageQuery },
    responses: { 302: signed, 400: error('VALIDATION_FAILED'), 404: missing, 429: limited },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/approvals',
    operationId: 'listProjectApprovals',
    summary:
      'The project Approvals history, newest first, for its members: subject, version, scope, decision, approver and role, hash (W0.04)',
    tags,
    security,
    request: { params: project },
    responses: {
      200: ok('Approvals', registry.register('ApprovalList', ApprovalList)),
      404: missing,
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/approvals',
    operationId: 'readApprovalInbox',
    summary:
      "Design parity P2.17 (screen 073): one inbox over the existing approval sources, across every job and project of the caller, sides by the active role. Waiting (decisions that are the caller's: sent estimates, submitted milestones), open requests (the same, waiting on the other side) and recorded decisions from the approvals record. A list is null while its source switch is off (features.project_record for waiting and open, features.project_spine for history); both off is 404 NOT_FOUND",
    tags,
    security,
    responses: {
      200: ok('The approvals inbox', registry.register('ApprovalInbox', ApprovalInbox)),
      404: error('NOT_FOUND'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/home/more',
    operationId: 'readMyHomeMore',
    summary:
      'Screens 088 and 016, professional Home: what the professional sent that the client has not answered, projects shared with an enquiry and not read yet, and the other professionals on their home projects (public profiles only, nobody blocked either way). Each block is ok, failed or off on its own',
    tags,
    security,
    responses: {
      200: ok('Blocks', registry.register('MeHomeMore', MeHomeMore)),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/progress',
    operationId: 'readProjectProgress',
    summary:
      'SMC-26: how many designs, boards, canvases, plans, sent estimates and recorded decisions a home project holds, for the five-step journey card, each following the switch and access rule of the list it links to (null: not available to the caller). Counts and two ids only, no price. Any member (view); a stranger gets 404 PROJECT_NOT_FOUND; 404 FEATURE_OFF while features.smc_journey or features.project_spine is off',
    tags,
    security,
    request: { params: project },
    responses: {
      200: ok('Project progress', registry.register('ProjectProgress', ProjectProgress)),
      404: error('FEATURE_OFF, PROJECT_NOT_FOUND'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/saved-notes',
    operationId: 'readProjectSavedNotes',
    summary:
      'UX-06: the caller’s own notes on the saves of their boards linked to this project, newest first, at most 20; read from the boards, never copied; other people’s notes are left out',
    tags,
    security,
    request: { params: project },
    responses: {
      200: ok('Saved notes', registry.register('ProjectSavedNotes', ProjectSavedNotes)),
      404: error('FEATURE_OFF, PROJECT_NOT_FOUND'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/brain',
    operationId: 'readProjectBrain',
    summary:
      'P2.3: the Project Brain, a read-only synthesis computed on read from the requirement list, confirmations, approvals, the current plan, its rooms and finishes, and accepted estimates; every fact carries an evidence label. Any member (view); a stranger gets 404 NOT_FOUND. Approvals and estimates drop out while features.project_spine is off',
    tags,
    security,
    request: { params: project },
    responses: {
      200: ok('Project Brain', registry.register('ProjectBrain', ProjectBrain)),
      404: error('NOT_FOUND'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/onboarding/homeowner',
    operationId: 'readHomeownerOnboarding',
    summary:
      'UX-05: whether to ask this homeowner what they want to do, and the answers kept. 404 while mvx_onboarding_intent is off',
    tags,
    security,
    responses: {
      200: ok(
        'Onboarding state',
        registry.register('OnboardingHomeownerState', OnboardingHomeownerState),
      ),
      403: error('ROLE_NOT_HELD'),
      404: error('NOT_FOUND'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/me/onboarding/homeowner',
    operationId: 'finishHomeownerOnboarding',
    summary:
      'UX-05: keep the intent and answers and make the first project. Sending again keeps one project; a field left out is unchanged, null clears it. 404 while mvx_onboarding_intent is off',
    tags,
    security,
    request: {
      body: {
        required: true,
        content: { 'application/json': { schema: OnboardingHomeownerRequest } },
      },
    },
    responses: {
      200: ok(
        'The project and the screen to open',
        registry.register('OnboardingHomeownerResult', OnboardingHomeownerResult),
      ),
      400: error('VALIDATION_FAILED'),
      403: error('ROLE_NOT_HELD'),
      404: error('NOT_FOUND'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/context',
    operationId: 'readProjectContext',
    summary:
      'INT-01: what the project already knows, for the tools that would otherwise ask again. `for=self` (default): any member (view). `for=tatva_ai`: the owner or an editor, with no names, contact details, address, pincode or ids. Unknown fields must be ignored; an absent field means not known. Carries an ETag; If-None-Match answers 304. A stranger, or a role that may not read that audience, gets 404 NOT_FOUND',
    tags,
    security,
    request: { params: project, query: ProjectContextQuery },
    responses: {
      200: ok('Project context', registry.register('ProjectContext', ProjectContext)),
      304: { description: 'Not changed since the ETag sent in If-None-Match' },
      404: error('NOT_FOUND'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/activity',
    operationId: 'readHomeProjectActivity',
    summary:
      'Screens 023 and 026: what happened on the project, newest first, read from its dated records (plan saves, drawing issues, items, checklist, comments, decisions, people). Any member (view); a stranger gets 404 NOT_FOUND. Comments never carry their text, and one from a person blocked either way is left out. Decisions and items drop out while features.project_spine is off. The cursor is signed and bound to the project and the group',
    tags,
    security,
    request: { params: project, query: HomeProjectActivityQuery },
    responses: {
      200: ok('Activity', registry.register('HomeProjectActivity', HomeProjectActivity)),
      400: error('VALIDATION_FAILED or INVALID_CURSOR'),
      404: error('NOT_FOUND'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/home-projects/{id}/approvals',
    operationId: 'createProjectApproval',
    summary:
      'The owner or the project professional approves or rejects a plan or studio design version in the project (W0.04). AI3-10: a verified professional may name the design scope and the validation records read',
    tags,
    security,
    request: { params: project, body: json(ApprovalCreate) },
    responses: {
      201: ok('Recorded', registry.register('Approval', Approval)),
      400: error(
        'VALIDATION_FAILED (AI3-10: a scope on anything but a design version, by a homeowner, an unknown wording version or record id)',
      ),
      403: error(
        'FORBIDDEN (AI3-10: the professional is not verified, or a structural or construction scope is closed)',
      ),
      404: missing,
      409: error('APPROVAL_CONFLICT, APPROVAL_STALE'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/jobs',
    operationId: 'listHomeProjectJobs',
    summary:
      'The professional jobs linked to the project, for every member (view): title, business name, status, accepted estimate version (W0.03)',
    tags,
    security,
    request: { params: project },
    responses: {
      200: ok('Jobs', registry.register('HomeProjectJobList', HomeProjectJobList)),
      404: missing,
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/resolve/project/{id}',
    operationId: 'resolveProject',
    summary:
      'Which record a project id is for this member: project, job or portfolio work; 404 for anything they may not open (UX-07)',
    tags,
    security,
    request: { params: project },
    responses: {
      200: ok('The kind and its web path', registry.register('ResolvedProject', ResolvedProject)),
      404: missing,
      429: limited,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/home-projects/{id}/members',
    operationId: 'listProjectMembers',
    summary:
      'People on the project (view); only the owner sees pending numbers’ last four digits (G-10)',
    tags,
    security,
    request: { params: project },
    responses: {
      200: ok('Members', registry.register('ProjectMemberList', ProjectMemberList)),
      404: missing,
      429: limited,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/home-projects/{id}/members',
    operationId: 'inviteProjectMember',
    summary: 'Invite a phone number to a role (owner); no SMS is sent (G-10)',
    tags,
    security,
    request: { params: project, body: json(ProjectMemberInvite) },
    responses: {
      201: ok('Invited', member),
      404: missing,
      409: error('PLAN_MEMBER_EXISTS'),
      422: error('MEMBER_LIMIT_REACHED, PLAN_INVITE_OWN_NUMBER'),
      429: limited,
    },
  });
  registry.registerPath({
    method: 'patch',
    path: '/home-projects/{id}/members/{memberId}',
    operationId: 'updateProjectMember',
    summary: 'Change a member’s role (owner) (G-10)',
    tags,
    security,
    request: { params: projectMember, body: json(ProjectMemberPatch) },
    responses: { 200: ok('Member', member), 404: missing, 429: limited },
  });
  registry.registerPath({
    method: 'delete',
    path: '/home-projects/{id}/members/{memberId}',
    operationId: 'removeProjectMember',
    summary: 'The owner removes a member, or a member leaves (G-10)',
    tags,
    security,
    request: { params: projectMember },
    responses: { 204: { description: 'Removed' }, 404: missing, 429: limited },
  });
  for (const answer of ['accept', 'decline'] as const)
    registry.registerPath({
      method: 'post',
      path: `/me/project-invites/{id}/${answer}`,
      operationId: answer === 'accept' ? 'acceptProjectInvite' : 'declineProjectInvite',
      summary: `The invitee ${answer}s their own open invitation (G-10)`,
      tags,
      security,
      request: { params: project },
      responses: { 200: ok('Member', member), 404: missing, 429: limited },
    });
  registry.registerPath({
    method: 'post',
    path: '/collections/items/{id}/save-to-project',
    operationId: 'saveCollectionItemToProject',
    summary: 'Save a design into a project the member can edit; idempotent (G-10)',
    tags: ['Collections', ...tags],
    security,
    request: { params: z.object({ id: z.uuid() }), body: json(SaveToProjectRequest) },
    responses: {
      200: ok('Saved', registry.register('SaveToProjectResult', SaveToProjectResult)),
      400: error('IDEMPOTENCY_KEY_REQUIRED'),
      404: error('FEATURE_OFF, COLLECTION_ITEM_NOT_FOUND, PROJECT_NOT_FOUND'),
      409: error('PROJECT_ARCHIVED'),
      429: limited,
    },
  });
}
