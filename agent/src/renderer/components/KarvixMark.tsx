import { useId } from "react";

export function KarvixMark() {
  const id = useId();
  return <svg className="karvix-mark" viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2=".85" y2="1">
        <stop stopColor="#168a77" />
        <stop offset="1" stopColor="#03423f" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="17" fill={`url(#${id})`} />
    <rect x=".75" y=".75" width="62.5" height="62.5" rx="16.25" fill="none" stroke="#9dffe3" strokeOpacity=".24" strokeWidth="1.5" />
    <path d="M18 16V48M19 34L39 15" stroke="#f2fff6" strokeWidth="9" strokeLinecap="round" />
    <path d="M26 29L45 49" stroke="#9af5d4" strokeWidth="9" strokeLinecap="round" />
    <path d="M47 19C48.7 26.5 50.5 28.3 58 30C50.5 31.7 48.7 33.5 47 41C45.3 33.5 43.5 31.7 36 30C43.5 28.3 45.3 26.5 47 19Z" fill="#ffbf72"/>
  </svg>;
}
