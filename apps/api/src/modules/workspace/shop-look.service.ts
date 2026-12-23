import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConceptShopItem, ShopPreferences } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { DB } from '../../infra/infra.module';

/** AI-09: what Shop the look keeps: the products a member was shown, and their notify choice. */
@Injectable()
export class ShopLookService {
  private readonly log = new Logger(ShopLookService.name);

  constructor(@Inject(DB) private readonly db: DbHandle) {}

  /**
   * One row per concept and product (ids and reasons only), so the owner and the relevance review
   * can see what was suggested. A failed write never hides the products.
   */
  async logShown(
    projectId: string,
    outputId: string,
    items: readonly ConceptShopItem[],
  ): Promise<void> {
    const rows = items.flatMap((i) =>
      i.products.map((p) => ({
        product_id: p.product.id,
        category: i.category,
        reasons: p.reasons,
      })),
    );
    if (rows.length === 0) return;
    try {
      await this.db.sql`
        INSERT INTO concept_shop_views (output_id, product_id, project_id, category, reasons)
        SELECT ${outputId}, r.product_id, ${projectId}, r.category,
               ARRAY(SELECT jsonb_array_elements_text(r.reasons))
          FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
            AS r(product_id uuid, category text, reasons jsonb)
        ON CONFLICT (output_id, product_id)
        DO UPDATE SET last_shown_at = now(), reasons = EXCLUDED.reasons`;
    } catch (e) {
      this.log.warn(`shop the look not logged: ${e instanceof Error ? e.name : 'error'}`);
    }
  }

  async preferences(userId: string): Promise<ShopPreferences> {
    const [r] = await this.db.sql<{ notify: boolean }[]>`
      SELECT notify_when_listed AS notify FROM shop_preferences WHERE user_id = ${userId}`;
    return { notify_when_listed: r?.notify ?? false };
  }

  async savePreferences(userId: string, p: ShopPreferences): Promise<ShopPreferences> {
    await this.db.sql`
      INSERT INTO shop_preferences (user_id, notify_when_listed)
      VALUES (${userId}, ${p.notify_when_listed})
      ON CONFLICT (user_id)
      DO UPDATE SET notify_when_listed = EXCLUDED.notify_when_listed, updated_at = now()`;
    return p;
  }
}
