import { router } from 'expo-router';
import { useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { featureOn, useFeatures } from '@/lib/features';
import { JOURNEY_SIGN_IN } from '@/lib/journey-links';
import { SPINE_COPY, spineApi, spineOn } from '@/lib/project-spine';
import { signInFlow } from '@/lib/sign-in-flow';
import { JOURNEY_BOARD } from '../boards/journey-copy';
import { useToast } from '../Overlays';
import { useNewProject } from '../projects/NewProjectSheet';

/**
 * SMC-26 "Use in project" for an idea. A photo joins a project on one of its boards, so this opens
 * the existing save sheet with the member's project already chosen (when there is only one) and
 * saves nothing by itself. With no project yet, one is started first and the sheet follows.
 * `can` is false while the links, the project record or boards are off: the row is not shown.
 */
export function useIdeaToProject(returnTo: string, save: (project: { id: string | null }) => void) {
  const features = useFeatures();
  const { state } = useAuth();
  const toast = useToast();
  const busy = useRef(false);
  const start = useNewProject(
    (project) => {
      save({ id: project.id });
      return Promise.resolve(false);
    },
    { title: JOURNEY_BOARD.startProject },
  );
  const open = async () => {
    if (state.kind !== 'signed_in') {
      signInFlow.startGated(JOURNEY_SIGN_IN, returnTo);
      router.push('/sign-in');
      return;
    }
    if (busy.current) return;
    busy.current = true;
    try {
      const mine = (await spineApi.projects()).data.filter(
        (p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor'),
      );
      if (mine.length > 0) save({ id: mine.length === 1 ? mine[0]!.id : null });
      else if (featureOn(features, 'plan_generation')) start.open();
      else toast(SPINE_COPY.noProjectToSave);
    } catch {
      toast(JOURNEY_BOARD.didNotOpen);
    } finally {
      busy.current = false;
    }
  };
  return {
    can: featureOn(features, 'smc_journey') && spineOn(features),
    open: () => void open(),
    sheet: start.sheet,
  };
}
