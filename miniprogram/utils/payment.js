const app = getApp();
function wait(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function sync(orderId) {
  return app.api('/api/order/sync-payment', 'POST', { order_id: orderId });
}

async function runPaymentFlow({ prepayPath, syncPath, confirmExtra, idKey, id, cancelHint, simFailHint, failHint }) {
  const result = await app.api(prepayPath, 'POST', { [idKey]: id });
  if (result.paid) return { confirmed: true };
  if (result.payment && result.payment.simulated === true) {
    if (!app.globalData.allowLocalDev || app.globalData.runtimeVersion !== 'develop') {
      throw new Error('当前版本不允许模拟支付');
    }
    const choice = await new Promise((resolve, reject) => wx.showActionSheet({
      itemList: ['模拟付款成功（不会扣款）', '模拟付款失败', '模拟取消付款'],
      success: r => resolve(r.tapIndex),
      fail: () => reject(new Error(cancelHint))
    }));
    const outcome = ['SUCCESS', 'FAIL', 'CANCEL'][choice];
    if (!outcome) throw new Error('未选择模拟支付结果');
    const confirmation = await app.api('/api/dev/payment/confirm', 'POST', Object.assign({ outcome }, confirmExtra));
    if (!confirmation.paid) throw new Error(outcome === 'FAIL' ? simFailHint : cancelHint);
    const record = await app.api(syncPath, 'POST', { [idKey]: id });
    return { confirmed: record.payment_state === 'PAID', simulated: true, record };
  }
  try {
    await new Promise((resolve, reject) => wx.requestPayment(Object.assign({}, result.payment, { success: resolve, fail: reject })));
  } catch (error) {
    try {
      const record = await app.api(syncPath, 'POST', { [idKey]: id });
      if (record.payment_state === 'PAID') return { confirmed: true, record };
    } catch (e) {}
    const cancelled = /cancel/.test(error.errMsg || '');
    throw new Error(cancelled ? cancelHint : failHint);
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const record = await app.api(syncPath, 'POST', { [idKey]: id });
      if (record.payment_state === 'PAID') return { confirmed: true, record };
      if (['REFUNDING', 'REFUNDED'].includes(record.payment_state)) return { confirmed: false, refunding: true, record };
    } catch (error) {
      if (attempt === 2) return { confirmed: false };
    }
    if (attempt < 2) await wait(800);
  }
  return { confirmed: false };
}

async function payOrder(orderId) {
  return runPaymentFlow({
    prepayPath: '/api/order/payment',
    syncPath: '/api/order/sync-payment',
    confirmExtra: { order_id: orderId },
    idKey: 'order_id',
    id: orderId,
    cancelHint: '已取消模拟支付，可在订单中继续付款',
    simFailHint: '模拟付款失败，可在订单中重新付款',
    failHint: '支付结果待确认，请在订单中查询，勿重复下单'
  });
}

async function payRecharge(rechargeId) {
  return runPaymentFlow({
    prepayPath: '/api/recharge/payment',
    syncPath: '/api/recharge/sync-payment',
    confirmExtra: { recharge_id: rechargeId },
    idKey: 'recharge_id',
    id: rechargeId,
    cancelHint: '已取消充值支付',
    simFailHint: '模拟充值失败，请重试',
    failHint: '充值结果待确认，请稍后刷新余额查看'
  });
}

module.exports = { payOrder, payRecharge, sync };
