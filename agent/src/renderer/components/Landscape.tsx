// Layered ridges drawn locally. No network, microphone input or motion required.
export function Landscape() {
  return <svg className="landscape" viewBox="0 0 480 190" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stopColor="var(--paper, #faf9f5)"/><stop offset=".72" stopColor="var(--horizon, #ffedcf)"/></linearGradient>
      <linearGradient id="ridge"><stop stopColor="var(--ridge-left, #16675d)"/><stop offset=".55" stopColor="var(--ridge-center, #559a82)"/><stop offset="1" stopColor="var(--ridge-right, #287864)"/></linearGradient>
      <path id="fir" d="M0 0 -2 9 -1 8 -4 15 -2 14 -6 23 -1 22 -1 26 1 26 1 22 6 23 2 14 4 15 1 8 2 9Z"/>
    </defs>
    <path fill="url(#sky)" d="M0 0H480V190H0z"/>
    <circle cx="318" cy="73" r="34" fill="var(--halo, #ffda99)" opacity=".45"/>
    <circle cx="318" cy="73" r="26" fill="var(--sun, #ffb56e)"/>
    <g stroke="var(--birds, #396c63)" strokeWidth="1.5" strokeLinecap="round" fill="none">
      <path d="M156 51q6 0 9 5 3-6 10-7M186 39q4 0 6 3 2-4 6-4M131 65q4-1 6 2 2-4 6-4"/>
    </g>
    <path fill="var(--far, #d3dfcc)" d="M0 70 61 90 115 75 160 91 222 67 252 80 274 76 340 98 405 66 480 79V190H0Z"/>
    <path fill="var(--middle, #a6cabe)" d="M0 94Q67 60 140 92T270 109Q330 83 365 99L480 60V190H0Z"/>
    <path fill="var(--near, #78ae9d)" d="M0 63C85 67 98 128 202 115S352 109 480 140V190H0Z"/>
    <path fill="url(#ridge)" d="M0 99C95 89 158 158 252 126S368 119 480 77V190H0Z"/>
    <path fill="var(--foothill, #12594f)" d="M0 111Q40 107 120 134T256 147Q391 130 480 111V190H0Z"/>
    <g fill="var(--forest, #0c4841)">
      {Array.from({length: 72}, (_, i) => {
        const x = i * 7;
        const scale = .24 + (i * 17 % 13) / 18 + Math.abs(x - 240) / 410;
        return <use key={i} href="#fir" transform={`translate(${x} ${170 - Math.abs(x-240)*.16 - 22*scale}) scale(${scale})`}/>;
      })}
      <path d="M0 119Q240 202 480 119V190H0Z"/>
    </g>
    <path className="landscape-edge" fill="var(--paper, #faf9f5)" d="M0 155Q240 207 480 155V190H0Z"/>
  </svg>;
}
