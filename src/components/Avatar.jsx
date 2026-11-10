// src/components/Avatar.jsx

import "../styles/avatar.css";
import AvatarRenderer from "./AvatarRenderer";
import {
  avatarConfigForEditor,
  isLegacyAvatarConfig,
  isNewAvatarConfig,
} from "../lib/avatarConfig.js";

const CORES = {
  pele: "#E8B18D",
  peleSombra: "#C98462",
  cabelo: "#352344",
  cabeloAlternativo: "#5C382B",
  olhos: "#382A4D",
  roupa: "#7C3AED",
  roupaSombra: "#4C1D95",
  branco: "#FFFFFF",
};

function limitarOpcao(valor) {
  const numero = Number(valor ?? 1);

  if (!Number.isFinite(numero)) return 1;

  return Math.min(5, Math.max(1, Math.trunc(numero)));
}

/* =====================================================
   CABELO FEMININO

   1 - Longo solto
   2 - Rabo de cavalo
   3 - Coque
   4 - Tranças
   5 - Longo com franja
===================================================== */

function CabeloFeminino({ estilo, cor }) {
  switch (estilo) {
    // 1. Cabelo longo solto
    case 1:
      return (
        <g>
          <path
            d="
              M22 48
              C14 23 27 8 52 8
              C77 8 90 25 82 49
              L81 78
              C78 91 70 96 66 94
              L68 57
              C62 43 42 42 36 57
              L38 94
              C29 96 21 88 20 76
              Z
            "
            fill={cor}
          />

          <path
            d="
              M28 39
              C26 21 37 13 51 13
              C65 13 77 22 77 39
              C67 29 60 27 52 28
              C43 28 35 32 28 39
              Z
            "
            fill={cor}
          />

          <path
            d="M28 48 C27 62 29 77 33 87"
            stroke="#FFFFFF"
            strokeOpacity="0.12"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
          />

          <path
            d="M76 47 C76 63 73 79 69 87"
            stroke="#FFFFFF"
            strokeOpacity="0.12"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
          />
        </g>
      );

    // 2. Cabelo longo com rabo de cavalo
    case 2:
      return (
        <g>
          <path
            d="
              M67 26
              C80 24 87 34 84 45
              C82 54 78 62 79 72
              C80 80 75 87 69 84
              C64 81 68 72 69 65
              C71 54 74 44 67 39
              Z
            "
            fill={cor}
          />

          <path
            d="
              M22 47
              C15 24 30 9 52 9
              C74 9 87 25 81 49
              L79 78
              C77 90 69 95 65 93
              L67 55
              C61 43 43 43 37 55
              L39 93
              C29 95 22 87 21 76
              Z
            "
            fill={cor}
          />

          <path
            d="
              M28 39
              C27 22 38 14 52 14
              C65 14 76 22 76 38
              C66 30 59 28 52 28
              C43 28 35 32 28 39
              Z
            "
            fill={cor}
          />

          <path
            d="M70 31 C78 39 76 51 73 60"
            stroke="#FFFFFF"
            strokeOpacity="0.13"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
          />
        </g>
      );

    // 3. Cabelo longo com coque
    case 3:
      return (
        <g>
          <circle cx="52" cy="12" r="9" fill={cor} />

          <path
            d="
              M22 47
              C15 24 30 9 52 9
              C74 9 87 25 81 49
              L79 78
              C77 90 69 95 65 93
              L67 55
              C61 43 43 43 37 55
              L39 93
              C29 95 22 87 21 76
              Z
            "
            fill={cor}
          />

          <path
            d="
              M28 39
              C27 22 38 14 52 14
              C65 14 76 22 76 38
              C66 30 59 28 52 28
              C43 28 35 32 28 39
              Z
            "
            fill={cor}
          />

          <path
            d="M45 12 C48 8 55 8 59 12"
            stroke="#FFFFFF"
            strokeOpacity="0.12"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
          />
        </g>
      );

    // 4. Cabelo longo com tranças
    case 4:
      return (
        <g>
          <path
            d="
              M22 47
              C15 24 30 9 52 9
              C74 9 87 25 81 49
              L78 74
              C74 84 70 87 67 83
              L68 54
              C61 43 43 43 37 54
              L39 83
              C35 87 30 84 26 74
              Z
            "
            fill={cor}
          />

          <path
            d="
              M27 45
              C23 56 26 66 27 75
              C27 82 30 89 34 90
              C38 91 39 84 37 77
              L36 54
              Z
            "
            fill={cor}
          />

          <path
            d="
              M77 45
              C81 56 78 66 77 75
              C77 82 74 89 70 90
              C66 91 65 84 67 77
              L68 54
              Z
            "
            fill={cor}
          />

          <path
            d="M29 58 L35 63 L29 68 L35 73 L31 79"
            stroke="#FFFFFF"
            strokeOpacity="0.16"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          <path
            d="M75 58 L69 63 L75 68 L69 73 L73 79"
            stroke="#FFFFFF"
            strokeOpacity="0.16"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          <path
            d="
              M28 39
              C27 22 38 14 52 14
              C65 14 76 22 76 38
              C66 30 59 28 52 28
              C43 28 35 32 28 39
              Z
            "
            fill={cor}
          />
        </g>
      );

    // 5. Cabelo longo com franja
    case 5:
      return (
        <g>
          <path
            d="
              M22 48
              C14 23 27 8 52 8
              C77 8 90 25 82 49
              L81 78
              C78 91 70 96 66 94
              L68 57
              C62 43 42 42 36 57
              L38 94
              C29 96 21 88 20 76
              Z
            "
            fill={cor}
          />

          <path
            d="
              M25 35
              C27 17 39 12 52 12
              C68 12 78 22 78 38
              C69 31 62 29 55 29
              C48 29 42 34 36 33
              C32 33 29 32 25 35
              Z
            "
            fill={cor}
          />

          <path
            d="
              M27 29
              C34 25 39 25 45 28
              C51 30 56 30 62 27
              C68 25 73 27 77 31
              L75 39
              C68 35 62 35 57 37
              C49 39 42 35 35 38
              L29 39
              Z
            "
            fill={cor}
          />

          <path
            d="M30 43 C32 39 34 37 36 36"
            stroke="#FFFFFF"
            strokeOpacity="0.1"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
          />
        </g>
      );

    default:
      return null;
  }
}

/* =====================================================
   CABELO MASCULINO

   1 - Curto clássico
   2 - Degradê
   3 - Curto cacheado
   4 - Espetado
   5 - Careca
===================================================== */

function CabeloMasculino({ estilo, cor }) {
  switch (estilo) {
    // 1. Curto clássico
    case 1:
      return (
        <path
          d="
            M25 39
            C21 23 32 12 52 12
            C72 12 83 23 79 39
            L75 34
            C70 26 62 24 52 24
            C42 24 34 27 29 35
            Z
          "
          fill={cor}
        />
      );

    // 2. Degradê
    case 2:
      return (
        <g>
          <path
            d="
              M24 41
              C20 24 32 12 52 12
              C72 12 84 24 80 41
              L74 34
              C69 29 61 27 52 27
              C43 27 35 29 30 34
              Z
            "
            fill={cor}
          />

          <path
            d="M24 39 L29 35 M80 39 L75 35"
            stroke="#FFFFFF"
            strokeOpacity="0.2"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      );

    // 3. Curto cacheado
    case 3:
      return (
        <g fill={cor}>
          <circle cx="31" cy="28" r="7" />
          <circle cx="39" cy="20" r="8" />
          <circle cx="49" cy="17" r="8" />
          <circle cx="59" cy="18" r="8" />
          <circle cx="68" cy="22" r="8" />
          <circle cx="75" cy="30" r="7" />

          <path
            d="
              M25 38
              C27 31 34 28 43 28
              L62 28
              C70 28 76 32 79 38
              L74 34
              C65 28 39 28 30 35
              Z
            "
          />
        </g>
      );

    // 4. Espetado
    case 4:
      return (
        <path
          d="
            M24 40
            L22 29
            L33 31
            L32 17
            L43 26
            L48 12
            L55 25
            L66 15
            L67 29
            L80 25
            L78 40
            L73 35
            C64 27 40 27 30 35
            Z
          "
          fill={cor}
        />
      );

    // 5. Careca
    case 5:
      return null;

    default:
      return null;
  }
}

/* =====================================================
   OLHOS: CINCO VARIAÇÕES
===================================================== */

function Olhos({ estilo }) {
  switch (estilo) {
    // 1. Olhos naturais
    case 1:
      return (
        <g>
          <ellipse cx="40" cy="49" rx="5" ry="3.5" fill="#FFFFFF" />
          <ellipse cx="64" cy="49" rx="5" ry="3.5" fill="#FFFFFF" />

          <circle cx="40" cy="49" r="2.4" fill={CORES.olhos} />
          <circle cx="64" cy="49" r="2.4" fill={CORES.olhos} />

          <circle cx="40.8" cy="48.2" r="0.8" fill="#FFFFFF" />
          <circle cx="64.8" cy="48.2" r="0.8" fill="#FFFFFF" />
        </g>
      );

    // 2. Olhos grandes
    case 2:
      return (
        <g>
          <ellipse cx="40" cy="49" rx="6" ry="5" fill="#FFFFFF" />
          <ellipse cx="64" cy="49" rx="6" ry="5" fill="#FFFFFF" />

          <circle cx="40" cy="49" r="3.2" fill={CORES.olhos} />
          <circle cx="64" cy="49" r="3.2" fill={CORES.olhos} />

          <circle cx="41" cy="48" r="1.1" fill="#FFFFFF" />
          <circle cx="65" cy="48" r="1.1" fill="#FFFFFF" />
        </g>
      );

    // 3. Olhos estreitos
    case 3:
      return (
        <g>
          <path
            d="M34 49 Q40 45 46 49 Q40 52 34 49Z"
            fill="#FFFFFF"
          />
          <path
            d="M58 49 Q64 45 70 49 Q64 52 58 49Z"
            fill="#FFFFFF"
          />

          <circle cx="40" cy="49" r="2" fill={CORES.olhos} />
          <circle cx="64" cy="49" r="2" fill={CORES.olhos} />
        </g>
      );

    // 4. Olhos amendoados
    case 4:
      return (
        <g>
          <path
            d="M33 49 Q40 42 47 49 Q40 55 33 49Z"
            fill="#FFFFFF"
          />
          <path
            d="M57 49 Q64 42 71 49 Q64 55 57 49Z"
            fill="#FFFFFF"
          />

          <circle cx="40" cy="49" r="2.7" fill={CORES.olhos} />
          <circle cx="64" cy="49" r="2.7" fill={CORES.olhos} />
        </g>
      );

    // 5. Olhos arredondados
    case 5:
      return (
        <g>
          <circle cx="40" cy="49" r="4.5" fill="#FFFFFF" />
          <circle cx="64" cy="49" r="4.5" fill="#FFFFFF" />

          <circle cx="40" cy="49" r="2.6" fill={CORES.olhos} />
          <circle cx="64" cy="49" r="2.6" fill={CORES.olhos} />

          <circle cx="40.8" cy="48" r="0.9" fill="#FFFFFF" />
          <circle cx="64.8" cy="48" r="0.9" fill="#FFFFFF" />
        </g>
      );

    default:
      return null;
  }
}

/* =====================================================
   NARIZ: CINCO VARIAÇÕES
===================================================== */

function Nariz({ estilo }) {
  switch (estilo) {
    // 1. Pequeno
    case 1:
      return (
        <path
          d="M52 49 L50 59 Q52 61 54 59"
          stroke={CORES.peleSombra}
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );

    // 2. Arredondado
    case 2:
      return (
        <path
          d="M52 48 L49 58 Q52 62 55 58"
          stroke={CORES.peleSombra}
          strokeWidth="1.8"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );

    // 3. Reto
    case 3:
      return (
        <path
          d="M52 48 L52 60"
          stroke={CORES.peleSombra}
          strokeWidth="1.8"
          fill="none"
          strokeLinecap="round"
        />
      );

    // 4. Fino
    case 4:
      return (
        <path
          d="M52 48 L51 59 Q52 60 53 59"
          stroke={CORES.peleSombra}
          strokeWidth="1.2"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );

    // 5. Marcado
    case 5:
      return (
        <g>
          <path
            d="M52 47 L49 58 Q52 62 56 58"
            stroke={CORES.peleSombra}
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M48 59 Q49 62 52 62"
            stroke={CORES.peleSombra}
            strokeWidth="1.3"
            fill="none"
            strokeLinecap="round"
          />
        </g>
      );

    default:
      return null;
  }
}

/* =====================================================
   BOCA: CINCO VARIAÇÕES
===================================================== */

function Boca({ estilo }) {
  switch (estilo) {
    // 1. Sorriso discreto
    case 1:
      return (
        <path
          d="M44 69 Q52 75 60 69"
          stroke="#934D55"
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
        />
      );

    // 2. Sorriso aberto
    case 2:
      return (
        <path
          d="M43 68 Q52 80 61 68 Q52 71 43 68Z"
          fill="#934D55"
        />
      );

    // 3. Boca neutra
    case 3:
      return (
        <path
          d="M46 70 L58 70"
          stroke="#934D55"
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
        />
      );

    // 4. Sorriso largo
    case 4:
      return (
        <path
          d="M42 68 Q52 77 62 68"
          stroke="#934D55"
          strokeWidth="2.5"
          fill="none"
          strokeLinecap="round"
        />
      );

    // 5. Boca pequena
    case 5:
      return (
        <ellipse
          cx="52"
          cy="70"
          rx="3"
          ry="2"
          fill="#934D55"
        />
      );

    default:
      return null;
  }
}

/* =====================================================
   COMPONENTE PRINCIPAL
===================================================== */

export default function Avatar({
  configuracao = {},
  tamanho = 100,
  className = "",
}) {
  if (
    isNewAvatarConfig(configuracao) ||
    isLegacyAvatarConfig(configuracao)
  ) {
    const avatar = avatarConfigForEditor(configuracao);
    const nomeModelo = avatar.gender === "female" ? "feminino" : "masculino";

    return (
      <div
        className={`avatar-personagem avatar-personagem-camadas ${className}`.trim()}
        style={{ width: tamanho, height: tamanho }}
      >
        <AvatarRenderer
          avatar={avatar}
          label={`Avatar de personagem ${nomeModelo}`}
        />
      </div>
    );
  }

  const personagem = {
    modelo: configuracao.modelo === "feminino" ? "feminino" : "masculino",
    cabelo: limitarOpcao(configuracao.cabelo),
    olhos: limitarOpcao(configuracao.olhos),
    nariz: limitarOpcao(configuracao.nariz),
    boca: limitarOpcao(configuracao.boca),
  };

  const feminino = personagem.modelo === "feminino";

  const corCabelo =
    feminino && personagem.cabelo === 4
      ? CORES.cabeloAlternativo
      : CORES.cabelo;

  const nomeModelo = feminino ? "feminino" : "masculino";

  return (
    <div
      className={`avatar-personagem ${className}`.trim()}
      style={{
        width: tamanho,
        height: tamanho,
      }}
      role="img"
      aria-label={`Avatar de personagem ${nomeModelo}`}
    >
      <svg
        viewBox="0 0 104 104"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id="fundo-avatar"
            x1="0"
            y1="0"
            x2="1"
            y2="1"
          >
            <stop offset="0%" stopColor="#30205C" />
            <stop offset="100%" stopColor="#100D25" />
          </linearGradient>

          <linearGradient
            id="roupa-avatar"
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop offset="0%" stopColor={CORES.roupa} />
            <stop offset="100%" stopColor={CORES.roupaSombra} />
          </linearGradient>
        </defs>

        {/* Fundo circular */}
        <circle
          cx="52"
          cy="52"
          r="52"
          fill="url(#fundo-avatar)"
        />

        {/* Pequenas estrelas */}
        <g fill="#FFFFFF" opacity="0.65">
          <circle cx="17" cy="26" r="1" />
          <circle cx="82" cy="22" r="1.2" />
          <circle cx="87" cy="58" r="0.8" />
          <circle cx="15" cy="68" r="0.8" />
          <circle cx="28" cy="14" r="0.7" />
          <circle cx="76" cy="81" r="1" />
        </g>

        {/* Cabelo atrás do rosto */}
        {feminino ? (
          <CabeloFeminino
            estilo={personagem.cabelo}
            cor={corCabelo}
          />
        ) : (
          personagem.cabelo !== 5 && (
            <CabeloMasculino
              estilo={personagem.cabelo}
              cor={corCabelo}
            />
          )
        )}

        {/* Pescoço */}
        <path
          d="M43 70 L43 82 Q52 89 61 82 L61 70Z"
          fill={CORES.pele}
        />

        {/* Sombra do pescoço */}
        <path
          d="M43 71 Q52 78 61 71 L61 78 Q52 84 43 78Z"
          fill={CORES.peleSombra}
          opacity="0.35"
        />

        {/* Roupa */}
        <path
          d="
            M28 104
            L31 91
            Q36 82 43 80
            L52 86
            L61 80
            Q70 82 75 91
            L78 104
            Z
          "
          fill="url(#roupa-avatar)"
        />

        {/* Detalhe da roupa */}
        <path
          d="M43 81 L52 91 L61 81"
          stroke="#FFFFFF"
          strokeOpacity="0.28"
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Orelhas */}
        <ellipse
          cx="29"
          cy="51"
          rx="5"
          ry="8"
          fill={CORES.pele}
        />

        <ellipse
          cx="75"
          cy="51"
          rx="5"
          ry="8"
          fill={CORES.pele}
        />

        {/* Rosto */}
        <path
          d="
            M29 36
            C29 20 39 17 52 17
            C65 17 75 20 75 36
            L73 56
            C72 68 63 78 52 78
            C41 78 32 68 31 56
            Z
          "
          fill={CORES.pele}
        />

        {/* Sombra lateral do rosto */}
        <path
          d="
            M67 24
            C73 29 75 37 73 52
            L71 58
            C69 68 62 74 56 76
            C68 70 69 59 69 47
            Z
          "
          fill={CORES.peleSombra}
          opacity="0.17"
        />

        {/* Sobrancelhas */}
        <path
          d="M34 43 Q40 40 46 43"
          stroke={CORES.cabelo}
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
        />

        <path
          d="M58 43 Q64 40 70 43"
          stroke={CORES.cabelo}
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
        />

        {/* Olhos */}
        <Olhos estilo={personagem.olhos} />

        {/* Nariz */}
        <Nariz estilo={personagem.nariz} />

        {/* Boca */}
        <Boca estilo={personagem.boca} />

        {/* Cabelo da frente: franja feminina */}
        {feminino && personagem.cabelo === 5 && (
          <path
            d="
              M29 35
              C34 25 42 23 52 25
              C62 23 70 27 75 35
              L74 41
              C68 36 62 35 56 37
              C48 39 42 35 35 38
              L30 40
              Z
            "
            fill={corCabelo}
          />
        )}

        {/* Acabamento da parte superior do cabelo feminino */}
        {feminino && personagem.cabelo !== 5 && (
          <path
            d="
              M27 37
              C26 22 37 12 52 12
              C67 12 78 22 77 37
              C70 29 62 26 52 26
              C42 26 34 29 27 37
              Z
            "
            fill={corCabelo}
          />
        )}

        {/* Acabamento superior do cabelo masculino */}
        {!feminino && personagem.cabelo !== 5 && (
          <path
            d="
              M26 36
              C25 22 36 13 52 13
              C68 13 79 22 78 36
              L73 32
              C63 25 41 25 31 32
              Z
            "
            fill={corCabelo}
          />
        )}
      </svg>
    </div>
  );
}