/**
 * Room to real: the fake answers of the three Claude steps (local and test only), read from the
 * lines code writes, so they always name real targets and finishes.
 */
export function fakeRoomDirection(userText: string): Record<string, unknown> {
  const materials = [
    ...userText.matchAll(/^- (\S+) = .+?: recorded none; choose from ([a-z0-9-]+) \(/gm),
  ].map((m) => ({ target: m[1]!, material_id: m[2]!, why: 'Easy to live with.' }));
  return {
    title: 'Calm and natural',
    summary: 'Plain finishes that sit well with what you chose.',
    light: 'daylight',
    light_why: 'The room reads clearly by day.',
    materials,
    concerns: [],
    camera_id: null,
    camera_why: '',
  };
}

export function fakeRoomLook(userText: string): Record<string, unknown> {
  const list = /^Parts in this view: (.+)\.$/m.exec(userText)?.[1] ?? '';
  return {
    same_camera: true,
    walls_same: true,
    walls_note: '',
    parts: [...list.matchAll(/(?:^|; )(\S+) = /g)].map((m) => ({
      id: m[1]!,
      state: 'in_place',
      note: '',
    })),
    extras: [],
    materials_wrong: [],
  };
}

export function fakeRoomChange(userText: string): Record<string, unknown> {
  const said = (/<<<([\s\S]*)>>>/.exec(userText)?.[1] ?? '').toLowerCase();
  const sofa = /(\S+) is "[^"]*sofa[^"]*"/i.exec(userText)?.[1];
  if (said.includes('evening'))
    return {
      steps: [{ do: 'light', light: 'evening' }],
      reply: 'Here it is in the evening.',
      unclear: false,
    };
  if (said.includes('beige') && sofa)
    return {
      steps: [{ do: 'material', target: sofa, material_id: 'linen-beige' }],
      reply: 'The sofa is now beige.',
      unclear: false,
    };
  return { steps: [], reply: 'Which piece do you mean?', unclear: true };
}
