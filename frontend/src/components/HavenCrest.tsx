export function HavenCrest({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M18 2L31 8.5V19.5C31 26.2 25.4 31.3 18 34C10.6 31.3 5 26.2 5 19.5V8.5L18 2Z"
        fill="#0C3B30"
        stroke="#B69A62"
        strokeWidth="1.4"
      />
      <path
        d="M18 7L26.5 11.3V19.1C26.5 23.6 22.9 27.1 18 29C13.1 27.1 9.5 23.6 9.5 19.1V11.3L18 7Z"
        fill="#071C16"
        stroke="#19D3A2"
        strokeOpacity="0.72"
        strokeWidth="1"
      />
      <path
        d="M13.5 13V23M22.5 13V23M13.5 18H22.5"
        stroke="#E8EFEC"
        strokeWidth="1.75"
        strokeLinecap="square"
      />
      <circle cx="18" cy="18" r="1.4" fill="#19D3A2" />
    </svg>
  );
}
