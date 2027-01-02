const { test } = require('node:test');
const assert = require('node:assert/strict');
const { WechatShipping, formatChinaRfc3339, shippingSyncEnabled } = require('../dist/services/wechat-shipping');

test('shippingSyncEnabled requires both openapi and shipping flags to be true', () => {
  assert.equal(shippingSyncEnabled({}), false);
  assert.equal(shippingSyncEnabled({ WECHAT_OPENAPI_ENABLED: 'true' }), false);
  assert.equal(shippingSyncEnabled({ WECHAT_SHIPPING_SYNC_ENABLED: 'true' }), false);
  assert.equal(shippingSyncEnabled({ WECHAT_OPENAPI_ENABLED: 'true', WECHAT_SHIPPING_SYNC_ENABLED: 'true' }), true);
});

test('formatChinaRfc3339 formats timestamps in fixed +08:00 timezone', () => {
  assert.equal(formatChinaRfc3339(new Date('2027-01-02T12:33:08.999Z')), '2027-01-02T20:33:08+08:00');
});

test('WechatShipping.upload sends canonical payload and validates response proof and errcode', async () => {
  const calls = [];
  const client = new WechatShipping(async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ errcode: 0, errmsg: 'ok' }), {
      headers: { 'x-openapi-seqid': 'seq-1', 'content-type': 'application/json' }
    });
  });

  const longDesc = '酱卤牛肉×2、'.repeat(40);
  const res = await client.upload({
    transactionId: '4200001234567890',
    openid: 'o-buyer-1',
    logisticsType: 4,
    itemDesc: longDesc,
    uploadTime: '2027-01-02T20:33:08+08:00'
  });

  assert.deepEqual(res, { synced: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://api.weixin.qq.com/wxa/sec/order/upload_shipping_info');
  assert.equal(calls[0].options.redirect, 'error');
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.order_key, { order_number_type: 2, transaction_id: '4200001234567890' });
  assert.equal(body.logistics_type, 4);
  assert.equal(body.delivery_mode, 1);
  assert.equal(body.upload_time, '2027-01-02T20:33:08+08:00');
  assert.deepEqual(body.payer, { openid: 'o-buyer-1' });
  assert.ok(body.shipping_list[0].item_desc.length <= 120);
  assert.ok(body.shipping_list[0].item_desc.endsWith('...'));

  // Missing seqid proof, non-zero errcode, and network errors produce redacted 502 BusinessError
  for (const mode of ['no-proof', 'errcode', 'network']) {
    const failing = new WechatShipping(async () => {
      if (mode === 'network') throw new Error('internal-secret-host');
      if (mode === 'no-proof') return new Response(JSON.stringify({ errcode: 0 }));
      return new Response(JSON.stringify({ errcode: 10060001, errmsg: 'secret-detail' }), {
        headers: { 'x-openapi-seqid': 'seq-2' }
      });
    });
    await assert.rejects(
      () => failing.upload({ transactionId: 'T1', openid: 'o-1', logisticsType: 2, itemDesc: '' }),
      err => err.status === 502 && !/secret-detail|internal-secret/.test(err.message)
    );
  }
});
