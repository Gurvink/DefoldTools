import { getDefoldSaves, writeDefoldSaves, getDefoldSaveSize, deleteDefoldSave } from './save-game.js';
import testsJson from './tests/rodeDraad.json' with { type: 'json' };

let storage_key = "/data/.Connections-Anonymous/stored_data";
let stored_data = null;
let today;
let answers = [];

export function init() {
    today = Date.FormattedNow();

    patchNetwork();
    patchConsole();
    addTests();

    getDefoldSaveSize(storage_key).then(size => {
        window.parent.send('savesize', 'Save size', size);
    });


    getDefoldSaves().then(saves => {
        stored_data = saves[storage_key];

        window.parent.data = stored_data;

        window.parent.resetSave = async () => {
            stored_data[today] = undefined;
            await writeDefoldSaves(storage_key, stored_data);
            console.log('Saves written', Object.keys(stored_data));
        };
    });
}

function patchConsole() {
    let originalLog = console.log;

    console.log = function (...args) {
        let text = args[0];

        if (text.includes('M.GROUPS[group]')) {
            let group = text.split('M.GROUPS[group].words,')[1].trim().replace('\n', '')
            if (!answers.includes(group)) {
                answers.push(group);
                window.parent.a = answers;
                if (answers.length == 4) {
                    send('answers', "Rode Draad - " + today, answers.map(a => a.split(',').map(t => t.trim())), undefined, 'log');
                }
            }
        }

        originalLog.apply(console, args);
    }
}

function patchNetwork() {
    if (!window.__auditAddResponseHook) {
        console.warn('AuditTool: response hooks not available');
        return;
    }

    window.__auditAddResponseHook('initialize', (data, info) => {
        window.parent.send('custom', 'Rode Draad initialize response', data, undefined, 'log');

        data.date = today;

        return data;
    });
}

async function addTests() {
    window.AuditTool.addTests(testsJson, 'Rode Draad');
}