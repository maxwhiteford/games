// Every screen and pop-up, by name. A screen is (app, params) => element.
// A screen's optional `back` says where the device back button goes.

import { home } from './home.js';
import { howto } from './howto.js';
import { soloSetup, soloResult } from './solo.js';
import { friendsSetup } from './friends.js';
import { pass, secret } from './pass.js';
import { game } from './game.js';
import { result, scoreboard, champion } from './results.js';
import { leaderboard, history } from './records.js';
import { gate, settings } from './grownups.js';
import { pauseDialog, resumeDialog } from './dialogs.js';

export const SCREENS = {
  home, howto, soloSetup, soloResult, friendsSetup, pass, secret, game,
  result, scoreboard, champion, leaderboard, history, gate, settings,
  pauseDialog, resumeDialog,
};
