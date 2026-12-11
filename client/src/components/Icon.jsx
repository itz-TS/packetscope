// Small stroke icon set (24x24, lucide-style paths drawn by hand).
const PATHS = {
  cpu: 'M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM9 9h6v6H9z',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z',
  antenna: 'M2 12a10 10 0 0 1 3-7M22 12a10 10 0 0 0-3-7M6 12a6 6 0 0 1 2-4.5M18 12a6 6 0 0 0-2-4.5M12 12v10M12 12a2 2 0 1 0 0-.01',
  binary: 'M6 4h2v6M6 10h4M15 4a2 2 0 0 1 2 2v2a2 2 0 0 1-4 0V6a2 2 0 0 1 2-2zM8 14a2 2 0 0 1 2 2v2a2 2 0 0 1-4 0v-2a2 2 0 0 1 2-2zM15 14h2v6M15 20h4',
  layers: 'M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  book: 'M3 3v18h18M7 15l4-4 3 3 5-6',
  db: 'M12 3c4.97 0 9 1.34 9 3s-4.03 3-9 3-9-1.34-9-3 4.03-3 9-3zM3 6v6c0 1.66 4.03 3 9 3s9-1.34 9-3V6M3 12v6c0 1.66 4.03 3 9 3s9-1.34 9-3v-6',
  radio: 'M4.9 19.1a10 10 0 0 1 0-14.2M19.1 4.9a10 10 0 0 1 0 14.2M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M12 12m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  monitor: 'M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 20h8M12 16v4',
  flow: 'M3 12h4l3-8 4 16 3-8h4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.35-4.35',
  chart: 'M3 3v18h18M8 17V11M13 17V7M18 17v-4',
  alert: 'M12 3 2 20h20L12 3zM12 10v4M12 17h.01',
  x: 'M18 6 6 18M6 6l12 12',
  pause: 'M8 5v14M16 5v14',
  play: 'm7 4 13 8-13 8V4z',
  zap: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
};

export default function Icon({ name, size = 16, className = '', strokeWidth = 1.8 }) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name] || ''} />
    </svg>
  );
}
