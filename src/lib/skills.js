export const LEVELS = [{ v: 0, label: 'Not yet' }, { v: 1, label: 'Learning' }, { v: 2, label: 'Confident' }, { v: 3, label: 'Strong' }];
export const levelLabel = (v) => (LEVELS[v] ? LEVELS[v].label : '');
