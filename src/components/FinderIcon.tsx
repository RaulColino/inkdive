export function FinderIcon({ size = 15 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
    <rect x="2" y="2" width="20" height="20" rx="3" fill="#d5edff"/>
    <path d="M5 2h9c-2.6 3.2-4 7.3-4 11h4v9H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z" fill="#399ef2"/>
    <g stroke="#163c63" strokeLinecap="round" strokeLinejoin="round" style={{ strokeWidth: 1.35 }}>
      <path d="M7 7.5v2M17 7.5v2M14 4c-2.3 3.2-3.5 6-3.5 9H14v7"/>
      <path d="M6.5 15.5c3.1 3 7.9 3 11 0"/>
    </g>
  </svg>;
}
