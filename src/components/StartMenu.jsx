import React from 'react';
import Icon from './Icon.jsx';

export default function StartMenu() {
  return (
    <div id="menu" className="layer">
      <div id="start">
        <svg id="logo" viewBox="0 0 610 410" aria-label="Steal the Egg" role="img">
          <defs>
            <linearGradient id="ice" x2="0" y2="1">
              <stop stopColor="#ffffff" />
              <stop offset=".64" stopColor="#fff9e9" />
              <stop offset="1" stopColor="#ffdca3" />
            </linearGradient>
            <linearGradient id="sun" x2=".05" y2="1">
              <stop stopColor="#ffee76" />
              <stop offset=".55" stopColor="#ffcd21" />
              <stop offset="1" stopColor="#ff970f" />
            </linearGradient>
            <g
              id="text"
              fontFamily="Display"
              textAnchor="middle"
              strokeLinejoin="round"
              paintOrder="stroke fill"
            >
              <text
                x="304"
                y="190"
                letterSpacing="6"
                fontSize="197"
                textLength="490"
                lengthAdjust="spacingAndGlyphs"
              >
                STEAL
              </text>
              <text
                x="365"
                y="374"
                letterSpacing="10"
                fontSize="244"
                textLength="409"
                lengthAdjust="spacingAndGlyphs"
              >
                EGG
              </text>
            </g>
            <path
              id="sparkle"
              d="M0 -22Q4 -4 18 0Q4 4 0 22Q-4 4 -18 0Q-4 -4 0 -22Z"
            />
          </defs>
          <g transform="rotate(-5 310 214)">
            <g fill="#ffdc38" stroke="#19223b" strokeWidth="6" strokeLinejoin="round">
              <path d="M49 87L17 45 37 38 59 82ZM40 104 3 92 8 76 44 97ZM53 64 53 24 70 28 62 63Z" />
            </g>
            <use href="#text" fill="#14223d" stroke="#14223d" strokeWidth="29" y="13" />
            <use href="#text" fill="#14223d" stroke="#14223d" strokeWidth="24" />
            <text
              x="304"
              y="199"
              letterSpacing="6"
              fontSize="197"
              textLength="490"
              lengthAdjust="spacingAndGlyphs"
              fontFamily="Display"
              textAnchor="middle"
              fill="#bd7245"
            >
              STEAL
            </text>
            <text
              x="304"
              y="190"
              letterSpacing="6"
              fontSize="197"
              textLength="490"
              lengthAdjust="spacingAndGlyphs"
              fontFamily="Display"
              textAnchor="middle"
              fill="url(#ice)"
            >
              STEAL
            </text>
            <text
              x="365"
              y="384"
              letterSpacing="10"
              fontSize="244"
              textLength="409"
              lengthAdjust="spacingAndGlyphs"
              fontFamily="Display"
              textAnchor="middle"
              fill="#bc5018"
            >
              EGG
            </text>
            <text
              x="365"
              y="374"
              letterSpacing="10"
              fontSize="244"
              textLength="409"
              lengthAdjust="spacingAndGlyphs"
              fontFamily="Display"
              textAnchor="middle"
              fill="url(#sun)"
            >
              EGG
            </text>
            <g transform="rotate(-7 108 267)">
              <rect
                x="24"
                y="222"
                width="164"
                height="93"
                rx="22"
                fill="#17243d"
                stroke="#17243d"
                strokeWidth="12"
              />
              <rect
                x="24"
                y="218"
                width="164"
                height="90"
                rx="19"
                fill="#df3436"
                stroke="#17243d"
                strokeWidth="9"
              />
              <rect x="30" y="224" width="152" height="70" rx="14" fill="#ff5142" />
              <text
                x="105"
                y="293"
                fontFamily="Display"
                fontSize="75"
                textAnchor="middle"
                fill="#fff9eb"
                textLength="135"
                lengthAdjust="spacingAndGlyphs"
              >
                THE
              </text>
            </g>
            <g fill="#ffe633" stroke="#17233e" strokeWidth="6" strokeLinejoin="round">
              <use href="#sparkle" transform="translate(559 74) scale(1.45)" />
              <use href="#sparkle" transform="translate(588 105) scale(.76)" />
              <use href="#sparkle" transform="translate(115 357) scale(1.1)" />
            </g>
            <g fill="#fff">
              <use href="#sparkle" transform="translate(488 223) scale(.9)" />
              <use href="#sparkle" transform="translate(245 75) scale(.77)" />
            </g>
          </g>
        </svg>

        <button id="blitz" className="action">
          <svg viewBox="0 0 48 48" aria-hidden="true" className="icon" stroke="currentColor" strokeWidth="3">
            <circle cx="18" cy="29" r="15" fill="#61eaff" />
            <circle cx="35" cy="11" r="8" fill="#ff92ca" />
            <path d="M10 28q1-6 7-7m15-10q0-3 3-3" stroke="white" fill="none" strokeLinecap="round" />
          </svg>
          Play Bubble Blitz
        </button>
        <button id="friends" className="action blue">
          <Icon name="team" />
          Play with friends
        </button>
        <button id="play" className="action blue">
          <Icon name="play" />
          Solo modes
        </button>
        <div className="minor">
          <button id="custom" className="link">
            <Icon name="shirt" />
            Customize
          </button>
          <button className="link" id="how">
            <Icon name="help" />
            How to play
          </button>
        </div>
      </div>
    </div>
  );
}
