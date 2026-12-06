const P = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
export const IconHome = () => <svg {...P}><path d="M4 11l8-7 8 7v8a1 1 0 01-1 1h-4v-6H9v6H5a1 1 0 01-1-1z" /></svg>;
export const IconNews = () => <svg {...P}><path d="M4 10v4a1 1 0 001 1h2l7 4V5L7 9H5a1 1 0 00-1 1zM18 9a4 4 0 010 6" /></svg>;
export const IconCalendar = () => <svg {...P}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></svg>;
export const IconTeams = () => <svg {...P}><circle cx="9" cy="9" r="3" /><path d="M3 19c0-3 3-5 6-5s6 2 6 5M16 6.5a3 3 0 010 5.5M18 14.5c2 .6 3 2.2 3 4.5" /></svg>;
export const IconPeople = () => <svg {...P}><circle cx="12" cy="8" r="3.2" /><path d="M5 20c0-3.5 3.2-6 7-6s7 2.5 7 6" /></svg>;
export const IconGear = () => <svg {...P}><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" /></svg>;
export const IconChevron = ({ dir = 'right' }) => <svg {...P} style={{ transform: `rotate(${{ right: 0, left: 180, down: 90, up: -90 }[dir]}deg)` }}><path d="M9 5l7 7-7 7" /></svg>;
export const IconPlus = () => <svg {...P}><path d="M12 5v14M5 12h14" /></svg>;
