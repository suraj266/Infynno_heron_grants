import { useId } from 'react';
import styles from './HeronScene.module.css';

/** Where the sun shines on the water. Each is [left, right, height]. */
const GLINTS = [
  [540, 660, 578],
  [566, 634, 604],
  [552, 648, 634],
  [580, 622, 664],
] as const;

/** The rings around the bird's foot, from the inside out. Each is [width, height]. */
const RIPPLES = [
  [46, 9],
  [92, 18],
  [146, 29],
] as const;

/**
 * A heron standing in still water early in the morning, with what the app is for in one line.
 *
 * The whole bird always fits, whatever the shape of the window. The landscape is much wider than
 * the `viewBox`, so that it still fills a wide window, and `.scene` cuts off the rest.
 */
export function HeronScene() {
  const id = useId();
  const [skyId, waterId, heronId] = [`${id}-sky`, `${id}-water`, `${id}-heron`];

  return (
    <div className={styles.scene}>
      <p className={styles.promise}>Funding rounds, from application to payment</p>
      <svg
        className={styles.drawing}
        viewBox="0 0 800 900"
        preserveAspectRatio="xMidYMax meet"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={skyId} x2="0" y2="1">
            <stop className={styles.skyHigh} />
            <stop className={styles.skyLow} offset="1" />
          </linearGradient>
          <linearGradient id={waterId} x2="0" y2="1">
            <stop className={styles.waterFar} />
            <stop className={styles.waterNear} offset="1" />
          </linearGradient>
        </defs>

        <path fill={`url(#${skyId})`} d="M-1600 0h4000v560h-4000Z" />
        <circle className={styles.halo} cx="600" cy="390" r="104" />
        <circle className={styles.sun} cx="600" cy="390" r="64" />
        <path
          className={styles.hillFar}
          d="M-1600 470c140-50 300-60 460-20s360 60 560 20c150-30 490 46 580 0s190-58 300-22c110 34 190 20 290-14 80-26 150-18 210 6 60 24 190 50 320 30s260-70 420-40 300 60 460 20 260-50 400-20V560h-4000Z"
        />
        <path
          className={styles.hillNear}
          d="M-1600 520c150-40 290-40 430-10s280 40 460 10 590 40 710 0 220-30 330 0c130 34 280 26 470-24 95-25 230-20 360 10s270 40 440 14 290-50 440-20 240 30 360 10v52h-4000Z"
        />
        <path fill={`url(#${waterId})`} d="M-1600 552h4000v348h-4000Z" />

        {GLINTS.map(([left, right, y]) => (
          <path key={y} className={styles.glint} d={`M${left} ${y}H${right}`} />
        ))}
        <use
          className={styles.reflection}
          href={`#${heronId}`}
          transform="matrix(1 0 0 -1 0 1500)"
        />
        <g>
          {RIPPLES.map(([rx, ry]) => (
            <ellipse key={rx} className={styles.ripple} cx="382" cy="750" rx={rx} ry={ry} />
          ))}
        </g>

        <g id={heronId}>
          <path className={styles.legs} d="M376 562 382 750M412 562l36 62-40 58" />
          <path
            className={styles.neck}
            d="M262 262c34-6 66 10 66 46 0 40-34 58-34 98 0 26 22 44 52 58l-30 46c-50-22-72-62-70-104 2-46 36-66 36-98 0-14-10-22-24-22Z"
          />
          <path
            className={styles.body}
            d="M280 452c10-36 54-48 100-32 72 26 126 84 166 176-74-2-132-8-176-22-68-22-106-66-90-122Z"
          />
          <path
            className={styles.wing}
            d="M340 446c66-6 142 54 206 150-74-8-140-28-176-60-26-24-42-58-30-90Z"
          />
          <path
            className={styles.neck}
            d="M302 262c-22-18-58-16-76 2-8 8-10 16-8 22 26 10 58 10 84 0Z"
          />
          <path className={styles.bill} d="M224 264 104 292l118-4c6-8 6-16 2-24Z" />
          <path
            className={styles.wing}
            d="M250 262c26-16 58-10 80 6 24 16 46 28 74 36-36 0-66-8-92-20-22-12-40-18-62-22Z"
          />
          <circle className={styles.eye} cx="244" cy="271" r="4" />
        </g>

        <path
          className={styles.reeds}
          d="M60 910C66 780 84 690 112 590M96 910c0-150 6-240 34-350M140 910c-6-90 0-170 26-250M30 910C28 820 20 760 2 700M180 910c-2-60 8-110 30-160"
        />
        <path
          className={`${styles.reeds} ${styles.reedHeads}`}
          d="m112 590 8-28M130 560l8-34M166 660l8-30"
        />
      </svg>
    </div>
  );
}
