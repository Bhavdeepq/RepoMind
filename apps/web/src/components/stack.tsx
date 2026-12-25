const tile =
  "M 69 116 Q 54 108 69 100 L 232 16 Q 245 9 258 16 L 421 100 Q 436 108 421 116 L 258 202 Q 245 209 232 202 Z";

export function Stack() {
  return (
    <svg className="stack" viewBox="0 0 490 452" aria-hidden="true">
      <defs>
        <linearGradient id="top" x1="0" y1="0" x2="0.85" y2="1">
          <stop stopColor="#ffbc72" />
          <stop offset=".5" stopColor="#ff743a" />
          <stop offset="1" stopColor="#f23e0d" />
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="#db3c0e" />
          <stop offset=".47" stopColor="#ed4c18" />
          <stop offset=".5" stopColor="#ff8140" />
          <stop offset=".53" stopColor="#bd300b" />
          <stop offset="1" stopColor="#962400" />
        </linearGradient>
        <linearGradient id="metal" x1=".1" x2=".7" y2="1">
          <stop stopColor="#6c6e73" />
          <stop offset=".45" stopColor="#36373d" />
          <stop offset="1" stopColor="#18191d" />
        </linearGradient>
        <linearGradient id="side">
          <stop stopColor="#303239" />
          <stop offset=".47" stopColor="#24252a" />
          <stop offset=".5" stopColor="#4b4c52" />
          <stop offset=".53" stopColor="#191a1f" />
          <stop offset="1" stopColor="#0b0c10" />
        </linearGradient>
        <pattern
          id="circuit"
          width="26"
          height="26"
          patternUnits="userSpaceOnUse"
          patternTransform="matrix(1 .52 -1 .52 0 0)"
        >
          <path
            d="M0 0H26M0 0V26"
            fill="none"
            stroke="#fff"
            strokeOpacity=".18"
          />
          <circle r="1.5" fill="white" opacity=".5" />
        </pattern>
        <filter id="blur" x="-60%" width="220%" y="-60%" height="220%">
          <feGaussianBlur stdDeviation="18" />
        </filter>
        <path
          id="slab"
          d="M61.5 108 L61.5 126 Q61 130 69 134 L232 220 Q245 227 258 220 L421 134 Q429 130 428.5 126 L428.5 108 L245 185Z"
        />
      </defs>
      <g stroke="currentColor" opacity=".19" strokeDasharray="3 5">
        <path d="M24 65L464 296 M24 296L464 65 M245 2V449 M24 193L464 424 M24 424L464 193" />
      </g>
      {[195, 111, 27].map((y, i) => (
        <g key={y} transform={`translate(0 ${y})`}>
          <path
            d={tile}
            transform="translate(0 28)"
            filter="url(#blur)"
            fill={i === 2 ? "#e0460c" : "#000"}
            opacity=".62"
          />
          <use
            href="#slab"
            fill={i === 2 ? "url(#edge)" : "url(#side)"}
            stroke={i === 2 ? "#fc6e35" : "#58595d"}
          />
          <path
            d={tile}
            fill={i === 2 ? "url(#top)" : "url(#metal)"}
            stroke={i === 2 ? "#ffc590" : "#95969a"}
            strokeWidth="1.4"
          />
          <path
            d={tile}
            fill="url(#circuit)"
            opacity={i === 2 ? ".42" : ".8"}
          />
          {i === 2 ? (
            <g
              transform="matrix(1 .52 -1 .52 245 110)"
              fill="none"
              stroke="#fff7e7"
              strokeWidth="8"
              strokeLinecap="round"
            >
              <path d="M-28 -20 L-28 21 M-28 6 Q28 7 28 -21" />
              <circle cx="-28" cy="-32" r="10" />
              <circle cx="-28" cy="33" r="10" />
              <circle cx="28" cy="-32" r="10" />
            </g>
          ) : (
            <g stroke="#ff8254" strokeWidth="2.7" strokeLinecap="round">
              <path
                d="M313 163l29 -15 M153 151l26 14"
                transform="translate(0 18)"
              />
            </g>
          )}
          {[0, 1, 2].map((n) => (
            <circle
              key={n}
              cx={96 + 10 * n}
              cy={139 + 5.2 * n}
              r="2"
              fill={i === 2 ? "#ffcc8f" : "#ff773e"}
            />
          ))}
        </g>
      ))}
    </svg>
  );
}
