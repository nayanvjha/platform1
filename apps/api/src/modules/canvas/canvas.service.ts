import { Injectable } from '@nestjs/common';
import type { CanvasFeedList, CanvasFeedQuery } from '@tatva/contracts';
import type { Actor } from '../../common/access/access.guard';
import { ApiError } from '../../common/errors/api-error';
import { IdeasService } from '../ideas/ideas.service';
import { StudioService } from '../studio/studio.service';
import { PersonalFeedService } from './personal-feed.service';

/**
 * The one Canvas feed (Track C Part 2; D-TC-01, D-TC-09 to D-TC-11). The Ideas feed page runs
 * unchanged (same order, page size and cursor keys as `GET /ideas`, in its own cursor scope); then
 * one lookup turns each photo that has a published design into that design, in place, so no photo
 * appears twice. 404 unless both `features.canvas` and `features.studio` are on.
 */
@Injectable()
export class CanvasService {
  constructor(
    private readonly ideas: IdeasService,
    private readonly studio: StudioService,
    private readonly personal: PersonalFeedService,
  ) {}

  async feed(actor: Actor | undefined, query: CanvasFeedQuery): Promise<CanvasFeedList> {
    if (!(await this.studio.status()).enabled) throw new ApiError('NOT_FOUND');
    const { studio_category: studioCategory, personalise: _personalise, ...ideasQuery } = query;
    if (studioCategory) await this.studio.assertCategory(studioCategory, 'studio_category');
    // PT-02: the member's own order when it applies (null otherwise); the default page is untouched.
    const page =
      (await this.personal.page(actor, query)) ??
      (await this.ideas.feedPage(actor, ideasQuery, {
        scope: 'canvas',
        studioCategory: studioCategory ?? null,
      }));
    const items = await this.studio.withDesigns(page.rows);
    // PT-03: one source read for the page, the ideas and the designs' own photos alike.
    const ideas = await this.ideas.withSource(
      items.map((i) => (i.kind === 'design' ? i.design.idea : this.ideas.toIdea(i.row))),
    );
    return {
      data: items.map((i, n) =>
        i.kind === 'design'
          ? { kind: 'design', design: { ...i.design, idea: ideas[n]! } }
          : { kind: 'idea', idea: ideas[n]! },
      ),
      next_cursor: page.next,
      meta: page.meta,
    };
  }
}
