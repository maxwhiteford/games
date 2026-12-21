// Fun default display names: a playful adjective + a chess piece, e.g.
// "Brave Bishop" or "Sneaky Knight". Used instead of the generic
// "Anonymous Knight" so every new player starts with a bit of character.

export const NAME_ADJECTIVES = [
  'Brave', 'Sneaky', 'Clever', 'Mighty', 'Swift', 'Noble', 'Bold', 'Jolly',
  'Daring', 'Wise', 'Fearless', 'Cunning', 'Royal', 'Gallant', 'Plucky',
  'Dashing', 'Valiant', 'Curious', 'Cheerful', 'Sly', 'Lucky', 'Nimble',
  'Fierce', 'Merry', 'Crafty', 'Dauntless', 'Witty', 'Spry', 'Grand', 'Heroic'
];

export const NAME_PIECES = ['Pawn', 'Knight', 'Bishop', 'Rook', 'Queen', 'King'];

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

// e.g. "Plucky Pawn", "Royal Rook", "Sneaky Knight".
export function randomName() {
  return `${pick(NAME_ADJECTIVES)} ${pick(NAME_PIECES)}`;
}
