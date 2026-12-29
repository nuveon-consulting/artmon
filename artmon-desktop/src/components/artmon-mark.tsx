export function ArtmonMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 1024 1024" role="img" aria-label="artmon">
      <defs>
        <linearGradient id="artmon-mark-bg" x1="160" y1="20" x2="880" y2="1010" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2a3d56" />
          <stop offset="1" stopColor="#10161f" />
        </linearGradient>
      </defs>
      <rect width="1024" height="1024" rx="224" fill="url(#artmon-mark-bg)" />
      <rect x="148" y="468" width="196" height="340" rx="40" fill="#3f9a90" />
      <rect x="414" y="348" width="196" height="460" rx="40" fill="#d0a45a" />
      <rect x="680" y="248" width="196" height="560" rx="40" fill="#7aa0d4" />
      <path
        d="M196 560 L338 478 L512 528 L686 332 L846 214"
        fill="none"
        stroke="#f4f7fb"
        strokeWidth="64"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="846" cy="214" r="52" fill="#f4f7fb" />
      <circle cx="846" cy="214" r="24" fill="#1b2838" />
    </svg>
  );
}
