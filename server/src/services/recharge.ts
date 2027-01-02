import { createHash, randomBytes } from 'crypto';
import { PoolConnection } from 'mysql2/promise';
import { query, withTransaction } from '../db';
import { requireValue } from '../domain/errors';
import { chinaTimestamp } from '../domain/batches';
import { parseRechargeTiers } from '../domain/marketing';
import { fen, yuan } from '../domain/pricing';
import { getConfigs } from './config';
import { changeBalance, creditReward } from './ledger';
import { paymentProvider } from './payment-provider';
import { validatePayment } from './orders';
import { WechatPay, WechatPayError } from './wechat-pay';

export async function lockedRecharge(conn: PoolConnection, id: number) {
  const [rows]: any = await conn.execute('SELECT * FROM t_recharge_order WHERE id = ? FOR UPDATE', [id]);
  requireValue(rows.length, '充值订单不存在', 404);
  return rows[0];
}

export async function createRechargeOrder(userId: number, body: any) {
  const tierId = typeof body?.tier_id === 'string' ? body.tier_id.trim() : '';
  requireValue(/^[A-Za-z0-9_-]{1,32}$/.test(tierId), '请选择有效的充值档位');
  requireValue(typeof body?.request_id === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(body.request_id), '缺少有效充值请求号，请重试');
  const hash = createHash('sha256').update(JSON.stringify({ tier_id: tierId })).digest('hex');

  return withTransaction(async conn => {
    const [users]: any = await conn.execute('SELECT id, is_member FROM t_user WHERE id = ? FOR UPDATE', [userId]);
    requireValue(users.length > 0, '用户不存在', 401);
    requireValue(Number(users[0].is_member) === 1, '注册成为会员后即可参与储值充值送积分', 403);

    const [existing]: any = await conn.execute(
      'SELECT * FROM t_recharge_order WHERE user_id = ? AND request_id = ?',
      [userId, body.request_id]
    );
    if (existing.length) {
      requireValue(existing[0].request_hash === hash, '请求号已用于其他充值档位，请重新选择', 409);
      return {
        recharge_id: existing[0].id,
        recharge_sn: existing[0].recharge_sn,
        tier_id: existing[0].tier_id,
        tier_label: existing[0].tier_label,
        pay_amount: yuan(fen(existing[0].pay_amount)),
        bonus_points: Number(existing[0].bonus_points)
      };
    }

    const [unpaid]: any = await conn.execute(
      "SELECT COUNT(*) AS cnt FROM t_recharge_order WHERE user_id = ? AND payment_state = 'UNPAID' AND expires_at > NOW()",
      [userId]
    );
    requireValue(Number(unpaid[0]?.cnt || 0) < 5, '您有多笔未完成的充值订单，请先完成支付或稍后再试', 409);

    const config = await getConfigs(conn);
    requireValue(config.RECHARGE_ENABLED === '1', '会员储值功能暂未开放', 403);
    const tiers = parseRechargeTiers(config.RECHARGE_TIERS);
    const tier = tiers.find(t => t.id === tierId);
    requireValue(tier, '所选充值档位已下线，请刷新后重试', 409);
    paymentProvider();

    const expireMin = Math.max(5, Math.min(30, Number(config.ORDER_EXPIRE_MINUTES || 15)));
    const expires = new Date(Date.now() + expireMin * 60000);
    const rechargeSn = `RCH${Date.now()}${randomBytes(5).toString('hex')}`;

    const [result]: any = await conn.execute(
      `INSERT INTO t_recharge_order (
        recharge_sn, user_id, tier_id, tier_label, pay_amount, bonus_points,
        payment_state, expires_at, request_id, request_hash
      ) VALUES (?, ?, ?, ?, ?, ?, 'UNPAID', ?, ?, ?)`,
      [rechargeSn, userId, tier.id, tier.label, tier.amount, tier.bonus_points, chinaTimestamp(expires), body.request_id, hash]
    );

    return {
      recharge_id: result.insertId,
      recharge_sn: rechargeSn,
      tier_id: tier.id,
      tier_label: tier.label,
      pay_amount: tier.amount,
      bonus_points: tier.bonus_points
    };
  });
}

export async function recordRechargePaid(conn: PoolConnection, recharge: any, data: any, provider: WechatPay) {
  const [users]: any = await conn.execute('SELECT * FROM t_user WHERE id = ? FOR UPDATE', [recharge.user_id]);
  requireValue(users.length > 0, '账户不存在', 404);
  const buyer = users[0];
  requireValue(provider && data, '缺少真实支付结果');
  validatePayment({ order_sn: recharge.recharge_sn, pay_amount: recharge.pay_amount }, buyer.openid, data, provider.config);
  const transactionId = data.transaction_id;

  if (recharge.payment_state === 'PAID') {
    requireValue(recharge.transaction_id === transactionId, '充值支付流水不一致', 409);
    return;
  }
  requireValue(['UNPAID', 'CLOSED'].includes(recharge.payment_state), '充值订单状态异常', 409);

  const [updated]: any = await conn.execute(
    "UPDATE t_recharge_order SET payment_state='PAID', transaction_id=?, pay_time=NOW(), payer_paid_amount=? WHERE id=? AND payment_state IN ('UNPAID','CLOSED')",
    [transactionId, yuan(data.amount.payer_total), recharge.id]
  );
  requireValue(updated.affectedRows === 1, '充值订单状态已变更，请重试核对', 409);

  const amountFen = fen(recharge.pay_amount);
  await changeBalance(conn, recharge.user_id, 'WALLET', amountFen, 'RECHARGE', null, `储值充值(${recharge.tier_label})`);

  const bonus = Number(recharge.bonus_points || 0);
  if (bonus > 0) {
    await creditReward(conn, recharge.user_id, 'NORMAL_POINT', bonus, 'RECHARGE_BONUS', null, `充值赠送普通积分(${recharge.tier_label})`);
  }
}

export async function createRechargePayment(rechargeId: number, user: any) {
  return withTransaction(async conn => {
    const recharge = await lockedRecharge(conn, rechargeId);
    requireValue(recharge.user_id === user.id, '无权操作该充值订单', 403);
    requireValue(recharge.payment_state === 'UNPAID', '该充值订单已完成或已关闭', 409);
    requireValue(recharge.expires_at > chinaTimestamp(), '充值单已超时，请重新发起', 409);

    const provider = paymentProvider();
    const prepay = recharge.prepay_id || await provider.prepay(
      {
        order_sn: recharge.recharge_sn,
        pay_amount: recharge.pay_amount,
        expires_at: recharge.expires_at,
        description: `潘小兜储值-${recharge.tier_label}`
      },
      user.openid
    );
    await conn.execute('UPDATE t_recharge_order SET prepay_id = ? WHERE id = ?', [prepay, rechargeId]);
    return { paid: false, payment: provider.paymentParams(prepay) };
  });
}

export async function syncRechargePayment(rechargeId: number, user: any) {
  await withTransaction(async conn => {
    const recharge = await lockedRecharge(conn, rechargeId);
    requireValue(recharge.user_id === user.id, '无权查看该充值订单', 403);
    if (recharge.payment_state !== 'UNPAID') return;
    const provider = paymentProvider();
    try {
      const result = await provider.query(recharge.recharge_sn);
      if (result.trade_state === 'SUCCESS') {
        await recordRechargePaid(conn, recharge, result, provider);
      }
    } catch (err) {
      if (!(err instanceof WechatPayError && err.providerCode === 'ORDER_NOT_EXIST')) throw err;
    }
  });
  const rows: any = await query('SELECT * FROM t_recharge_order WHERE id = ? AND user_id = ?', [rechargeId, user.id]);
  requireValue(rows.length > 0, '充值订单不存在', 404);
  const r = rows[0];
  return {
    id: r.id,
    recharge_sn: r.recharge_sn,
    tier_id: r.tier_id,
    tier_label: r.tier_label,
    pay_amount: yuan(fen(r.pay_amount)),
    bonus_points: Number(r.bonus_points),
    payment_state: r.payment_state,
    pay_time: r.pay_time
  };
}

export async function closeExpiredRecharge(id: number) {
  await withTransaction(async conn => {
    const recharge = await lockedRecharge(conn, id);
    if (recharge.payment_state !== 'UNPAID' || recharge.expires_at > chinaTimestamp()) return;
    const provider = paymentProvider();
    try {
      await provider.close(recharge.recharge_sn);
    } catch (err) {
      if (err instanceof WechatPayError && err.providerCode === 'ORDERPAID') {
        await recordRechargePaid(conn, recharge, await provider.query(recharge.recharge_sn), provider);
        return;
      }
      if (!(err instanceof WechatPayError && err.providerCode === 'ORDER_NOT_EXIST')) throw err;
    }
    await conn.execute("UPDATE t_recharge_order SET payment_state='CLOSED' WHERE id=? AND payment_state='UNPAID'", [id]);
  });
}

let rechargeExpiryCursor = 0;
export async function reconcileRecharges() {
  let rows: any = await query("SELECT id FROM t_recharge_order WHERE payment_state='UNPAID' AND expires_at<=NOW() AND id>? ORDER BY id LIMIT 20", [rechargeExpiryCursor]);
  if (!rows.length && rechargeExpiryCursor > 0) {
    rows = await query("SELECT id FROM t_recharge_order WHERE payment_state='UNPAID' AND expires_at<=NOW() ORDER BY id LIMIT 20");
  }
  for (const row of rows) {
    rechargeExpiryCursor = row.id;
    try {
      await closeExpiredRecharge(row.id);
    } catch (err: any) {
      console.error('Recharge expiry retry required', { rechargeId: row.id, code: err.providerCode || err.name });
    }
  }
}
