import React from 'react';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';

// A lit, shaded tree with glass baubles, string lights, snow on the branches and gifts at its foot (same artwork as the website).
const TIERS = [
  'M110 22C104 40 86 64 70 90Q84 99 96 92Q110 101 124 92Q136 99 150 90C134 64 116 40 110 22Z',
  'M110 56C100 82 72 112 50 138Q68 149 84 140Q98 151 110 142Q124 151 138 140Q154 149 170 138C148 112 120 82 110 56Z',
  'M110 98C96 134 56 166 28 194Q50 207 70 196Q90 207 110 198Q130 207 150 196Q170 207 192 194C164 166 124 134 110 98Z'
];
const STRINGS = [[[88, 62], [110, 80], [132, 62]], [[66, 114], [110, 142], [154, 114]], [[40, 172], [110, 208], [180, 172]]];
const LIGHT_COLORS = ['#ff3b3b', '#ffc928', '#2fd458', '#3aa9ff'];
const quad = (a, c, b, t) => [(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
const BAUBLES = [[94, 86, 4.6, 'bR'], [126, 84, 4.4, 'bG'], [74, 132, 5.2, 'bB'], [110, 148, 5.4, 'bR'], [148, 130, 5, 'bP'], [52, 188, 5.6, 'bG'], [92, 202, 5.8, 'bB'], [132, 200, 5.6, 'bR'], [172, 187, 5.4, 'bP']];
const SNOW = [[86, 90, 6, 2.2, -16], [110, 95, 6.5, 2.3, 0], [134, 90, 6, 2.2, 16], [66, 137, 6.5, 2.4, -16], [96, 144, 6.5, 2.4, -3], [124, 144, 6.5, 2.4, 3], [154, 137, 6.5, 2.4, 16], [48, 192, 7, 2.6, -16], [82, 200, 7, 2.6, -5], [138, 200, 7, 2.6, 5], [172, 192, 7, 2.6, 16]];
const STAR = (() => { const pts = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 4.8 : 11.5, a = -Math.PI / 2 + i * Math.PI / 5; pts.push((110 + r * Math.cos(a)).toFixed(1) + ',' + (20 + r * Math.sin(a)).toFixed(1)); } return pts.join(' '); })();

const orb = (id, a, b, c) => (
  <RadialGradient key={id} id={id} cx="0.34" cy="0.3" r="0.8">
    <Stop offset="0" stopColor={a} /><Stop offset="0.55" stopColor={b} /><Stop offset="1" stopColor={c} />
  </RadialGradient>
);

function Gift({ x, y, w, h, g }) {
  return (
    <G>
      <Rect x={x} y={y} width={w} height={h} rx="1.5" fill={`url(#${g})`} />
      <Path d={`M${x} ${y}l5-5h${w}l-5 5z`} fill="#fff" opacity="0.28" />
      <Path d={`M${x + w} ${y}l5-5v${h}l-5 5z`} fill="#000" opacity="0.25" />
      <Rect x={x + w / 2 - 2.4} y={y} width="4.8" height={h} fill="url(#rib)" />
      <Rect x={x} y={y + h * 0.38} width={w} height="4" fill="url(#rib)" />
      <Path d={`M${x + w / 2} ${y}c-8-9-13-1-6 1M${x + w / 2} ${y}c8-9 13-1 6 1`} fill="none" stroke="#f4c542" strokeWidth="2.2" strokeLinecap="round" />
    </G>
  );
}

export default function ChristmasTree({ width = 120 }) {
  const lights = [];
  STRINGS.forEach((s, si) => {
    for (let i = 0; i < 6; i++) {
      const [x, y] = quad(s[0], s[1], s[2], (i + 0.5) / 6);
      const c = LIGHT_COLORS[(si * 6 + i) % 4];
      lights.push(<G key={si + '-' + i}><Circle cx={x} cy={y + 3} r="6" fill={c} opacity="0.28" /><Circle cx={x} cy={y + 3} r="2.7" fill={c} /><Circle cx={x - 0.8} cy={y + 2.2} r="0.9" fill="#fff" opacity="0.9" /></G>);
    }
  });
  return (
    <Svg width={width} height={width * 252 / 220} viewBox="0 0 220 252">
      <Defs>
        <LinearGradient id="tier" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#36c06a" /><Stop offset="0.42" stopColor="#17803f" /><Stop offset="1" stopColor="#06401f" /></LinearGradient>
        <LinearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#001a08" stopOpacity="0" /><Stop offset="0.7" stopColor="#001a08" stopOpacity="0.18" /><Stop offset="1" stopColor="#001a08" stopOpacity="0.6" /></LinearGradient>
        <LinearGradient id="snow" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#ffffff" /><Stop offset="1" stopColor="#cfe2fb" /></LinearGradient>
        <LinearGradient id="trunk" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#a66a38" /><Stop offset="0.5" stopColor="#6b3f1c" /><Stop offset="1" stopColor="#34200f" /></LinearGradient>
        <LinearGradient id="rib" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#fff2b8" /><Stop offset="0.5" stopColor="#f4c542" /><Stop offset="1" stopColor="#b9810b" /></LinearGradient>
        <LinearGradient id="gR" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#f25a5a" /><Stop offset="1" stopColor="#9b1c1c" /></LinearGradient>
        <LinearGradient id="gB" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#6bb4ff" /><Stop offset="1" stopColor="#1e4fb8" /></LinearGradient>
        <LinearGradient id="gG" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#ffe08a" /><Stop offset="1" stopColor="#d27a08" /></LinearGradient>
        {orb('star', '#fffbe0', '#fbbf24', '#b45309')}
        {orb('bR', '#ffb4b4', '#e11d2e', '#7f0d18')}{orb('bG', '#fff0b0', '#f2b21a', '#9a5b05')}{orb('bB', '#cdeeff', '#2f9be8', '#0c4a8a')}{orb('bP', '#f3d1ff', '#a855f7', '#581c87')}
        <RadialGradient id="halo"><Stop offset="0" stopColor="#ffffff" stopOpacity="0.9" /><Stop offset="1" stopColor="#ffffff" stopOpacity="0" /></RadialGradient>
        <RadialGradient id="ground"><Stop offset="0" stopColor="#0a2a5e" stopOpacity="0.45" /><Stop offset="1" stopColor="#0a2a5e" stopOpacity="0" /></RadialGradient>
      </Defs>
      <Ellipse cx="112" cy="240" rx="104" ry="11" fill="url(#ground)" />
      <Rect x="98" y="196" width="24" height="34" rx="3" fill="url(#trunk)" />
      {TIERS.map((d, i) => (<G key={i}><Path d={d} fill="url(#tier)" /><Path d={d} fill="url(#shade)" /></G>))}
      {SNOW.map((e, i) => (<Ellipse key={i} cx={e[0]} cy={e[1]} rx={e[2]} ry={e[3]} rotation={e[4]} origin={`${e[0]}, ${e[1]}`} fill="url(#snow)" opacity="0.92" />))}
      {STRINGS.map((s, i) => (<Path key={i} d={`M${s[0][0]} ${s[0][1]}Q${s[1][0]} ${s[1][1]} ${s[2][0]} ${s[2][1]}`} fill="none" stroke="#10241a" strokeWidth="1" opacity="0.75" />))}
      {lights}
      {BAUBLES.map((b, i) => (
        <G key={i}>
          <Rect x={b[0] - 1.6} y={b[1] - b[2] - 2} width="3.2" height="2.4" rx="0.6" fill="#e8b92e" />
          <Circle cx={b[0]} cy={b[1]} r={b[2]} fill={`url(#${b[3]})`} />
          <Ellipse cx={b[0] - b[2] * 0.32} cy={b[1] - b[2] * 0.38} rx={b[2] * 0.32} ry={b[2] * 0.2} fill="#fff" opacity="0.85" />
        </G>
      ))}
      <Circle cx="110" cy="20" r="24" fill="url(#halo)" />
      <Polygon points={STAR} fill="url(#star)" stroke="#b45309" strokeWidth="0.6" strokeLinejoin="round" />
      <Gift x={30} y={212} w={34} h={24} g="gR" />
      <Gift x={156} y={218} w={30} h={20} g="gB" />
      <Gift x={124} y={226} w={22} h={14} g="gG" />
    </Svg>
  );
}
