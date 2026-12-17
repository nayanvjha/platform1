import './instrument';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.factory';
import { EnvError, loadEnv, productionTestSignInExpired } from './config/env';

async function bootstrap(): Promise<void> {
  // Validate before anything connects, so a bad environment never half-starts.
  const env = loadEnv();
  if (
    env.APP_ENV === 'production' &&
    productionTestSignInExpired(env.OTP_TEST_PRODUCTION_UNTIL, Date.now())
  ) {
    process.stderr.write(
      'OTP_TEST_PRODUCTION_UNTIL has passed: production test sign-in is off. Remove OTP_TEST_NUMBERS, OTP_TEST_CODE and OTP_TEST_PRODUCTION_UNTIL.\n',
    );
  }
  if (env.STAFF_TWO_STEP_OFF) {
    process.stderr.write(
      'STAFF_TWO_STEP_OFF is set: staff without an authenticator sign in with the password alone. Testing only; remove it before real documents arrive.\n',
    );
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(), {
    bodyParser: false,
    bufferLogs: true,
  });
  configureApp(app);
  // `::` is dual-stack: IPv4 locally and in CI, IPv6 on Railway's private network (D-RW-02).
  await app.listen(env.PORT, '::');
}

bootstrap().catch((err: unknown) => {
  if (err instanceof EnvError) {
    process.stderr.write(`${err.message}\n`);
  } else {
    process.stderr.write(
      `API failed to start: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`,
    );
  }
  process.exit(1);
});
