export const F1_TEAMS = [
  { id: 'ferrari', name: 'Scuderia Ferrari', short: 'FER', primary: '#dc0000', secondary: '#fff200', accent: '#181a1f' },
  { id: 'mercedes', name: 'Mercedes-AMG Petronas', short: 'MER', primary: '#1f2429', secondary: '#00d2be', accent: '#c0c7d0' },
  { id: 'redbull', name: 'Oracle Red Bull Racing', short: 'RBR', primary: '#1b2653', secondary: '#e11d2e', accent: '#facc15' },
  { id: 'mclaren', name: 'McLaren F1 Team', short: 'MCL', primary: '#ff8000', secondary: '#181a1f', accent: '#47c7fc' },
  { id: 'aston', name: 'Aston Martin Aramco', short: 'AMR', primary: '#006f62', secondary: '#cedc00', accent: '#141c1a' },
  { id: 'alpine', name: 'BWT Alpine F1 Team', short: 'ALP', primary: '#0073cf', secondary: '#ff66b2', accent: '#181a1f' },
  { id: 'williams', name: 'Williams Racing', short: 'WIL', primary: '#005aff', secondary: '#00a0de', accent: '#141a2e' },
  { id: 'rb', name: 'Visa Cash App RB', short: 'VCARB', primary: '#1634cb', secondary: '#f5f7fa', accent: '#dc2626' },
  { id: 'sauber', name: 'Stake F1 Team Sauber', short: 'SAU', primary: '#14181c', secondary: '#52e252', accent: '#23292f' },
  { id: 'haas', name: 'MoneyGram Haas F1', short: 'HAA', primary: '#f2f4f7', secondary: '#dc0000', accent: '#181a1f' }
];

export function getTeamById(id) {
  return F1_TEAMS.find((t) => t.id === id) || F1_TEAMS[0];
}
