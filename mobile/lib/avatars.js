// Profile avatars. The id is stored on the user; the emoji and colour live here so the app and website look the same.
export const AVATARS = [
  ['lion', '🦁', '#fde68a'], ['elephant', '🐘', '#e0e7ff'], ['leopard', '🐆', '#fed7aa'], ['parrot', '🦜', '#bbf7d0'],
  ['chimp', '🐒', '#fecaca'], ['turtle', '🐢', '#d9f99d'], ['fish', '🐟', '#bae6fd'], ['palm', '🌴', '#a7f3d0'],
  ['sun', '☀️', '#fef08a'], ['coffee', '☕', '#e7d5c3'], ['drum', '🥁', '#fbcfe8'], ['star', '⭐', '#fde68a'],
  ['heart', '❤️', '#fecdd3'], ['rocket', '🚀', '#ddd6fe'], ['crown', '👑', '#fcd34d'], ['flame', '🔥', '#fdba74']
].map(([id, emoji, bg]) => ({ id, emoji, bg }));
