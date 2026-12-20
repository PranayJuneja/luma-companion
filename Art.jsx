import React from "react";
export function Logo() {
  return (
    <svg width="42" height="42" viewBox="0 0 48 48" aria-hidden="true">
      {[0, 72, 144, 216, 288].map((a, i) => (
        <path
          key={a}
          transform={`rotate(${a} 24 24)`}
          fill={["#15877d", "#4bb3a0", "#188780", "#14685f", "#42a894"][i]}
          d="M21 21C10 12 20 0 26 2C32 4 32 15 24 19Q23 20 21 21Z"
        />
      ))}
    </svg>
  );
}
function random(i) {
  const v = Math.sin(i * 42.4586) * 26489;
  return v - Math.floor(v);
}
function grove(n, x, y, w, h, rise) {
  return Array.from({ length: n }, (_, i) => {
    const u = i / n,
      s = (0.24 + random(i + 2) * 0.76) * h * (0.14 + u * 0.86);
    return (
      <use
        key={i}
        href="#fir"
        transform={`translate(${x + u * w} ${y - rise * u}) scale(${s / 100})`}
      />
    );
  });
}
export function Landscape() {
  return (
    <svg
      className="landscape"
      viewBox="0 0 1000 310"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient
          id="air"
          cx="73%"
          cy="37%"
          r="58%"
          gradientTransform="translate(0 -0.54) scale(1 2.45)"
        >
          <stop stopColor="#ffdbab" />
          <stop offset=".24" stopColor="#fae8ca" />
          <stop offset=".58" stopColor="#cbe5de" />
          <stop offset="1" stopColor="#b7dddc" />
        </radialGradient>
        <linearGradient id="water" x2="0" y2="1">
          <stop stopColor="#afdad1" />
          <stop offset=".56" stopColor="#75b7b7" />
          <stop offset="1" stopColor="#5699a0" />
        </linearGradient>
        <linearGradient id="wash">
          <stop stopColor="#e0f2ee" />
          <stop offset=".31" stopColor="#e0f2ee" />
          <stop offset=".59" stopColor="#e0f2ee" stopOpacity=".08" />
          <stop offset=".72" stopColor="#e0f2ee" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="beam">
          <stop stopColor="#fff5c9" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff5c9" stopOpacity=".85" />
          <stop offset="1" stopColor="#fff5c9" stopOpacity="0" />
        </linearGradient>
        <path
          id="fir"
          d="M0 -100L-4 -75L-2 -76L-8 -62L-5 -64L-12 -47L-6 -50L-15 -34L-10 -36L-19 -17L-11 -21L-22 -6L-2 -9V2H2V-9L21 -7L12 -20L19 -18L9 -37L15 -34L6 -52L11 -48L5 -65L9 -62L3 -77L5 -74Z"
        />
      </defs>
      <path fill="url(#air)" d="M0 0H1000V310H0Z" />
      <circle
        className="sun"
        cx="732"
        cy="106"
        r="59"
        fill="#fff4ca"
        opacity=".45"
      />
      <circle className="sun" cx="732" cy="106" r="47" fill="#fffbe0" />
      <g fill="#fffcef" opacity=".65" className="cloud">
        <path d="M443 79Q468 73 493 75Q517 52 562 69Q575 62 590 72Q620 73 654 79Z" />
        <path d="M735 92Q783 88 794 83Q806 75 826 81Q853 50 894 75Q908 74 916 81L965 87Z" />
        <path d="M562 102Q620 91 651 100L714 104Z" />
      </g>
      <path
        fill="#b1cec4"
        d="M200 80L434 96L500 121L536 129L581 114L616 121L637 114L711 147L750 134L767 138L821 112L853 117L1000 80V211H200Z"
      />
      <path
        fill="#87bbb5"
        d="M300 105L479 122L548 164Q603 149 659 155Q718 164 768 145L875 97L917 105L1000 56V208H300Z"
      />
      <path
        fill="#67a7a6"
        d="M302 131Q430 71 503 120Q532 122 560 143L594 149Q620 163 654 170L724 180L813 155Q840 137 881 133L1000 86V211H302Z"
      />
      <path
        fill="#418c90"
        d="M380 93Q424 134 496 155L549 162Q606 187 685 190L789 180Q856 149 909 149L1000 120V209H380Z"
      />
      <path fill="url(#water)" d="M245 196H1000V310H245Z" />
      <path fill="url(#beam)" d="M556 196H900V310H556Z" />
      <g fill="#31767b">
        <path d="M225 115L466 168L621 203L627 210L245 221Z" />
        {grove(100, 805, 204, 215, 65, 47)}
        <path d="M765 210L1000 153V215Z" />
      </g>
      <g strokeLinecap="round">
        {Array.from({ length: 84 }, (_, i) => (
          <path
            key={i}
            stroke={i % 3 ? "#faffeb" : "#428f95"}
            opacity={random(i) * 0.52}
            strokeWidth=".9"
            d={`M${424 + random(i + 11) * 518} ${197 + random(i + 32) * 113}h${random(i + 19) * 71}`}
          />
        ))}
      </g>
      <g className="ripples" stroke="#fff9d9" strokeLinecap="round">
        {Array.from({ length: 32 }, (_, i) => (
          <path
            key={i}
            strokeWidth={1 + random(i) * 2}
            d={`M${715 + (random(i + 11) - 0.5) * (24 + i * 3)} ${198 + i * 3.5}h${5 + random(i + 19) * 46}`}
          />
        ))}
      </g>
      <g fill="#245f68">
        <path d="M754 242Q798 237 856 215L1000 174V247Z" />
        {grove(90, 804, 232, 196, 64, 54)}
      </g>
      <g fill="#154950">
        <path d="M683 310Q712 296 777 295Q821 276 851 277Q932 235 1000 220V310Z" />
        {grove(65, 798, 292, 216, 101, 65)}
        <use href="#fir" transform="translate(913 268) scale(1.27)" />
        <use href="#fir" transform="translate(962 252) scale(1.94)" />
        <use href="#fir" transform="translate(989 240) scale(1.4)" />
      </g>
      <g fill="#357a7b" transform="translate(1035 0) scale(-1 1)">
        {grove(66, 440, 256, 183, 93, 26)}
        <path d="M408 259L662 208V304L540 289Z" />
      </g>
      <g stroke="#26585b" strokeWidth="2" strokeLinecap="round" fill="none">
        <path d="M598 52q8 -2 13 5q1 -8 10 -11M637 66q5 -1 8 3q2 -6 8 -7M655 42q4 -2 7 3q2 -6 7 -6" />
      </g>
      <path fill="url(#wash)" d="M0 0H1000V310H0Z" />
    </svg>
  );
}
