import { z } from 'zod';

/**
 * How a firm counts fittings, in place of Tatva's own assumption. Hinges by door height come
 * first. A firm's rule changes the count and is named wherever the count is shown; a rule under the
 * published guide is still used, with a warning.
 */
export const HingeStep = z
  .object({
    /** Doors up to this height, that height included. Null on the last step: every taller door. */
    up_to_mm: z.number().int().min(300).max(3_000).nullable(),
    hinges: z.number().int().min(2).max(10),
  })
  .strict();
export type HingeStep = z.infer<typeof HingeStep>;

export const CountingRules = z
  .object({
    /** Whose rule it is, as a person should read it. */
    name: z.string().trim().min(1).max(80),
    hinges: z.array(HingeStep).min(1).max(8),
  })
  .strict()
  .superRefine((r, ctx) => {
    r.hinges.forEach((s, i) => {
      const say = (message: string) =>
        ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: ['hinges', i] });
      const before = r.hinges[i - 1];
      if ((s.up_to_mm === null) !== (i === r.hinges.length - 1))
        say('The last step, and only that one, is for every taller door.');
      if (before?.up_to_mm && s.up_to_mm !== null && s.up_to_mm <= before.up_to_mm)
        say('Each step must reach higher than the one before it.');
      if (before && s.hinges < before.hinges) say('A taller door cannot have fewer hinges.');
    });
  });
export type CountingRules = z.infer<typeof CountingRules>;
