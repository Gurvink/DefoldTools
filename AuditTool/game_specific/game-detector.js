import { init as initRodeDraad } from './rodeDraad.js';

let game;
let variant;
let gameConfig;


export function processGameConfig(gameconfig) {
    if (!gameconfig) return;

    gameConfig = gameconfig;

    game = Object.keys(gameConfig.game).find(
        key => gameConfig.game[key] === gameConfig.game_id
    );

    variant = Object.keys(gameConfig.variant).find(
        key => gameConfig.variant[key] === gameConfig.variant_id
    );

    initGame();
}

function initGame() {
    switch (game) {
        case 'RODE_DRAAD':
            initRodeDraad(variant);
            break;
        default:
            window.parent.send('warn', `Game ${game} not supported`);
            break;
    }
}