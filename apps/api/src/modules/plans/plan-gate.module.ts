import { Module } from '@nestjs/common';
import { PlanGateService } from './plan-gate.service';

/** PS-05: the gate alone, so the approvals module need not pull in the whole plans module. */
@Module({ providers: [PlanGateService], exports: [PlanGateService] })
export class PlanGateModule {}
