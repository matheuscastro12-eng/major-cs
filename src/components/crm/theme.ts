export function readTheme() {
  try {
    return localStorage.getItem('rtm_crm_theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}
