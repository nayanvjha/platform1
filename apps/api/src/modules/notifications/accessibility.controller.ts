import { Body, Controller, Get, Put } from '@nestjs/common';
import { AccessibilityPrefs } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { AccessibilityService } from './accessibility.service';

/**
 * SMC-29 accessibility settings (S-26), beside `/me/notification-preferences` and with the same
 * guards: a suspended member still reads their settings but cannot change them. The web account page
 * uses both, so the member's web cookie works here too (its writes pass the CSRF check).
 */
@WebSession()
@Controller('me/accessibility-preferences')
export class AccessibilityController {
  constructor(private readonly prefs: AccessibilityService) {}

  @Get()
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  get(@CurrentUser() actor: UserActor): Promise<AccessibilityPrefs> {
    return this.prefs.get(actor.userId);
  }

  @Put()
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'any' })
  put(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(AccessibilityPrefs)) body: AccessibilityPrefs,
  ): Promise<AccessibilityPrefs> {
    return this.prefs.put(actor.userId, body);
  }
}
