// Disposable Astro children only. Let the kernel choose a port on the
// actual HTTP listener. There is no separate probe socket to close and race.
import { Server } from 'node:http';

const listen = Server.prototype.listen;
Server.prototype.listen = function (port, host, ...rest) {
  if (port !== 0 || host !== '127.0.0.1' || !process.send)
    throw Error('Expected an isolated loopback gateway');
  delete Server.prototype.listen;
  this.once('listening', () => {
    const address = this.address();
    if (!address || typeof address === 'string' || address.address !== host)
      throw Error('Gateway did not bind loopback');
    const origin = 'http://' + host + ':' + address.port;
    process.env.PORT = String(address.port);
    if (process.env.PLATFOLIO_INTERNAL_API_ORIGIN) {
      process.env.PLATFOLIO_SITE_ORIGIN = origin;
      process.env.PLATFOLIO_IDENTITY_ISSUER ??= origin + '/realms/platfolio';
    }
    process.send({pid:process.pid,port:address.port});
  });
  return listen.call(this, port, host, ...rest);
};
