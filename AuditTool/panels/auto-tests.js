const isError = e =>
    e.type === 'error' || ((e.type === 'console' || e.type === 'Defold') && e.level === 'error');

export const AUTO_CHECKS = {
    'no-errors': () => {
        const errors = [];
        return {
            event(e) {
                if (!isError(e)) return false;
                errors.push(e.name);
                return true;
            },
            status: () => (errors.length ? 'fail' : 'pass'),
            detail: lang => {
                if (!errors.length) return lang === 'nl' ? 'Nog geen fouten' : 'No errors so far';
                const n = errors.length;
                const label = lang === 'nl' ? `${n} fout${n === 1 ? '' : 'en'}` : `${n} error${n === 1 ? '' : 's'}`;
                return `${label}: ${errors[0]}`;
            },
        };
    }
};
