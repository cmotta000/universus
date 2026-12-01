// src/components/LogoUniversus.jsx
//
// Emblema oficial do Universus: combina órbita espacial (Universus),
// brilho dourado de palco (Show do Milhão) e energia vibrante de quiz (Kahoot).

function LogoEmblema({ tamanho = 64, idSufixo = "hero" }) {
  const gradOrbId = `universus-orb-${idSufixo}`;
  const gradRingId = `universus-ring-${idSufixo}`;
  const gradStarId = `universus-star-${idSufixo}`;

  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="universus-logo-svg"
    >
      <defs>
        <linearGradient id={gradOrbId} x1="12" y1="10" x2="68" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A78BFA" />
          <stop offset="45%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#3B0764" />
        </linearGradient>

        <linearGradient id={gradRingId} x1="6" y1="54" x2="74" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#F6C23E" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>

        <linearGradient id={gradStarId} x1="40" y1="18" x2="40" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFBEB" />
          <stop offset="50%" stopColor="#F6C23E" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>

      {/* Halo externo suave */}
      <circle cx="40" cy="40" r="36" fill={`url(#${gradOrbId})`} fillOpacity="0.16" />

      {/* Arco traseiro da órbita */}
      <path
        d="M13 51C8.5 41.5 19.5 26 37 19.5C54.5 13 70 16.5 73 26"
        stroke={`url(#${gradRingId})`}
        strokeWidth="3.5"
        strokeLinecap="round"
        opacity="0.55"
      />

      {/* Planeta central */}
      <circle
        cx="40"
        cy="40"
        r="24"
        fill={`url(#${gradOrbId})`}
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.5"
      />

      {/* Reflexo vítreo no topo do planeta */}
      <ellipse
        cx="33"
        cy="28"
        rx="11"
        ry="5.5"
        transform="rotate(-24 33 28)"
        fill="rgba(255,255,255,0.22)"
      />

      {/* Estrela de 4 pontas (Show do Milhão / Quiz Spark) */}
      <path
        d="M40 21L44.2 35.8L59 40L44.2 44.2L40 59L35.8 44.2L21 40L35.8 35.8L40 21Z"
        fill={`url(#${gradStarId})`}
      />

      {/* Arco frontal da órbita */}
      <path
        d="M73 26C76 35.5 64 51 46.5 57.5C29 64 17.5 60.5 13 51"
        stroke={`url(#${gradRingId})`}
        strokeWidth="4.2"
        strokeLinecap="round"
      />

      {/* Pequenas estrelas de brilho */}
      <circle cx="62" cy="17" r="2.6" fill="#FDE68A" />
      <circle cx="18" cy="22" r="2" fill="#A78BFA" />
      <circle cx="64" cy="58" r="1.8" fill="#EC4899" />
    </svg>
  );
}

function LogoUniversus({ variante = "hero" }) {
  if (variante === "compacto") {
    return (
      <span className="universus-logo-compacto">
        <LogoEmblema tamanho={34} idSufixo="sidebar" />
        <span className="sidebar-brand-text">Universus</span>
      </span>
    );
  }

  return (
    <div className="auth-logo-hero">
      <div className="auth-logo-emblema-wrap">
        <div className="auth-logo-halo" aria-hidden="true" />
        <LogoEmblema tamanho={76} idSufixo="hero" />
      </div>

      <div className="auth-logo-wordmark">Universus</div>

      <div className="auth-logo-tagline">
        <span>✦</span> Quiz Show Educacional <span>✦</span>
      </div>
    </div>
  );
}

export default LogoUniversus;
