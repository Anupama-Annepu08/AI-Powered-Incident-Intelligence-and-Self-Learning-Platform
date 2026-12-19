import { useId } from 'react'

export function EchoMark({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 120 120"
      role="img"
      aria-label="ECHO connected intelligence symbol"
    >
      <path
        d="M12 61c14-27 31-31 48-12s34 15 48-11c-14-26-31-30-48-11S26 46 12 20"
        fill="none"
        stroke="#087f5b"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="7"
      />
      <path d="M60 39v42" stroke="#14264a" strokeOpacity=".22" strokeWidth="2" />
      <circle cx="60" cy="60" r="13" fill="#d8dce2" stroke="#14264a" strokeOpacity=".25" strokeWidth="2" />
      <circle cx="60" cy="60" r="5" fill="#087f5b" />
      <circle cx="16" cy="53" r="4" fill="#f9f8f4" />
      <circle cx="104" cy="67" r="4" fill="#f9f8f4" />
    </svg>
  )
}

export function EchoHeroVisual({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg
      className={className}
      viewBox="0 0 720 440"
      role="img"
      aria-label="ECHO abstract intelligence field with connected services, persistent memory, and an infinite learning loop"
    >
      <defs>
        <linearGradient id={`${id}-sky`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f9f8f4" />
          <stop offset="50%" stopColor="#edf1eb" />
          <stop offset="100%" stopColor="#dbe4e4" />
        </linearGradient>
        <linearGradient id={`${id}-glass`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity=".9" />
          <stop offset="45%" stopColor="#d6e0e0" stopOpacity=".48" />
          <stop offset="100%" stopColor="#7bc5a8" stopOpacity=".35" />
        </linearGradient>
        <linearGradient id={`${id}-loop`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#087f5b" stopOpacity=".26" />
          <stop offset="48%" stopColor="#ffffff" stopOpacity=".96" />
          <stop offset="100%" stopColor="#087f5b" stopOpacity=".68" />
        </linearGradient>
        <radialGradient id={`${id}-core`}>
          <stop offset="0%" stopColor="#ffffff" stopOpacity=".98" />
          <stop offset="58%" stopColor="#f9f8f4" stopOpacity=".77" />
          <stop offset="100%" stopColor="#9cc8b6" stopOpacity=".28" />
        </radialGradient>
        <filter id={`${id}-shadow`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="13" />
        </filter>
        <filter id={`${id}-glow`} x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="8" />
        </filter>
      </defs>
      <rect width="720" height="440" rx="28" fill={`url(#${id}-sky)`} />
      <circle cx="524" cy="113" r="139" fill="#ffffff" opacity=".48" />
      <ellipse cx="371" cy="354" rx="242" ry="29" fill="#17344a" opacity=".12" filter={`url(#${id}-shadow)`} />

      <g fill="none" stroke="#718a91" strokeWidth="1.5" opacity=".4">
        <path d="M96 115 205 180 309 103 405 162 538 105 622 192M92 302l131-59 115 94 105-75 151 51" />
        <path d="M205 180 223 243M309 103l29 234M405 162l38 100M538 105l-31 107" />
      </g>
      <g fill="#ffffff" stroke="#087f5b" strokeWidth="2">
        <circle cx="96" cy="115" r="6" /><circle cx="205" cy="180" r="8" />
        <circle cx="309" cy="103" r="6" /><circle cx="405" cy="162" r="7" />
        <circle cx="538" cy="105" r="6" /><circle cx="622" cy="192" r="7" />
        <circle cx="92" cy="302" r="6" /><circle cx="223" cy="243" r="7" />
        <circle cx="338" cy="337" r="6" /><circle cx="443" cy="262" r="8" />
        <circle cx="594" cy="313" r="6" />
      </g>
      <g fill="#087f5b">
        <circle cx="96" cy="115" r="2" /><circle cx="205" cy="180" r="2" />
        <circle cx="309" cy="103" r="2" /><circle cx="405" cy="162" r="2" />
        <circle cx="538" cy="105" r="2" /><circle cx="622" cy="192" r="2" />
        <circle cx="92" cy="302" r="2" /><circle cx="223" cy="243" r="2" />
        <circle cx="338" cy="337" r="2" /><circle cx="443" cy="262" r="2" />
        <circle cx="594" cy="313" r="2" />
      </g>

      <path d="M74 225c65-103 145-105 235-17 84 82 164 83 255-5 32-31 57-42 84-37-64 111-147 111-239 20-84-83-163-82-254 4-30 28-55 39-81 35Z" fill={`url(#${id}-loop)`} opacity=".68" />
      <path d="M74 225c65-103 145-105 235-17 84 82 164 83 255-5 32-31 57-42 84-37-64 111-147 111-239 20-84-83-163-82-254 4-30 28-55 39-81 35Z" fill="none" stroke="#ffffff" strokeOpacity=".86" strokeWidth="2" />

      <circle cx="363" cy="223" r="76" fill="#087f5b" opacity=".13" filter={`url(#${id}-glow)`} />
      <circle cx="363" cy="223" r="61" fill={`url(#${id}-core)`} stroke="#ffffff" strokeOpacity=".9" strokeWidth="2" />
      <circle cx="363" cy="223" r="44" fill="none" stroke="#ffffff" strokeOpacity=".78" strokeWidth="2" />
      <circle cx="363" cy="223" r="27" fill={`url(#${id}-glass)`} stroke="#ffffff" strokeOpacity=".85" strokeWidth="2" />
      <circle cx="363" cy="223" r="9" fill="#087f5b" />
      <circle cx="352" cy="211" r="7" fill="#ffffff" opacity=".84" />
      <path d="M363 171v16M363 259v16M311 223h16M399 223h16" stroke="#087f5b" strokeOpacity=".55" strokeLinecap="round" strokeWidth="2" />

      <g fill="#ffffff" opacity=".92">
        <circle cx="289" cy="162" r="4" /><circle cx="438" cy="276" r="4" />
        <circle cx="478" cy="180" r="3" /><circle cx="248" cy="267" r="3" />
        <circle cx="571" cy="238" r="3" /><circle cx="156" cy="218" r="3" />
      </g>
      <rect x="456" y="322" width="157" height="40" rx="20" fill="#ffffff" fillOpacity=".42" stroke="#ffffff" strokeOpacity=".84" />
      <circle cx="477" cy="342" r="5" fill="#087f5b" />
      <text x="491" y="346" fill="#244755" fontSize="10" fontFamily="Segoe UI, sans-serif" letterSpacing="1.4">MEMORY · REASONING · LEARNING</text>
    </svg>
  )
}
