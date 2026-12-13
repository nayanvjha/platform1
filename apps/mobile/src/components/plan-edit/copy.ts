import { localised } from '@/lib/i18n';

/**
 * Design parity P4.1 (066 to 068): the words of plan editing on the phone, the drawings list and
 * the estimate views. Sizes are never written here; they come from the plan in the person's units.
 * No rupee text: estimate ranges come only from the published rate card (`viewBands`).
 */
export const PLAN_EDIT = localised({
  en: {
    // Entry points in the hub's Rooms view
    editPlan: 'Edit plan',
    drawings: 'Drawings',
    // The editor (the plan, with select, handles and step buttons)
    title: 'Edit plan',
    planLine: (title: string, version: number) => `${title}, version ${version}`,
    howTo:
      'Tap a room or a wall to select it. Then drag a handle, or use the step buttons. Nothing is saved until you choose Save.',
    loading: 'Opening the plan',
    loadFailed: 'The plan could not be opened. Try again.',
    tooNew: 'This plan was made with a newer version of Tatva. Update the app to edit it.',
    notAvailable: 'This plan is not shared with you.',
    readOnly: 'You can view this plan but not edit it. Ask the owner to make you an editor.',
    tryAgain: 'Try again',
    offline: 'You are offline. Connect to save your changes.',
    step: 'Step',
    stepChoice: (text: string) => `Step ${text}`,
    nothingSelected: 'Nothing selected. Tap a room or a wall on the plan.',
    roomSelected: (name: string) => `${name} selected`,
    wallSelected: (length: string) => `Wall selected, ${length} long`,
    roomLocked: 'This room is kept as it is (locked), so it shows no handles.',
    wallLocked: 'This wall is locked, so it shows no handle.',
    finishesLocked: 'The rooms layer is locked, so finishes cannot change.',
    move: 'Move',
    moveUp: 'Up',
    moveDown: 'Down',
    moveLeft: 'Left',
    moveRight: 'Right',
    moveA11y: (dir: string, step: string) => `Move ${dir.toLowerCase()} by ${step}`,
    sides: 'Sides',
    sideLine: (index: number, facing: string, length: string) =>
      `Side ${index}, facing ${facing}, ${length}`,
    grow: 'Grow',
    shrink: 'Shrink',
    growA11y: (index: number, step: string) => `Grow side ${index} by ${step}`,
    shrinkA11y: (index: number, step: string) => `Shrink side ${index} by ${step}`,
    allSides: 'All sides',
    growAll: 'Grow all',
    shrinkAll: 'Shrink all',
    notClosed: 'Close this room with walls on a laptop or tablet to stretch its sides.',
    selectWall: 'Select this wall',
    wallOut: 'Move out',
    wallIn: 'Move in',
    wallA11y: (dir: string, step: string) => `${dir} by ${step}`,
    finishes: 'Finishes',
    undo: 'Undo',
    redo: 'Redo',
    save: 'Save',
    saving: 'Saving',
    discard: 'Discard changes',
    discardTitle: 'Discard your changes?',
    discardBody: 'The plan goes back to the last saved version.',
    keepEditing: 'Keep editing',
    unsaved: (n: number) => (n === 1 ? '1 change not saved yet' : `${n} changes not saved yet`),
    saved: (version: number) => `Saved as version ${version}.`,
    conflict:
      'Someone saved this plan while you were editing. Your changes were not saved. The newest version is open now.',
    keptLock: 'That change breaks something the plan keeps (a lock). Nothing was saved.',
    limit: 'This plan has reached its version limit. Nothing was saved.',
    archived: 'This project is archived, so the plan cannot change.',
    failed: 'Your changes could not be saved. Try again.',
    // Handles and drags
    handleRoom: (name: string) => `Move handle for ${name}`,
    handleSide: (index: number) => `Stretch handle for side ${index}`,
    handleWall: 'Move handle for the wall',
    handleHint: 'Drag to change it. The step buttons below do the same.',
    dragRoom: (x: string, y: string) => `Move ${x} across, ${y} down`,
    dragSide: (grow: boolean, by: string) => `${grow ? 'Grow' : 'Shrink'} by ${by}`,
    dragWall: (by: string) => `Move the wall ${by}`,
    // Finishes sheet (066)
    finishesTitle: (room: string) => `Finishes, ${room}`,
    floor: 'Floor',
    wall: 'Walls',
    current: 'Now',
    applyRoom: 'Apply to this room',
    applyAll: (n: number) => (n === 1 ? 'Apply to the 1 room' : `Apply to all ${n} rooms`),
    pickFinish: 'Choose a finish first.',
    demoSwatch: 'Swatch colours are demo colours, not products or prices.',
    finishApplied: 'Finish changed. Save to keep it.',
    // Furniture and Replace (066, P2.13; behind plan_app_furniture)
    furnitureHeading: 'Furniture in this room',
    noPieces: 'No furniture in this room yet.',
    replace: 'Replace',
    replaceA11y: (label: string) => `Replace ${label}`,
    pieceLocked: 'Locked, so it cannot be replaced.',
    pieceSize: (w: string, d: string) => `W ${w} by D ${d}`,
    replaceTitle: (label: string) => `Replace ${label}`,
    searchLibrary: 'Search library',
    searchPlaceholder: 'Search',
    fitsHere: 'Fits here',
    noOptions: 'Nothing else of this kind to offer.',
    noFitting: 'Nothing of this kind fits here. Switch off Fits here to see every piece.',
    catalogueFailed: 'Real products could not be loaded. Generic pieces are shown.',
    pickPiece: 'Choose a piece first.',
    checkFit: 'Check fit',
    fitsLine: (room: string) => `It fits in ${room}, near where the old piece stands.`,
    replaceApply: 'Apply to this room',
    replaced: (label: string) => `Replaced with ${label}. Save to keep it.`,
    sizeNoteGeneric: 'Tatva standard size, estimate',
    sizeNoteMaker: 'Size confirmed by the maker',
    // Drawings (067)
    drawingsTitle: 'Drawings',
    issues: 'Issues',
    noIssues: "No drawings issued yet. The plan's owner issues them.",
    noIssuesOwner: 'No drawings issued yet. Issue the first set below.',
    // Issuing from the phone (P2.13, the web's `DrawingIssues` words where they exist)
    issueAction: 'Issue drawings',
    issueTitle: 'Issue drawings',
    issueHint: (version: number) =>
      `Issues saved version ${version} as the next revision. An issued drawing never changes.`,
    issueSavedOnAction: 'Nothing is issued until you choose Issue drawings.',
    purposeLabel: 'Purpose',
    issueNoteLabel: 'Note on the sheets',
    issuing: 'Issuing',
    issuedLine: (letter: string) => `Revision ${letter} issued. Its drawing is being prepared.`,
    issueFailed: 'The drawings could not be issued. Try again.',
    issueConstruction: 'Drawings are issued for construction only after a professional review.',
    issueArchived: 'This project is archived. Restore it to issue drawings.',
    offlineTryAgain: 'You are offline. Connect and try again.',
    drawAgain: 'Draw again',
    drawAgainFailed: 'It could not be drawn again. Try again.',
    drawingsFailed: 'The drawings could not be loaded. Try again.',
    outOfDate: 'Out of date',
    outOfDateLine: (issued: number, current: number) =>
      `The newest issue is from plan version ${issued}. The plan is now version ${current}.`,
    revision: (letter: string) => `Revision ${letter}`,
    issueLine: (purpose: string, version: number, day: string) =>
      `${purpose}, plan version ${version}, ${day}`,
    supersededBy: (letter: string) => `Superseded by ${letter}`,
    approval: {
      none: 'Awaiting approval',
      approved: 'Approved',
      rejected: 'Changes asked for',
      withdrawn: 'Approval withdrawn',
    },
    render: {
      queued: 'Being prepared',
      preparing: 'Being prepared',
      ready: 'Ready',
      failed: 'Could not be made',
    },
    details: 'Details',
    madeFrom: 'Made from',
    madeFromLine: (version: number, day: string, by: string) =>
      `Plan version ${version}, ${day}, by ${by}`,
    revisionLabel: 'Revision',
    checksLabel: 'Checks when issued',
    checksLine: (errors: number, warnings: number) =>
      `${errors} ${errors === 1 ? 'problem' : 'problems'}, ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}`,
    paperLabel: 'Paper',
    noteLabel: 'Note',
    openIssued: (pages: number) =>
      `Open the drawing set (${pages} ${pages === 1 ? 'page' : 'pages'})`,
    openStamped: (pages: number) =>
      `Open the approved set (${pages} ${pages === 1 ? 'page' : 'pages'})`,
    filesNotReady: 'The files are not ready yet. Check back in a minute.',
    openFailed: 'The file could not be opened. Try again.',
    // Estimate views (068)
    byTrade: 'By trade',
    byRoom: 'By room',
    byMaterial: 'By material',
    quantities: 'Quantities',
    quantitiesLine: 'Worked out from this plan. They change when the plan changes.',
    sourcePlan: 'Source: Plan',
    roomNotMeasured: 'This room is not closed yet, so it has no quantities.',
    noLines: 'Nothing counted for this room yet.',
    materialEmpty: 'No closed rooms to measure yet.',
    notMeasured: 'Not measured',
    fromRooms: (n: number) => (n === 1 ? 'From 1 room' : `From ${n} rooms`),
  },
});

/**
 * Design parity P4.2 (065): the words of the orbit 3D view, in the viewer and in the editor. The
 * editor's step buttons, finishes and Save keep their own words (`PLAN_EDIT`): the 3D view only
 * picks the room they act on.
 */
export const PLAN_3D = localised({
  en: {
    view2d: '2D',
    view3d: '3D',
    viewChoice: 'View',
    howTo:
      'Drag to turn and tilt. Pinch to zoom, drag with two fingers to move. Tap a floor to select that room.',
    howToEdit:
      'Drag to turn and tilt. Pinch to zoom, drag with two fingers to move. Tap a floor to select that room, then use the step buttons below.',
    a11y: (name: string, room: string | null) =>
      `3D view of ${name}${room ? `, ${room} selected` : ''}. The room list has every room in words.`,
    simpler: 'Simpler view',
    fuller: 'Full view',
    simplerOn: 'Simpler view: walls as outlines, so it stays smooth on this phone.',
    resetView: 'Reset view',
  },
});
