/** Only the local development server may accept simulated financial events. */
export function localDemoEnabled() {
  if (process.env.NODE_ENV !== 'development') return false;
  const url = URL.parse(process.env.DATABASE_URL ?? '');
  return (
    !!url &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    !url.searchParams.has('host') &&
    !url.searchParams.has('hostaddr')
  );
}
