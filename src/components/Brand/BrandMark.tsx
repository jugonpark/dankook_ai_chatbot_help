interface BrandMarkProps {
  size?: number;
  className?: string;
}

/**
 * Original SVG Brand Symbol for 단국學칙 AI (DKU Rule Finder).
 * Combines a chat speech bubble with an open academic book & subtle AI spark
 * in DKU Deep Navy (#102E60) and Accent Blue (#2563EB).
 * Independent student-project mark (does not copy official university logos/mascots).
 */
export function BrandMark({ size = 32, className = '' }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect width="40" height="40" rx="11" fill="#102E60" />
      {/* Speech bubble outline */}
      <path
        d="M9.5 13.5C9.5 10.7386 11.7386 8.5 14.5 8.5H25.5C28.2614 8.5 30.5 10.7386 30.5 13.5V22.5C30.5 25.2614 28.2614 27.5 25.5 27.5H18.5L13 31.5V27.5H14.5C11.7386 27.5 9.5 25.2614 9.5 22.5V13.5Z"
        fill="#FFFFFF"
        fillOpacity="0.12"
        stroke="#FFFFFF"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Open academic book pages inside bubble */}
      <path
        d="M14 14.5C16.2 14.5 18.2 15.1 20 16.3C21.8 15.1 23.8 14.5 26 14.5V22.3C23.8 22.3 21.8 22.9 20 24.1C18.2 22.9 16.2 22.3 14 22.3V14.5Z"
        fill="#FFFFFF"
      />
      <path d="M20 16.3V24.1" stroke="#102E60" strokeWidth="1.4" strokeLinecap="round" />
      {/* Accent AI node dot */}
      <circle cx="29.5" cy="10.5" r="3.2" fill="#3B82F6" stroke="#102E60" strokeWidth="1.4" />
    </svg>
  );
}
