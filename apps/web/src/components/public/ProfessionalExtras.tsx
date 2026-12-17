import type { ProfessionalExtras as Extras, ProfessionalProfile } from '@tatva/contracts';
import { priceText, qualificationDetail } from '@/lib/professional-extras';
import { EXTRAS, firstName } from './copy';
import styles from './professional-extras.module.css';
import shared from './public.module.css';

/**
 * What a professional added about themselves (D-PM-06 to D-PM-09), under Services as on the phone:
 * the logo, qualifications with who vouches for each, and their own typical prices. Nothing is
 * drawn when there is nothing, or when the read failed (`extras` null).
 */
export function ProfessionalExtras({
  extras,
  profile,
}: {
  extras: Extras | null;
  profile: Pick<ProfessionalProfile, 'display_name' | 'business_name'>;
}) {
  if (!extras) return null;
  const { logo, qualifications, rates } = extras;
  const facts = qualifications.length > 0 || rates.length > 0;
  if (!logo && !facts) return null;
  const first = firstName(profile.display_name);
  return (
    <section className={shared.section} aria-labelledby="extras-title">
      <div className={styles.head}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed link from the payload, as the cover
          <img
            className={styles.logo}
            src={logo.url}
            alt={logo.alt}
            width={logo.width ?? undefined}
            height={logo.height ?? undefined}
            loading="lazy"
          />
        ) : null}
        <h2 id="extras-title" className="t-title-2">
          {facts ? EXTRAS.more(first) : (profile.business_name ?? profile.display_name)}
        </h2>
      </div>
      {qualifications.length > 0 ? (
        <div className={styles.group}>
          <h3 className="t-title-3">{EXTRAS.qualifications}</h3>
          <ul className={styles.items}>
            {qualifications.map((q, i) => (
              <li key={i} className={styles.item}>
                <p className={shared.checkTitle}>{q.title}</p>
                <p className="t-small t-secondary">{qualificationDetail(q)}</p>
                <p className={`t-caption ${shared.tertiary}`}>
                  {q.checked ? EXTRAS.checked : EXTRAS.stated(first)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {rates.length > 0 ? (
        <div className={styles.group}>
          <h3 className="t-title-3">{EXTRAS.prices}</h3>
          <p className="t-small t-secondary">{EXTRAS.pricesNote(first)}</p>
          <ul className={styles.items}>
            {rates.map((r, i) => (
              <li key={i} className={styles.item}>
                <p className={shared.num}>{priceText(r)}</p>
                {r.note ? <p className="t-small t-secondary">{r.note}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
