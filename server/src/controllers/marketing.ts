import { Context } from 'koa';
import { query, withTransaction } from '../db';
import { positiveId, requireValue } from '../domain/errors';
import { chinaDate } from '../domain/batches';
import { parseLotteryPrizes, parseRechargeTiers, pickLotteryPrize } from '../domain/marketing';
import { fen, yuan } from '../domain/pricing';
import { getConfigs } from '../services/config';
import { creditReward } from '../services/ledger';
import * as rechargeService from '../services/recharge';

export async function getLotteryStatus(ctx: Context) {
  const userId = ctx.state.user.id;
  const drawMonth = chinaDate().slice(0, 7);
  const config = await getConfigs();
  const prizes = parseLotteryPrizes(config.LOTTERY_PRIZES);
  const totalWeight = prizes.reduce((sum, item) => sum + item.weight, 0);

  const [currentRows, recentRows]: [any, any] = await Promise.all([
    query('SELECT * FROM t_monthly_lottery WHERE user_id = ? AND draw_month = ? LIMIT 1', [userId, drawMonth]),
    query('SELECT id, draw_month, prize_index, prize_label, points_reward, create_time FROM t_monthly_lottery WHERE user_id = ? ORDER BY draw_month DESC LIMIT 6', [userId])
  ]);

  const current = currentRows[0] || null;
  ctx.body = {
    code: 0,
    msg: 'ok',
    data: {
      enabled: config.LOTTERY_ENABLED === '1',
      draw_month: drawMonth,
      has_drawn: Boolean(current),
      drawn_record: current,
      prizes: prizes.map((p, index) => ({
        index,
        name: p.name,
        points: p.points,
        probability: totalWeight > 0 ? Number(((p.weight / totalWeight) * 100).toFixed(1)) : 0
      })),
      recent_records: recentRows
    }
  };
}

export async function drawLottery(ctx: Context) {
  const userId = ctx.state.user.id;
  const drawMonth = chinaDate().slice(0, 7);

  const result = await withTransaction(async conn => {
    const [users]: any = await conn.execute('SELECT id, is_member FROM t_user WHERE id = ? FOR UPDATE', [userId]);
    requireValue(users.length > 0, '用户不存在', 404);
    requireValue(Number(users[0].is_member) === 1, '注册成为会员后即可参与每月翻牌抽奖', 403);

    const config = await getConfigs(conn);
    requireValue(config.LOTTERY_ENABLED === '1', '本月抽奖活动暂未开放', 403);

    const [existing]: any = await conn.execute(
      'SELECT id FROM t_monthly_lottery WHERE user_id = ? AND draw_month = ? FOR UPDATE',
      [userId, drawMonth]
    );
    requireValue(!existing.length, '本月已完成抽奖，下月再来试试手气吧', 409);

    const prizes = parseLotteryPrizes(config.LOTTERY_PRIZES);
    const { index, prize } = pickLotteryPrize(prizes);

    try {
      await conn.execute(
        'INSERT INTO t_monthly_lottery (user_id, draw_month, prize_index, prize_label, points_reward) VALUES (?, ?, ?, ?, ?)',
        [userId, drawMonth, index, prize.name, prize.points]
      );
    } catch (err: any) {
      if (err?.code === 'ER_DUP_ENTRY') requireValue(false, '本月已完成抽奖，下月再来试试手气吧', 409);
      throw err;
    }

    if (prize.points > 0) {
      await creditReward(conn, userId, 'NORMAL_POINT', prize.points, 'MONTHLY_LOTTERY', null, `每月抽奖(${drawMonth})赠送普通积分`);
    }

    const [afterUser]: any = await conn.execute('SELECT normal_points FROM t_user WHERE id = ?', [userId]);
    return {
      draw_month: drawMonth,
      prize_index: index,
      prize_label: prize.name,
      points_reward: prize.points,
      total_normal_points: Number(afterUser[0]?.normal_points || 0)
    };
  });

  ctx.body = {
    code: 0,
    msg: result.points_reward > 0 ? `恭喜抽中「${result.prize_label}」，已入账 ${result.points_reward} 积分` : `抽中「${result.prize_label}」，下月再来试试手气`,
    data: result
  };
}

export async function getRechargeTiers(ctx: Context) {
  const userId = ctx.state.user.id;
  const config = await getConfigs();
  const tiers = parseRechargeTiers(config.RECHARGE_TIERS);
  const [users, recent]: [any, any] = await Promise.all([
    query('SELECT wallet_balance, normal_points FROM t_user WHERE id = ?', [userId]),
    query(
      "SELECT id, recharge_sn, tier_label, pay_amount, bonus_points, payment_state, pay_time, create_time FROM t_recharge_order WHERE user_id = ? AND payment_state = 'PAID' ORDER BY id DESC LIMIT 10",
      [userId]
    )
  ]);

  ctx.body = {
    code: 0,
    msg: 'ok',
    data: {
      enabled: config.RECHARGE_ENABLED === '1',
      tiers,
      wallet_balance: yuan(fen(users[0]?.wallet_balance || 0)),
      normal_points: Number(users[0]?.normal_points || 0),
      recent_recharges: recent.map((r: any) => ({
        ...r,
        pay_amount: yuan(fen(r.pay_amount)),
        bonus_points: Number(r.bonus_points)
      }))
    }
  };
}

export async function createRecharge(ctx: Context) {
  ctx.body = { code: 0, data: await rechargeService.createRechargeOrder(ctx.state.user.id, ctx.request.body) };
}

export async function payRecharge(ctx: Context) {
  const id = positiveId((ctx.request.body as any)?.recharge_id, '充值订单ID');
  ctx.body = { code: 0, data: await rechargeService.createRechargePayment(id, ctx.state.user) };
}

export async function syncRecharge(ctx: Context) {
  const id = positiveId((ctx.request.body as any)?.recharge_id, '充值订单ID');
  ctx.body = { code: 0, data: await rechargeService.syncRechargePayment(id, ctx.state.user) };
}
