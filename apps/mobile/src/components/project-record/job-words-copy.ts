/**
 * UX-07: the record's words as this member should read them. While `mvx_project_words` is on, the
 * work between a homeowner and a professional is a job (the `*_JOB` sets); off, they are the words
 * the screens have always used.
 */
import { useProjectWords } from '@/lib/project-words';
import { ACTIVITY, ACTIVITY_JOB } from './activity-copy';
import {
  EDITOR,
  EDITOR_JOB,
  ESTIMATE,
  ESTIMATE_JOB,
  HOME_SCREEN,
  HOME_SCREEN_JOB,
  LIST,
  LIST_JOB,
  START,
  START_JOB,
} from './copy';

export function useRecordCopy() {
  const jobs = useProjectWords();
  return {
    jobs,
    ACTIVITY: jobs ? ACTIVITY_JOB : ACTIVITY,
    EDITOR: jobs ? EDITOR_JOB : EDITOR,
    ESTIMATE: jobs ? ESTIMATE_JOB : ESTIMATE,
    HOME_SCREEN: jobs ? HOME_SCREEN_JOB : HOME_SCREEN,
    LIST: jobs ? LIST_JOB : LIST,
    START: jobs ? START_JOB : START,
  };
}
