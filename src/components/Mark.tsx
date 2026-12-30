import { useId } from 'react';

/** The app icon, for use inside the app. */
export function Mark({ size }: { size: number }) {
  const id = useId();
  return <svg width={size} height={size} viewBox="100 100 824 824" aria-hidden="true">
    <clipPath id={id}><rect x="100" y="100" width="824" height="824" rx="186"/></clipPath>
    <g clipPath={`url(#${id})`}>
      <rect x="100" y="100" width="824" height="824" fill="#fbf5e8"/>
      <g transform="rotate(-32 512 512)">
        <path d="M-960 330Q-795 220 -630 330T-300 330T30 330T360 330T690 330T1020 330T1350 330T1680 330V1500H-600Z" fill="#8fc4f2"/>
        <path d="M-840 470Q-675 360 -510 470T-180 470T150 470T480 470T810 470T1140 470T1470 470T1800 470V1500H-600Z" fill="#3f86c9"/>
        <path d="M-720 610Q-555 500 -390 610T-60 610T270 610T600 610T930 610T1260 610T1590 610T1920 610V1500H-600Z" fill="#1c4a7d"/>
        <path d="M-600 750Q-435 640 -270 750T60 750T390 750T720 750T1050 750T1380 750T1710 750V1500H-600Z" fill="#0b1b33"/>
      </g>
    </g>
  </svg>;
}
