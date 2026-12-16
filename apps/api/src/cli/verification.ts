import { createDb } from '@tatva/db';
import {
  reinstateVerification,
  revokeVerification,
  type VerificationCliResult,
} from '../modules/verification/standing';

export { reinstateVerification, revokeVerification, type VerificationCliResult };

/**
 * Revoke and reinstate verification by command line. The console does the same on a professional's
 * record (`/professionals/{id}`); both call `modules/verification/standing.ts`.
 *   verification:cli revoke --professional <id or slug> --by <staff email>
 *     --reason-code <moderation_reason_code> --reason "<at least 10 characters>"
 *   verification:cli reinstate --professional <id or slug> --by <staff email> --reason "<text>"
 */
function args(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2)
    if (argv[i]?.startsWith('--') && argv[i + 1] !== undefined)
      out[argv[i]!.slice(2)] = argv[i + 1]!;
  return out;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const a = args(rest);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const handle = createDb({ url, max: 1, applicationName: 'tatva-cli' });
  try {
    const result: VerificationCliResult =
      command === 'revoke'
        ? await revokeVerification(handle, {
            professional: a.professional ?? '',
            by: a.by ?? '',
            reasonCode: a['reason-code'] ?? '',
            reason: a.reason ?? '',
          })
        : command === 'reinstate'
          ? await reinstateVerification(handle, {
              professional: a.professional ?? '',
              by: a.by ?? '',
              reason: a.reason ?? '',
            })
          : {
              ok: false,
              code: 'INVALID_STATE',
              message: 'usage: verification:cli revoke|reinstate --professional ... (see source)',
            };
    process.stdout.write(`${result.message}\n`);
    if (!result.ok) process.exitCode = 1;
  } finally {
    await handle.close();
  }
}

if (require.main === module) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
