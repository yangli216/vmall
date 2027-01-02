const { test } = require('node:test');
const assert = require('node:assert/strict');
const db = require('../dist/db');
const wechatCode = require('../dist/services/wechat-code');
const { DEFAULT_CONFIG } = require('../dist/services/config');
const userCtrl = require('../dist/controllers/user');

function createHarness(initialUsers, opts = {}) {
  const users = initialUsers.map(u => ({ ...u }));
  const origQuery = db.query;
  const origWithTx = db.withTransaction;
  const origResolveWxPhone = wechatCode.resolveWechatPhoneNumber;

  const exec = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('SELECT u.*, r.invite_code AS referrer_code')) {
      const u = users.find(x => x.id === params[0]);
      return [[u ? { ...u, bound_phone: u.phone || null, referrer_code: null, referrer_name: null } : undefined].filter(Boolean)];
    }
    if (q.startsWith('SELECT * FROM t_user WHERE id = ?')) {
      const u = users.find(x => x.id === params[0]);
      return [[u ? { ...u } : undefined].filter(Boolean)];
    }
    if (q.startsWith('SELECT id FROM t_user WHERE phone = ? AND id != ?')) {
      const found = users.filter(x => x.phone === params[0] && x.id !== params[1]).map(x => ({ id: x.id }));
      return [found.slice(0, 1)];
    }
    if (q.startsWith('SELECT config_key')) {
      const cfg = { ...DEFAULT_CONFIG, MEMBER_ENTRY_MODE: 'FREE', REGISTER_BONUS_POINTS: '0' };
      return [Object.entries(cfg).map(([config_key, config_value]) => ({ config_key, config_value }))];
    }
    if (q.startsWith('UPDATE t_user SET ')) {
      if (opts.forceDupEntry) {
        const err = new Error('Duplicate entry');
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      const userId = params[params.length - 1];
      const u = users.find(x => x.id === userId);
      assert.ok(u, `User ${userId} should exist`);
      const setClause = q.slice('UPDATE t_user SET '.length, q.indexOf(' WHERE id = ?'));
      const parts = setClause.split(',').map(s => s.trim());
      let pIdx = 0;
      for (const part of parts) {
        const [col, val] = part.split('=').map(s => s.trim());
        if (val === '?') {
          u[col] = params[pIdx++];
        } else if (/^\d+$/.test(val)) {
          u[col] = Number(val);
        } else if (val.startsWith("'") && val.endsWith("'")) {
          u[col] = val.slice(1, -1);
        }
      }
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unexpected SQL: ${q}`);
  };

  db.query = async (sql, params = []) => {
    const [rows] = await exec(sql, params);
    return rows;
  };
  db.withTransaction = async fn => fn({ execute: exec });
  if (opts.wxPhone) {
    wechatCode.resolveWechatPhoneNumber = async () => opts.wxPhone;
  }

  return {
    users,
    restore() {
      db.query = origQuery;
      db.withTransaction = origWithTx;
      wechatCode.resolveWechatPhoneNumber = origResolveWxPhone;
    }
  };
}

function makeCtx(userId, body = {}) {
  return {
    state: { user: { id: userId, is_admin: 0 } },
    request: { body },
    body: null
  };
}

test('updateProfile blocks duplicate phones across users while allowing self-save and clearing', async () => {
  const h = createHarness([
    { id: 1, openid: 'wx-1', phone: '13800138000', nickname: '用户1', avatar_url: '', is_member: 0 },
    { id: 2, openid: 'wx-2', phone: '', nickname: '用户2', avatar_url: '', is_member: 0 }
  ]);
  try {
    // Another user cannot bind a phone already bound by user 1 (even if user 1 is non-member)
    await assert.rejects(
      () => userCtrl.updateProfile(makeCtx(2, { phone: '13800138000' })),
      err => err.status === 409 && /已被其他账号绑定/.test(err.message)
    );
    assert.equal(h.users[1].phone, '');

    // User 1 can re-save their own phone
    const selfCtx = makeCtx(1, { nickname: '新名字', phone: '13800138000' });
    await userCtrl.updateProfile(selfCtx);
    assert.equal(selfCtx.body.code, 0);
    assert.equal(h.users[0].nickname, '新名字');

    // User 1 clears their phone -> User 2 can now bind it
    await userCtrl.updateProfile(makeCtx(1, { phone: '' }));
    assert.equal(h.users[0].phone, '');
    await userCtrl.updateProfile(makeCtx(2, { phone: '13800138000' }));
    assert.equal(h.users[1].phone, '13800138000');
  } finally {
    h.restore();
  }
});

test('bindWechatPhone blocks duplicate phone already bound to another user', async () => {
  const h = createHarness(
    [
      { id: 1, openid: 'wx-1', phone: '13900139000', is_member: 1 },
      { id: 2, openid: 'wx-2', phone: '', is_member: 0 }
    ],
    { wxPhone: '13900139000' }
  );
  try {
    await assert.rejects(
      () => userCtrl.bindWechatPhone(makeCtx(2, { code: 'wx-code' })),
      err => err.status === 409 && /已被其他账号绑定/.test(err.message)
    );
    assert.equal(h.users[1].phone, '');

    // Same user re-binding their own WeChat phone succeeds
    const ownCtx = makeCtx(1, { code: 'wx-code' });
    await userCtrl.bindWechatPhone(ownCtx);
    assert.equal(ownCtx.body.code, 0);
    assert.equal(ownCtx.body.data.phone, '13900139000');
  } finally {
    h.restore();
  }
});

test('activateFreeMembership blocks phone bound by any other user including non-members', async () => {
  const h = createHarness([
    { id: 1, openid: 'wx-1', phone: '13700137000', is_member: 0, register_bonus_granted: 0 },
    { id: 2, openid: 'wx-2', phone: '', is_member: 0, register_bonus_granted: 0 }
  ]);
  try {
    await assert.rejects(
      () => userCtrl.activateFreeMembership(makeCtx(2, { phone: '13700137000' })),
      err => err.status === 409 && /已被其他账号绑定/.test(err.message)
    );
    assert.equal(h.users[1].is_member, 0);
    assert.equal(h.users[1].phone, '');

    // User 2 can register with an unused phone
    const okCtx = makeCtx(2, { phone: '13700137001' });
    await userCtrl.activateFreeMembership(okCtx);
    assert.equal(okCtx.body.code, 0);
    assert.equal(h.users[1].is_member, 1);
    assert.equal(h.users[1].phone, '13700137001');
  } finally {
    h.restore();
  }
});

test('ER_DUP_ENTRY from database unique constraint is translated to 409 business error', async () => {
  const h = createHarness(
    [{ id: 1, openid: 'wx-1', phone: '', is_member: 0, register_bonus_granted: 0 }],
    { forceDupEntry: true, wxPhone: '13600136000' }
  );
  try {
    await assert.rejects(
      () => userCtrl.updateProfile(makeCtx(1, { phone: '13600136000' })),
      err => err.status === 409 && /已被其他账号绑定/.test(err.message)
    );
    await assert.rejects(
      () => userCtrl.bindWechatPhone(makeCtx(1, { code: 'wx-code' })),
      err => err.status === 409 && /已被其他账号绑定/.test(err.message)
    );
    await assert.rejects(
      () => userCtrl.activateFreeMembership(makeCtx(1, { phone: '13600136000' })),
      err => err.status === 409 && /已被其他账号绑定/.test(err.message)
    );
  } finally {
    h.restore();
  }
});

test('getOrCreateCurrentUser omits internal bound_phone helper column and sanitizes legacy temp avatar URLs', async () => {
  const h = createHarness([
    {
      id: 1, openid: 'wx-1', phone: '13800138000', nickname: '测试',
      avatar_url: 'wxfile://tmp/old-avatar.png',
      member_source: 'FREE', forfeited_red_rewards: 0,
      red_packet_points: 0, wallet_balance: 0, total_consume_amount: 0
    }
  ]);
  try {
    const ctx = makeCtx(1);
    await userCtrl.getOrCreateCurrentUser(ctx);
    assert.equal(ctx.body.code, 0);
    assert.equal(ctx.body.data.phone, '13800138000');
    assert.equal(ctx.body.data.avatar_url, '');
    assert.equal('bound_phone' in ctx.body.data, false);
  } finally {
    h.restore();
  }
});

test('updateProfile and activateFreeMembership reject temporary local avatar paths and accept cloud/https URLs', async () => {
  const h = createHarness([
    { id: 1, openid: 'wx-1', phone: '', nickname: '用户1', avatar_url: '', is_member: 0, register_bonus_granted: 0 }
  ]);
  try {
    for (const badAvatar of ['wxfile://tmp_123.jpg', 'http://tmp/avatar.jpg', 'http://example.com/a.jpg']) {
      await assert.rejects(
        () => userCtrl.updateProfile(makeCtx(1, { avatar_url: badAvatar })),
        err => err.status === 400 && /云端图片地址/.test(err.message)
      );
      await assert.rejects(
        () => userCtrl.activateFreeMembership(makeCtx(1, { phone: '13800138001', avatar_url: badAvatar })),
        err => err.status === 400 && /云端图片地址/.test(err.message)
      );
    }

    await userCtrl.updateProfile(makeCtx(1, { avatar_url: 'cloud://env.bucket/avatars/' + 'a'.repeat(64) + '.jpg' }));
    assert.ok(h.users[0].avatar_url.startsWith('cloud://'));

    await userCtrl.activateFreeMembership(makeCtx(1, { phone: '13800138001', avatar_url: 'https://example.com/avatar.jpg' }));
    assert.equal(h.users[0].avatar_url, 'https://example.com/avatar.jpg');
  } finally {
    h.restore();
  }
});
