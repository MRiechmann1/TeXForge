export function TeXForgeLogo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id="tf-logo-bg"
          x1="4"
          y1="4"
          x2="60"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#19202e" />
          <stop offset="100%" stopColor="#0b0e15" />
        </linearGradient>
        <radialGradient
          id="tf-logo-glow"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(38 34) scale(24)"
        >
          <stop offset="0%" stopColor="#f6b966" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#f6b966" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id="tf-logo-ivory"
          x1="10"
          y1="12"
          x2="32"
          y2="44"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#fdf9f1" />
          <stop offset="100%" stopColor="#dfd2b8" />
        </linearGradient>
        <linearGradient
          id="tf-logo-gold"
          x1="30"
          y1="22"
          x2="54"
          y2="52"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#fff0c4" />
          <stop offset="50%" stopColor="#f2ac4e" />
          <stop offset="100%" stopColor="#cc6d17" />
        </linearGradient>
      </defs>

      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill="url(#tf-logo-bg)"
        stroke="#e79d47"
        strokeOpacity="0.45"
        strokeWidth="1.5"
      />
      <circle cx="38" cy="34" r="24" fill="url(#tf-logo-glow)" />
      <path
        d="M 10.2 12.5 H 33.4 L 33.9 20.0 H 31.9 C 31.0 16.4 29.3 15.5 25.8 15.5 H 24.4 V 38.6 C 24.4 40.8 25.8 41.4 28.6 41.6 V 43.5 H 15.0 V 41.6 C 17.8 41.4 19.2 40.8 19.2 38.6 V 15.5 H 17.8 C 14.3 15.5 12.6 16.4 11.7 20.0 H 9.7 Z"
        fill="url(#tf-logo-ivory)"
      />
      <path
        d="M 30.8 22.0 H 53.0 L 53.5 29.6 H 51.4 C 50.4 25.9 48.6 25.0 44.5 25.0 H 39.2 V 35.2 H 44.2 C 46.2 35.2 47.0 34.2 47.5 32.4 H 49.2 V 40.4 H 47.5 C 47.0 38.6 46.2 37.6 44.2 37.6 H 39.2 V 46.5 C 39.2 48.8 40.7 49.4 43.8 49.6 V 51.5 H 30.4 V 49.6 C 32.8 49.4 34.2 48.8 34.2 46.5 V 26.6 C 34.2 24.6 33.0 24.0 30.8 23.9 Z"
        fill="url(#tf-logo-gold)"
      />
      <path
        d="M 46.5 9.2 Q 47.2 13.8 51.8 14.5 Q 47.2 15.2 46.5 19.8 Q 45.8 15.2 41.2 14.5 Q 45.8 13.8 46.5 9.2 Z"
        fill="#ffe6ae"
      />
    </svg>
  );
}
