/** DV mark: a pizza seen from above, with the monogram on the crust's "plate". */
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="DV Pizzeria">
      <circle cx="32" cy="32" r="31" fill="#c8372a" />
      <circle cx="32" cy="32" r="25" fill="none" stroke="#f3c77a" strokeWidth="3" strokeDasharray="2 5" strokeLinecap="round" />
      <text x="32" y="41" textAnchor="middle" fontFamily="Georgia, 'Times New Roman', serif" fontSize="25" fontWeight="700" fill="#fff8e6" letterSpacing="-1">DV</text>
    </svg>
  );
}
