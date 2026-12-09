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
            import("./rodeDraad.js").then(module => {
                module.init(gameConfig);
            })
            break;
        case 'SUDOKU':
            import("./memoku.js").then(module => {
                module.init(gameConfig);
            })
        default:
            window.parent.send('warn', `Game ${game} not supported`);
            break;
    }
}