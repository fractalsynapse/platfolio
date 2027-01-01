// Only the external reporter fixture can redeem this local grant. The approved
// address and frame nonce must survive the entire popup round trip.
import {randomBytes} from 'node:crypto';
export const reporterOrigin='https://studio.example';
export class ReporterGrant {
  readonly origin:string;
  constructor(origin=reporterOrigin) {this.origin=origin;}
  private pending:{frameNonce:string;code:string}|undefined;
  issue(input:{origin?:string;frameNonce?:string}) {
    if (this.pending || input.origin!==this.origin || !input.frameNonce ||
        !/^[a-f0-9-]{36}$/.test(input.frameNonce)) return;
    const code=randomBytes(32).toString('base64url');
    this.pending={frameNonce:input.frameNonce,code};
    return {code};
  }
  redeem(input:{origin?:string;frameNonce?:string;issuer?:string;handoff?:string},authorization:string|null) {
    if (!this.pending || input.issuer!=='hub' || input.origin!==this.origin ||
        input.frameNonce!==this.pending.frameNonce || input.handoff!==this.pending.code ||
        authorization!=='Bearer '+this.pending.code) return;
    this.pending=undefined;
    return {sessionCredential:randomBytes(32).toString('base64url'),expiresAt:'2027-01-01T00:00:00Z'};
  }
}
