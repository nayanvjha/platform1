import { Module } from '@nestjs/common';
import { HomeProjectsModule } from '../home-projects/home-projects.module';
import { OnboardingHomeownerController } from './onboarding-homeowner.controller';
import { OnboardingHomeownerService } from './onboarding-homeowner.service';

/** UX-05. Apart from `MeModule`, which sign-in imports: home projects would close a loop. */
@Module({
  imports: [HomeProjectsModule],
  controllers: [OnboardingHomeownerController],
  providers: [OnboardingHomeownerService],
})
export class OnboardingHomeownerModule {}
