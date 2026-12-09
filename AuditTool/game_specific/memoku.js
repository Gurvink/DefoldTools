import { getDefoldSaves, writeDefoldSaves, getDefoldSaveSize, deleteDefoldSave } from './save-game.js';
import testsJson from './tests/memuko.json' with { type: 'json' };

let today;
let storage_key = "/data/.Memoku Puzzlefit/stored_data";

export function init(gameConfig) {
    today = Date.FormattedNow();

    addTests();
    patchNetwork();

    getDefoldSaves().then(data => {
        let stored_data = data[storage_key];

        window.parent.data = stored_data;

        window.parent.resetSave = async () => {
            stored_data[today] = undefined;
            await writeDefoldSaves(storage_key, stored_data);
            console.log('Saves written', Object.keys(stored_data));
        };

        window.parent.deleteSave = async () => {
            await deleteDefoldSave(storage_key);
            window.location.reload();
        };
    });

    getDefoldSaveSize().then(size => { 
        window.parent.send('savesize', 'Save size', size);
    });
}


function patchNetwork() {
    if (!window.__auditAddResponseHook) {
        console.warn('AuditTool: response hooks not available');
        return;
    }

    window.__auditAddResponseHook('initialize', (data, info) => {
        window.parent.send('custom', 'Sudoku initialize response', data, undefined, 'log');

        data.date = today;

        return data;
    });
}


async function addTests() {
    window.AuditTool.addTests(testsJson, 'Sudoku');
}