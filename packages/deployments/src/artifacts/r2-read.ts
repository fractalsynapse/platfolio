import { createHash, createHmac } from 'node:crypto';

export const r2Origin = /^https:\/\/[a-f0-9]{32}(?:\.(?:eu|fedramp|us))?\.r2\.cloudflarestorage\.com$/;

type Credentials = { accessKeyId: string; secretAccessKey: string };
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();

export function signR2Read(url: URL, method: 'GET' | 'HEAD', grant: Credentials, at = new Date()) {
  if (!r2Origin.test(url.origin) || url.username || url.password || url.search || url.hash ||
      !/^\/[A-Za-z0-9._\/-]+$/.test(url.pathname) ||
      !/^[a-fA-F0-9]{32}$/.test(grant.accessKeyId) || !/^[a-fA-F0-9]{64}$/.test(grant.secretAccessKey)) {
    throw new Error('Use an exact R2 S3 object and a bucket-scoped read grant.');
  }
  const timestamp = at.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = timestamp.slice(0, 8);
  const scope = day + '/auto/s3/aws4_request';
  const headers = 'host;x-amz-content-sha256;x-amz-date';
  const body = sha('');
  const canonical = [method, url.pathname, '', 'host:' + url.host + '\nx-amz-content-sha256:' + body +
    '\nx-amz-date:' + timestamp + '\n', headers, body].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + grant.secretAccessKey, day), 'auto'), 's3'), 'aws4_request');
  const signature = hmac(key, ['AWS4-HMAC-SHA256', timestamp, scope, sha(canonical)].join('\n')).toString('hex');
  return { 'x-amz-date': timestamp, 'x-amz-content-sha256': body, authorization:
    'AWS4-HMAC-SHA256 Credential=' + grant.accessKeyId + '/' + scope + ', SignedHeaders=' + headers + ', Signature=' + signature };
}
