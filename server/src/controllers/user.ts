import { Context } from 'koa';
import { query, withTransaction } from '../db';
import { requireValue, text } from '../domain/errors';
import { getConfigs } from '../services/config';
import { changeBalance, creditReward } from '../services/ledger';
import { fen } from '../domain/pricing';
import { chinaDate } from '../domain/batches';
import { resolveWechatPhoneNumber } from '../services/wechat-code';
import { uploadUserAvatar } from '../services/product-images';

const DUPLICATE_PHONE_MSG = '该手机号已被其他账号绑定，请更换手机号或联系掌柜';

export function sanitizeAvatarUrl(url: unknown): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  return /^(https:\/\/|cloud:\/\/)/.test(trimmed) ? trimmed : '';
}

async function assertPhoneAvailable(conn: any, phone: string, userId: number) {
  if (!phone) return;
  const [owners]: any = await conn.execute(
    'SELECT id FROM t_user WHERE phone = ? AND id != ? LIMIT 1 FOR UPDATE',
    [phone, userId]
  );
  requireValue(!owners.length, DUPLICATE_PHONE_MSG, 409);
}

function rethrowDuplicatePhone(err: any): never {
  if (err?.code === 'ER_DUP_ENTRY') {
    requireValue(false, DUPLICATE_PHONE_MSG, 409);
  }
  throw err;
}

export async function getOrCreateCurrentUser(ctx: Context) {
  const rows: any = await query(`SELECT u.*, r.invite_code AS referrer_code, r.nickname AS referrer_name
    FROM t_user u LEFT JOIN t_user r ON r.id = u.referrer_id WHERE u.id = ?`, [ctx.state.user.id]);
  const user = rows[0];
  const { openid, member_source, forfeited_red_rewards, bound_phone, ...safe } = user;
  ctx.body = { code: 0, msg: 'ok', data: { ...safe,
    avatar_url: sanitizeAvatarUrl(user.avatar_url),
    is_admin: ctx.state.user.is_admin,
    red_packet_points: Number(user.red_packet_points).toFixed(2),
    wallet_balance: Number(user.wallet_balance || 0).toFixed(2),
    total_consumption: Number(user.total_consume_amount).toFixed(2) } };
}
export async function updateProfile(ctx: Context) {
  const body = ctx.request.body as any, fields: string[] = [], params: any[] = [];
  let nextPhone: string | undefined;
  if (body.nickname !== undefined) { fields.push('nickname = ?'); params.push(text(body.nickname, '昵称', 50)); }
  if (body.avatar_url !== undefined) {
    const value = text(body.avatar_url, '头像地址', 500, false);
    requireValue(!value || /^(https:\/\/|cloud:\/\/)/.test(value), '头像须为有效的云端图片地址');
    fields.push('avatar_url = ?'); params.push(value);
  }
  if (body.phone !== undefined) {
    const raw = typeof body.phone === 'string' ? body.phone.trim() : body.phone;
    requireValue(raw === '' || (typeof raw === 'string' && /^1[3-9]\d{9}$/.test(raw)), '手机号无效');
    nextPhone = raw;
    fields.push('phone = ?'); params.push(raw);
  }
  requireValue(fields.length, '没有可保存的资料');
  if (nextPhone) {
    await withTransaction(async conn => {
      await assertPhoneAvailable(conn, nextPhone!, ctx.state.user.id);
      try {
        await conn.execute(`UPDATE t_user SET ${fields.join(', ')} WHERE id = ?`, [...params, ctx.state.user.id]);
      } catch (err: any) { rethrowDuplicatePhone(err); }
    });
  } else {
    await query(`UPDATE t_user SET ${fields.join(', ')} WHERE id = ?`, [...params, ctx.state.user.id]);
  }
  ctx.body = { code: 0, msg: '资料已保存' };
}
export async function verifyAdminPasscode(ctx: Context) {
  ctx.status = 410;
  ctx.body = { code: 410, msg: '口令授权已停用，请由部署管理员配置掌柜微信账号' };
}
export async function bindReferral(conn: any, userId: number, invite: string) {
  const [rows]: any = await conn.execute('SELECT id, referrer_id FROM t_user WHERE id = ? FOR UPDATE', [userId]);
  const user = rows[0];
  requireValue(user, '用户不存在', 404);
  requireValue(!user.referrer_id, '已绑定推荐人，不能重复变更', 409);
  const [orders]: any = await conn.execute('SELECT id FROM t_order WHERE user_id = ? LIMIT 1', [userId]);
  requireValue(!orders.length, '仅支持首次下单前绑定推荐人', 409);
  const [refs]: any = await conn.execute('SELECT id, is_member FROM t_user WHERE invite_code = ?', [invite]);
  requireValue(refs.length && refs[0].is_member === 1, '邀请码无效或推荐人不是有效会员');
  const ref = refs[0];
  requireValue(ref.id !== user.id, '不能推荐自己');
  // Reject indirect cycles too, even though rewards are single-level.
  let ancestor: number | null = ref.id;
  const seen = new Set<number>();
  while (ancestor) {
    requireValue(ancestor !== userId && !seen.has(ancestor), '推荐关系不能形成循环');
    seen.add(ancestor);
    requireValue(seen.size <= 1000, '推荐关系异常，请联系掌柜');
    const [parents]: any = await conn.execute('SELECT referrer_id FROM t_user WHERE id = ? FOR UPDATE', [ancestor]);
    ancestor = parents[0]?.referrer_id || null;
  }
  await conn.execute('UPDATE t_user SET referrer_id = ?, referrer_bound_time = NOW() WHERE id = ?', [ref.id, userId]);
}
export async function bindReferrer(ctx: Context) {
  const invite = text((ctx.request.body as any).invite_code, '邀请码', 32);
  await withTransaction(conn => bindReferral(conn, ctx.state.user.id, invite));
  ctx.body = { code: 0, msg: '推荐关系已绑定' };
}
export async function exitMember(conn: any, userId: number, operatorId: number | null = null) {
  const [users]: any = await conn.execute('SELECT * FROM t_user WHERE id = ? FOR UPDATE', [userId]);
  requireValue(users.length, '用户不存在', 404);
  const [active]: any = await conn.execute('SELECT id FROM t_order WHERE user_id = ? AND order_status IN (10,20,25,30,70) LIMIT 1', [userId]);
  requireValue(!active.length, '请先完成或取消进行中的订单，再退出会员', 409);
  const red = fen(users[0].red_packet_points);
  if (red) await changeBalance(conn, userId, 'RED_PACKET', -red, 'MEMBER_EXIT', null, '退出会员清零红包', operatorId);
  if (red) await conn.execute('UPDATE t_user SET forfeited_red_rewards=forfeited_red_rewards+? WHERE id=?',[users[0].red_packet_points,userId]);
  await conn.execute('UPDATE t_user SET is_member = 0, member_opt_out = 1 WHERE id = ?', [userId]);
}
export async function exitMembership(ctx: Context) {
  requireValue((ctx.request.body as any).confirm_clear_red === true, '请先确认退出后红包清零');
  await withTransaction(conn => exitMember(conn, ctx.state.user.id));
  ctx.body = { code: 0, msg: '已退出会员，红包已清零，普通积分保留；不会自动再次入会' };
}
export async function bindWechatPhone(ctx: Context) {
  const body = (ctx.request.body || {}) as any;
  const phone = await resolveWechatPhoneNumber(body.code);
  await withTransaction(async conn => {
    await assertPhoneAvailable(conn, phone, ctx.state.user.id);
    try {
      await conn.execute('UPDATE t_user SET phone = ? WHERE id = ?', [phone, ctx.state.user.id]);
    } catch (err: any) { rethrowDuplicatePhone(err); }
  });
  ctx.body = { code: 0, msg: '手机号已绑定', data: { phone } };
}

export async function activateFreeMembership(ctx: Context) {
  const body = (ctx.request.body || {}) as any;
  let wxPhone = '';
  if (typeof body.phone_code === 'string' && body.phone_code.trim()) {
    wxPhone = await resolveWechatPhoneNumber(body.phone_code);
  }
  const result = await withTransaction(async conn => {
    const [users]: any = await conn.execute('SELECT * FROM t_user WHERE id = ? FOR UPDATE', [ctx.state.user.id]);
    const user = users[0];
    requireValue(user, '用户不存在', 404);
    const config = await getConfigs(conn);
    requireValue(config.MEMBER_ENTRY_MODE === 'FREE', '当前不支持免费注册入会', 403);
    const manualPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const resolvedPhone = wxPhone || manualPhone || String(user.phone || '').trim();
    requireValue(/^1[3-9]\d{9}$/.test(resolvedPhone), '请先授权或填写有效11位手机号完成注册');

    await assertPhoneAvailable(conn, resolvedPhone, ctx.state.user.id);

    const updates: string[] = ["is_member = 1", "member_opt_out = 0", "member_source = 'FREE'", "phone = ?"];
    const params: any[] = [resolvedPhone];
    if (body.nickname !== undefined) {
      updates.push('nickname = ?');
      params.push(text(body.nickname, '昵称', 50));
    }
    if (body.avatar_url !== undefined) {
      const avatar = text(body.avatar_url, '头像地址', 500, false);
      requireValue(!avatar || /^(https:\/\/|cloud:\/\/)/.test(avatar), '头像须为有效的云端图片地址');
      updates.push('avatar_url = ?');
      params.push(avatar);
    }

    let grantedBonus = 0;
    const bonusPoints = Math.max(0, Math.floor(Number(config.REGISTER_BONUS_POINTS || 0)));
    if (Number(user.register_bonus_granted || 0) === 0) {
      updates.push('register_bonus_granted = 1');
      grantedBonus = bonusPoints;
    }
    try {
      await conn.execute(`UPDATE t_user SET ${updates.join(', ')} WHERE id = ?`, [...params, ctx.state.user.id]);
    } catch (err: any) { rethrowDuplicatePhone(err); }
    if (grantedBonus > 0) {
      await creditReward(conn, ctx.state.user.id, 'NORMAL_POINT', grantedBonus, 'REGISTER_BONUS', null, '注册会员赠送普通积分');
    }
    return { is_member: 1, phone: resolvedPhone, bonus_points: grantedBonus };
  });
  ctx.body = {
    code: 0,
    msg: result.bonus_points > 0 ? `注册成功，已开通会员并赠送 ${result.bonus_points} 积分` : '会员已开通',
    data: result
  };
}
export async function uploadAvatar(ctx: Context) {
  const result = await uploadUserAvatar(ctx.state.user.id, (ctx.request.body as any)?.base64);
  ctx.body = { code: 0, msg: '头像已上传', data: result };
}
export async function accountFlows(ctx: Context) {
  const before = Number(ctx.query.before_id || 0);
  requireValue(Number.isSafeInteger(before) && before >= 0, '分页参数无效');
  const rows = await query('SELECT * FROM t_account_flow WHERE user_id = ? AND (? = 0 OR id < ?) ORDER BY id DESC LIMIT 30', [ctx.state.user.id, before, before]);
  ctx.body = { code: 0, data: rows };
}

export async function getSignInStatus(ctx: Context) {
  const userId = ctx.state.user.id;
  const today = chinaDate();
  const config = await getConfigs();
  const rewardPoints = Math.max(0, Math.floor(Number(config.SIGNIN_REWARD_POINTS || 0)));

  const rows: any = await query(
    'SELECT sign_date FROM t_user_sign_in WHERE user_id = ? ORDER BY sign_date DESC LIMIT 40',
    [userId]
  );
  const dateStrings = rows.map((r: any) => {
    if (r.sign_date instanceof Date) return chinaDate(r.sign_date);
    return String(r.sign_date).slice(0, 10);
  });
  const dateSet = new Set<string>(dateStrings);

  const isSignedToday = dateSet.has(today);
  let continuousDays = 0;
  let checkDate = new Date(Date.parse(`${today}T00:00:00+08:00`));
  if (!isSignedToday) {
    checkDate = new Date(checkDate.getTime() - 86400000);
  }
  while (dateSet.has(chinaDate(checkDate))) {
    continuousDays++;
    checkDate = new Date(checkDate.getTime() - 86400000);
  }

  ctx.body = {
    code: 0,
    msg: 'ok',
    data: {
      is_signed_today: isSignedToday,
      continuous_days: continuousDays,
      reward_points: rewardPoints,
      today
    }
  };
}

export async function doSignIn(ctx: Context) {
  const userId = ctx.state.user.id;
  const today = chinaDate();

  const result = await withTransaction(async conn => {
    const [lockedUser]: any = await conn.execute('SELECT id, is_member FROM t_user WHERE id = ? FOR UPDATE', [userId]);
    requireValue(lockedUser.length > 0, '用户不存在', 404);
    requireValue(Number(lockedUser[0].is_member) === 1, '注册成为会员后即可每日签到领积分', 403);

    const [existing]: any = await conn.execute(
      'SELECT id FROM t_user_sign_in WHERE user_id = ? AND sign_date = ? FOR UPDATE',
      [userId, today]
    );
    requireValue(!existing.length, '今日已完成签到，明天再来领积分吧', 409);

    const config = await getConfigs(conn);
    const rewardPoints = Math.max(0, Math.floor(Number(config.SIGNIN_REWARD_POINTS || 0)));

    try {
      await conn.execute(
        'INSERT INTO t_user_sign_in (user_id, sign_date, points_reward) VALUES (?, ?, ?)',
        [userId, today, rewardPoints]
      );
    } catch (err: any) {
      if (err?.code === 'ER_DUP_ENTRY') requireValue(false, '今日已完成签到，明天再来领积分吧', 409);
      throw err;
    }

    if (rewardPoints > 0) {
      await creditReward(conn, userId, 'NORMAL_POINT', rewardPoints, 'SIGN_IN', null, '每日签到赠送普通积分');
    }

    const [userRows]: any = await conn.execute(
      'SELECT normal_points FROM t_user WHERE id = ?',
      [userId]
    );

    const [history]: any = await conn.execute(
      'SELECT sign_date FROM t_user_sign_in WHERE user_id = ? ORDER BY sign_date DESC LIMIT 40',
      [userId]
    );
    const dateStrings = history.map((r: any) => {
      if (r.sign_date instanceof Date) return chinaDate(r.sign_date);
      return String(r.sign_date).slice(0, 10);
    });
    const dateSet = new Set<string>(dateStrings);
    let continuousDays = 0;
    let checkDate = new Date(Date.parse(`${today}T00:00:00+08:00`));
    while (dateSet.has(chinaDate(checkDate))) {
      continuousDays++;
      checkDate = new Date(checkDate.getTime() - 86400000);
    }

    return {
      points_earned: rewardPoints,
      continuous_days: continuousDays,
      total_normal_points: Number(userRows[0]?.normal_points || 0),
      is_signed_today: true
    };
  });

  ctx.body = {
    code: 0,
    msg: result.points_earned > 0 ? `签到成功，已赠送 ${result.points_earned} 积分` : '签到成功',
    data: result
  };
}
