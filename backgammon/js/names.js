// Friendly random names for players who have not chosen one.
const FIRST = ['Lucky', 'Bold', 'Swift', 'Clever', 'Steady', 'Brave', 'Quiet', 'Bright', 'Sunny', 'Daring', 'Calm', 'Nimble'];
const SECOND = ['Roller', 'Runner', 'Racer', 'Builder', 'Player', 'Captain', 'Hopper', 'Otter', 'Falcon', 'Badger', 'Fox', 'Heron'];

export function randomName() {
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  return `${pick(FIRST)} ${pick(SECOND)}`;
}
