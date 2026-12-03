export type DanitMascotVariant = 'default' | 'compact' | 'study' | 'guide';

interface BrandMarkProps {
  size?: number;
  variant?: DanitMascotVariant;
  className?: string;
  /** Provide an accessible label when the mark conveys meaning; defaults to decorative (aria-hidden). */
  ariaLabel?: string;
}

/**
 * Bespoke SVG Bear Mascot for 단잇 (DAN:IT) — 단국대학교 대학생활 AI 도우미.
 * Faithfully reflects the approved DAN:IT brand board proportions, colors (#0B2D6B, #2F6EF7, #E6F0FF, #FFFFFF, #FFC83D),
 * and friendly winking speech-bubble bear identity while remaining an independent student-project asset.
 */
export function BrandMark({
  size = 36,
  variant = 'default',
  className = '',
  ariaLabel,
}: BrandMarkProps) {
  const a11yProps = ariaLabel
    ? { role: 'img', 'aria-label': ariaLabel }
    : { 'aria-hidden': true as const };

  if (variant === 'compact') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        {...a11yProps}
      >
        {/* Rounded Navy App Icon Tile */}
        <rect width="64" height="64" rx="16" fill="#0B2D6B" />
        {/* Yellow spark accents top-right */}
        <path
          d="M50 13L53.5 9.5M53 18L57.5 16.5"
          stroke="#FFC83D"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        {/* Speech-bubble bear head silhouette */}
        <path
          d="M17 24C14 21 15 16 19.5 16.5C21.8 16.8 23.2 18.2 23.8 19.6C26.4 18.6 29.1 18.2 32 18.2C34.9 18.2 37.6 18.6 40.2 19.6C40.8 18.2 42.2 16.8 44.5 16.5C49 16 50 21 47 24C49.8 27.2 51.2 31.2 51.2 35.2C51.2 44.8 43.2 50.5 32 50.5C28.4 50.5 25.2 49.9 22.5 48.8L15.2 53.5L17.4 45.4C14.4 42.5 12.8 39 12.8 35.2C12.8 31.2 14.2 27.2 17 24Z"
          fill="#FFFFFF"
          stroke="#0B2D6B"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        {/* Navy Graduation Cap */}
        <path
          d="M14 19.5L30.5 12L46.5 17.8L30.5 24.2L14 19.5Z"
          fill="#2F6EF7"
          stroke="#FFFFFF"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M22.5 21.8V26.2C22.5 27.6 26.2 28.8 30.5 28.8C34.8 28.8 38.5 27.6 38.5 26.2V21.5"
          fill="#1B438F"
          stroke="#0B2D6B"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* Yellow Tassel */}
        <path
          d="M17.2 20.5L14.2 27.5"
          stroke="#FFC83D"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="13.8" cy="28.6" r="2.2" fill="#FFC83D" />
        {/* Cheeks */}
        <ellipse cx="20.5" cy="39.5" rx="3.5" ry="2.2" fill="#C7DCFF" />
        <ellipse cx="43.5" cy="39.5" rx="3.5" ry="2.2" fill="#C7DCFF" />
        {/* Eyes (dot + wink) */}
        <ellipse cx="25.2" cy="35.2" rx="2.1" ry="2.6" fill="#0B2D6B" />
        <path
          d="M41.5 33.4L37.4 35.3L41.5 37.2"
          stroke="#0B2D6B"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Happy smile */}
        <path
          d="M28.6 37.6C29.4 42.2 34.8 42.2 35.4 37.6Z"
          fill="#FF9B9B"
          stroke="#0B2D6B"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (variant === 'study') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        {...a11yProps}
      >
        {/* Yellow 4-point sparkles */}
        <path
          d="M17 55L19.5 61.5L26 64L19.5 66.5L17 73L14.5 66.5L8 64L14.5 61.5L17 55Z"
          fill="#FFC83D"
        />
        <path
          d="M105 70L106.8 74.2L111 76L106.8 77.8L105 82L103.2 77.8L99 76L103.2 74.2L105 70Z"
          fill="#FFC83D"
        />
        {/* Stacked books on left */}
        <rect
          x="12"
          y="80"
          width="28"
          height="10"
          rx="4"
          fill="#2F6EF7"
          stroke="#0B2D6B"
          strokeWidth="3"
        />
        <rect
          x="10"
          y="90"
          width="32"
          height="10"
          rx="4"
          fill="#FFC83D"
          stroke="#0B2D6B"
          strokeWidth="3"
        />
        {/* Bear head */}
        <path
          d="M34 39C28.5 33 30.5 23 39 24.5C43 25.2 45.5 27.8 46.8 30.5C51.5 28.8 56.5 28 62 28C67.5 28 72.5 28.8 77.2 30.5C78.5 27.8 81 25.2 85 24.5C93.5 23 95.5 33 90 39C94.5 44.5 96.5 51.5 96.5 58.5C96.5 74.5 82 84.5 62 84.5C42 84.5 27.5 74.5 27.5 58.5C27.5 51.5 29.5 44.5 34 39Z"
          fill="#FFFFFF"
          stroke="#0B2D6B"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        {/* Navy Graduation Cap */}
        <path
          d="M40 24L62 15L84 23.5L62 31.5L40 24Z"
          fill="#1B438F"
          stroke="#0B2D6B"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path
          d="M48 27.5V34C48 36.2 54.3 38 62 38C69.7 38 76 36.2 76 34V27.5"
          fill="#254E9E"
          stroke="#0B2D6B"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path d="M76 24.5L80 35" stroke="#FFC83D" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="80.5" cy="36.5" r="2.8" fill="#FFC83D" />
        {/* Happy curved smiling eyes (^ ^) */}
        <path
          d="M44 57C45.5 52.5 51.5 52.5 53 57"
          stroke="#0B2D6B"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
        <path
          d="M71 57C72.5 52.5 78.5 52.5 80 57"
          stroke="#0B2D6B"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
        {/* Light blue cheeks */}
        <ellipse cx="41" cy="64" rx="5.5" ry="3.4" fill="#C7DCFF" />
        <ellipse cx="83" cy="64" rx="5.5" ry="3.4" fill="#C7DCFF" />
        {/* Happy mouth */}
        <path
          d="M56.5 62C57.8 69 66.2 69 67.5 62Z"
          fill="#FF9B9B"
          stroke="#0B2D6B"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        {/* Open book in front */}
        <path
          d="M27 84C39 79 51 80 62 86C73 80 85 79 97 84L101 102C88 97 74 98 62 104C50 98 36 97 23 102L27 84Z"
          fill="#E6F0FF"
          stroke="#0B2D6B"
          strokeWidth="3.8"
          strokeLinejoin="round"
        />
        <path d="M62 86V104" stroke="#0B2D6B" strokeWidth="3.2" strokeLinecap="round" />
        {/* Bear paws holding book */}
        <ellipse cx="45" cy="83" rx="8.5" ry="6.5" fill="#FFFFFF" stroke="#0B2D6B" strokeWidth="3.5" />
        <ellipse cx="79" cy="83" rx="8.5" ry="6.5" fill="#FFFFFF" stroke="#0B2D6B" strokeWidth="3.5" />
      </svg>
    );
  }

  if (variant === 'guide') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        {...a11yProps}
      >
        {/* Info speech bubble top-right */}
        <path
          d="M84 12C94.5 12 103 19.2 103 28C103 36.8 94.5 44 84 44C81.2 44 78.6 43.4 76.2 42.4L70 46.5L71.8 39.4C67.6 36.5 65 32.5 65 28C65 19.2 73.5 12 84 12Z"
          fill="#E6F0FF"
          stroke="#0B2D6B"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <circle cx="84" cy="22.5" r="2.3" fill="#0B2D6B" />
        <path d="M84 27.5V35.5" stroke="#0B2D6B" strokeWidth="3.2" strokeLinecap="round" />
        {/* Navy Sweater Body */}
        <path
          d="M26 108C27 90 38 82 54 82C70 82 81 90 82 108H26Z"
          fill="#254E9E"
          stroke="#0B2D6B"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        {/* Bear Head */}
        <path
          d="M27 46C22 40 24 31 32 32.5C35.5 33.2 37.8 35.5 39 38C43.5 36.5 48.5 35.8 54 35.8C59.5 35.8 64.5 36.5 69 38C70.2 35.5 72.5 33.2 76 32.5C84 31 86 40 81 46C85 51 87 57.5 87 64C87 79 73.5 88.5 54 88.5C34.5 88.5 21 79 21 64C21 57.5 23 51 27 46Z"
          fill="#FFFFFF"
          stroke="#0B2D6B"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        {/* Tilted Navy Graduation Cap */}
        <path
          d="M20 35L45 21L71 31L46 43L20 35Z"
          fill="#1B438F"
          stroke="#0B2D6B"
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <path
          d="M32 39V45.5C32 47.6 38.5 49.5 46 49.5C53.5 49.5 60 47.6 60 45.5V38.5"
          fill="#254E9E"
          stroke="#0B2D6B"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path d="M24 36.5L19 50" stroke="#FFC83D" strokeWidth="3.4" strokeLinecap="round" />
        <circle cx="18.5" cy="51.5" r="3" fill="#FFC83D" />
        {/* Eyes (dot + wink) */}
        <ellipse cx="43" cy="61" rx="3.4" ry="4.4" fill="#0B2D6B" />
        <path
          d="M69 58L62 61.5L69 65"
          stroke="#0B2D6B"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Light blue cheeks */}
        <ellipse cx="34.5" cy="68.5" rx="5.2" ry="3.2" fill="#C7DCFF" />
        <ellipse cx="73.5" cy="68.5" rx="5.2" ry="3.2" fill="#C7DCFF" />
        {/* Happy open smile */}
        <path
          d="M49 65.5C50.2 73 58.2 73 59.4 65.5Z"
          fill="#FF9B9B"
          stroke="#0B2D6B"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        {/* Pointer wand + paw */}
        <path d="M87 82L101 57" stroke="#FFC83D" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M87 82L101 57" stroke="#0B2D6B" strokeWidth="1.5" strokeLinecap="round" />
        <path
          d="M104 51L107 47M108 58L113 57"
          stroke="#FFC83D"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <ellipse
          cx="85"
          cy="86"
          rx="9"
          ry="7.5"
          transform="rotate(-18 85 86)"
          fill="#FFFFFF"
          stroke="#0B2D6B"
          strokeWidth="3.6"
        />
      </svg>
    );
  }

  /* ==================== DEFAULT: APPROVED SPEECH-BUBBLE BEAR FACE ==================== */
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      {...a11yProps}
    >
      {/* Yellow energetic spark dashes top-right */}
      <path
        d="M93 26L99 17M101 34L110 29"
        stroke="#FFC83D"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      {/* White rounded bear head combined with bottom-left speech-bubble tail */}
      <path
        d="M27 49C21 43 23 32 32 33.5C36.2 34.2 39 37 40.5 40C45.5 38 51.5 37 58 37C64.5 37 70.5 38 75.5 40C77 37 79.8 34.2 84 33.5C93 32 95 43 89 49C94.5 55.2 97.2 63 97.2 71C97.2 89.5 81.2 100.5 58 100.5C51.2 100.5 44.8 99.4 39.2 97.3L24 107.5L28.5 91C22.4 85.4 18.8 78.6 18.8 71C18.8 63 21.5 55.2 27 49Z"
        fill="#FFFFFF"
        stroke="#0B2D6B"
        strokeWidth="4.4"
        strokeLinejoin="round"
      />
      {/* Tilted Navy Graduation Cap */}
      <path
        d="M17 37L48 20L80 31.5L49 46.5L17 37Z"
        fill="#254E9E"
        stroke="#0B2D6B"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path
        d="M32.5 41.5V50C32.5 52.8 40.8 55 50.5 55C60.2 55 68.5 52.8 68.5 50V40.5"
        fill="#1B438F"
        stroke="#0B2D6B"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      {/* Yellow Tassel on left */}
      <path
        d="M22.5 39L16 56"
        stroke="#FFC83D"
        strokeWidth="4.4"
        strokeLinecap="round"
      />
      <path
        d="M16 56C13.5 57.5 13 61.5 16 62.8C19 64 21.5 61 20.5 57.8"
        fill="#FFC83D"
        stroke="#0B2D6B"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      {/* Light blue soft cheeks */}
      <ellipse cx="35.5" cy="79.5" rx="6.8" ry="4.2" fill="#C7DCFF" />
      <ellipse cx="82.5" cy="79.5" rx="6.8" ry="4.2" fill="#C7DCFF" />
      {/* Left eye (cute vertical oval) */}
      <ellipse cx="45.5" cy="70.5" rx="4.2" ry="5.5" fill="#0B2D6B" />
      {/* Right eye (playful wink '<') */}
      <path
        d="M78 66.5L70 70.8L78 75"
        stroke="#0B2D6B"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Happy open smiling mouth with coral tongue */}
      <path
        d="M52.5 75.5C54 85 64 85 65.5 75.5Z"
        fill="#FF9B9B"
        stroke="#0B2D6B"
        strokeWidth="3.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface DanitWordmarkProps {
  compact?: boolean;
  className?: string;
}

/**
 * Official 단잇 (DAN:IT) Typographic Wordmark preserving capitalization and yellow colon.
 */
export function DanitWordmark({ compact = false, className = '' }: DanitWordmarkProps) {
  return (
    <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span
        className={`font-extrabold tracking-tight text-[var(--primary)] ${
          compact ? 'text-[16px]' : 'text-[22px]'
        }`}
      >
        단잇
      </span>
      <span
        className={`font-extrabold tracking-wider text-[var(--primary)] ${
          compact ? 'text-[11px]' : 'text-[13px]'
        }`}
      >
        DAN
        <span className="text-[#FFC83D]">:</span>
        IT
      </span>
    </span>
  );
}
