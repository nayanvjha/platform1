import { BEDROOM_LOOKS, LOOK_PICTURE_LABEL, type BedroomLookId } from '@tatva/contracts';
import type { Version } from '../room-view/types';
import { Button } from '@tatva/ui-web/ui/Button';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { hasLook } from './room-model';
import styles from './looks.module.css';

/**
 * Looks to choose from, as pictures of other bedrooms. Choosing one only asks for it: the
 * change sheet shows it on the measured room, with its price, before anything happens. The pictures
 * are files of this website, so without them the names and the words still stand.
 */
export function Looks({
  version,
  busy,
  onChoose,
}: {
  version: Pick<Version, 'scene' | 'options'>;
  busy: boolean;
  onChoose: (look: BedroomLookId) => void;
}) {
  return (
    <div className={styles.looks}>
      <p>
        These are other bedrooms. Choose a look to see its colours on your own room. Your walls and
        furniture stay where they are.
      </p>
      {BEDROOM_LOOKS.map((l) => (
        <section key={l.id} aria-labelledby={`look-${l.id}`}>
          <div className={styles.head}>
            <div>
              <h2 id={`look-${l.id}`}>{l.name}</h2>
              <p>{l.words}</p>
            </div>
            {hasLook(version, l) ? (
              <p className={styles.has}>In your room now</p>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                aria-describedby={`look-${l.id}`}
                onClick={() => onChoose(l.id)}
              >
                See it in my room
              </Button>
            )}
          </div>
          {/* It scrolls sideways on a phone, so the keyboard must reach it. */}
          <div
            className={styles.strip}
            role="group"
            aria-label={`Pictures: ${l.name}`}
            tabIndex={0}
          >
            {l.pictures.map((x) => (
              <figure key={x.file}>
                {/* The button above does the same for the keyboard and a screen reader. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/room-looks/${x.file}.webp`}
                  alt={x.alt}
                  width={900}
                  height={600}
                  loading="lazy"
                  onClick={busy || hasLook(version, l) ? undefined : () => onChoose(l.id)}
                />
                <figcaption>
                  <HonestyLabel kind="ai_concept" line={LOOK_PICTURE_LABEL} />
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
