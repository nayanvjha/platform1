import type { CaptureKind, CaptureMethod, MeasurementState } from '@tatva/contracts';

/** Design parity P2.10 (106 to 111): the words of site capture. Plain, short, no em dashes. */
export const CAPTURE = {
  title: 'Rooms',
  heading: 'Rooms',
  count: (n: number) => String(n),
  rule: 'Sizes come only from what you measure. Photos never set a size.',
  photos: (n: number) => `${n} photo${n === 1 ? '' : 's'}`,
  noSize: 'No size yet',
  addRoom: 'Add a room',
  viewOnly: 'View only.',
  sharedBy: (name: string) => `Shared by ${name}`,
  sharedByOwner: 'Shared by the owner',
  loading: 'Opening the rooms',
  loadingRoom: 'Opening the room',
  loadFailed: 'The rooms could not be opened. Check your connection and try again.',
  roomFailed: 'The room could not be opened. Check your connection and try again.',
  notAvailable: 'Site capture is not available for this plan.',
  noRooms: 'This plan has no rooms yet. Add one to start.',
  tryAgain: 'Try again',
  offline: 'You are offline. Try again when you have signal.',
  // 108
  roomLine: (name: string, n: number) => `${name}, ${n} photo${n === 1 ? '' : 's'}`,
  photosHeading: 'Photos',
  takeOrAdd: 'Take or add photos',
  takePhoto: 'Take a photo',
  choosePhoto: 'Choose from your photos',
  photoDenied: 'Tatva cannot use the camera or your photos. Allow it in Settings.',
  photoLimit: 'This room has the most photos it can hold.',
  sizesHeading: 'Sizes',
  by: (name: string | null, day: string) => `by ${name ?? 'a former member'}, ${day}`,
  add: 'Add',
  addMeasurement: 'Add a measurement',
  measurementLimit: 'This room has the most measurements it can hold.',
  notes: 'Notes',
  saveNote: 'Save note',
  noteSaved: 'Note saved.',
  noteFailed: 'The note was not saved. Try again.',
  noNote: 'No notes yet.',
  // 110
  slow: 'Slow connection.',
  slowRest: 'Still uploading.',
  added: 'Added',
  // 109
  sheetTitle: 'Add a measurement',
  measurement: 'Measurement',
  example: 'for example 3 200 mm',
  name: 'Name',
  namePlaceholder: 'for example North wall',
  onSite: 'I measured this in the room',
  note: 'Note',
  showsAs: 'This will show as',
  save: 'Save measurement',
  saving: 'Saving',
  needValue: 'Type the size in millimetres, from 1 to 100 000.',
  needLabel: 'Give this measurement a name.',
  saveFailed: 'The measurement was not saved. Try again.',
  blocked: 'Some words cannot be saved. Change the text and try again.',
} as const;

export const KIND_LABEL: Record<CaptureKind, string> = {
  length: 'Length',
  width: 'Width',
  height: 'Height',
  wall: 'Wall',
  opening: 'Opening',
  other: 'Other',
};

export const METHOD_LABEL: Record<CaptureMethod, string> = {
  tape: 'Tape',
  laser: 'Laser meter',
  assumed: 'My best guess',
};

/** The reference's chip words for the three states (D-TB-03). */
export const STATE_CHIP: Record<MeasurementState, string> = {
  site_verified: 'Site verified',
  calibrated: 'Calibrated',
  estimated: 'Estimated',
};
