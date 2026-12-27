export function standardSmtpTransport(port: number): 'tls' | 'starttls' | undefined {
  if (port === 465) return 'tls';
  if (port === 587) return 'starttls';
}
