import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {commerceOperation,orderEvents,queueOrderEvent,type OrderEvent} from '../../fixtures/operations/commerce.ts';

test('buyer observations are scoped and reconcile once without premature delivery',()=>{
  for (const event of Object.keys(orderEvents) as OrderEvent[]) {
    const [source,,before,after]=orderEvents[event];
    const w=world(('commerce-orders-pf-'+source) as Parameters<typeof world>[0],'http://127.0.0.1:4328');
    const teamId='harbor-studio';
    const orderId=event==='service-processing'?'pf-1062':'pf-1042';
    const row=w.commerce.orders.get(orderId)!;
    const reconcile=(id:string)=>commerceOperation(w,'reconcileOrder',{teamId,orderId:id},{},new URLSearchParams());
    const team=w.teams.find(t=>t.id===teamId)!;
    team.role='member';
    assert.equal(queueOrderEvent(w,event),false);
    team.role='owner';
    assert.ok(queueOrderEvent(w,event));
    assert.equal(queueOrderEvent(w,event),false);
    assert.equal(reconcile('pf-1059')?.status,409);
    assert.equal(row.state,before);
    assert.equal(w.commerce.orderEvent,event);
    assert.equal(reconcile(orderId)?.status,200);
    assert.equal(row.state,after);
    assert.equal(w.commerce.orderEvent,undefined);
    assert.equal(queueOrderEvent(w,event),false);
    assert.equal(row.serviceDelivery,undefined);
    if (event==='payment-processing') {
      assert.ok(w.commerce.settlementsDue.has(orderId));
      assert.equal(reconcile(orderId)?.status,200);
      assert.equal(w.commerce.orders.get(orderId)?.receiptId,'receipt-pf-1042');
      assert.equal(w.commerce.invoices.get(orderId)?.[0]?.state,'paid');
      continue;
    }
    assert.equal(reconcile(orderId)?.status,200);
    assert.equal(row.state,after);
    if (after==='refunded') {
      assert.equal(row.coverage?.state,'revoked');
      assert.equal(w.commerce.invoices.get(orderId)?.[0]?.state,'refunded');
    } else {
      assert.equal(row.receiptId,undefined);
      assert.equal(w.commerce.invoices.has(orderId),false);
    }
  }
});
