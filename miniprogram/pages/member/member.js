const app = getApp();
const addressUtil = require('../../utils/address');
const { payRecharge } = require('../../utils/payment');

Page({
  data: {
    loading: false,
    userInfo: { nickname: '食客', normal_points: 0, red_packet_points: '0.00', wallet_balance: '0.00' },
    isMember: false,
    progressPercent: 0,
    config: { MEMBER_ENTRY_MODE: 'FREE', MEMBER_ENTRY_THRESHOLD: '68.00', COMMISSION_RATE: '0.03', REGISTER_BONUS_POINTS: '20', RECHARGE_ENABLED: '0' },
    commissionRatePercent: 3,
    rechargeEnabled: false,
    hasWalletBalance: false,
    error: '',
    localDevelopment: false,
    switchingTestAccount: false,
    showTimelineGuide: false,

    // 每日签到
    signInInfo: { is_signed_today: false, continuous_days: 0, reward_points: 10 },
    signingIn: false,

    // 每月抽奖（翻牌）
    lotteryInfo: { enabled: false, draw_month: '', has_drawn: false, drawn_record: null, prizes: [] },
    lotteryCards: [],
    showLotteryModal: false,
    lotteryDrawing: false,
    lotteryFlippingIndex: -1,

    // 固定档位充值
    showRechargeModal: false,
    rechargeTiers: [],
    selectedRechargeTierId: '',
    selectedRechargeAmount: '',
    rechargeSubmitting: false,

    // 微信资料授权与会员注册弹窗
    showProfileModal: false,
    editAvatarUrl: '',
    editNickname: '',
    editPhone: '',
    wxPhoneLoading: false,
    profileSubmitting: false,

    // 配送地址管理
    showAddressModal: false,
    showAddressEditModal: false,
    addressList: [],
    defaultAddressSummary: '',
    addressForm: { id: '', name: '', phone: '', area: '', detail: '', is_default: false },
    addressSaving: false
  },

  onShow() {
    this.setData({
      localDevelopment: app.globalData.allowLocalDev === true && app.globalData.runtimeVersion === 'develop'
    });
    this.loadData().then(() => {
      if (app.globalData && app.globalData.openRegisterModal) {
        app.globalData.openRegisterModal = false;
        if (!this.data.isMember && this.data.config.MEMBER_ENTRY_MODE === 'FREE') {
          this.openRegisterModal();
        }
      }
    });
    this.refreshAddressSummary();
    if (app.globalData && app.globalData.openAddressManager) {
      app.globalData.openAddressManager = false;
      this.openAddressManager();
    }
  },

  onPullDownRefresh() {
    Promise.all([this.loadData(), Promise.resolve(this.refreshAddressSummary())])
      .finally(() => wx.stopPullDownRefresh());
  },

  refreshAddressSummary() {
    const list = addressUtil.getAddressList();
    const def = addressUtil.getDefaultAddress();
    let summary = '管理周边自送地址，支持微信一键导入';
    if (def) {
      summary = `${def.name} ${def.phone ? def.phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') : ''} · ${def.detail || '待补充详细门牌'}`;
    }
    this.setData({ addressList: list, defaultAddressSummary: summary });
  },

  async switchTestAccount(event) {
    if (!this.data.localDevelopment || this.data.switchingTestAccount) return;
    this.setData({ switchingTestAccount: true });
    try {
      const result = await app.api('/api/dev/accounts');
      const openid = event && event.currentTarget && event.currentTarget.dataset.openid;
      const account = result.accounts.find(x => x.openid === openid);
      if (!account) return;
      wx.setStorageSync('pandou_local_user_openid', account.openid);
      app.globalData.devOpenid = account.openid;
      app.globalData.userInfo = null;
      wx.removeStorageSync('pandou_pending_referrer');
      wx.reLaunch({ url: '/pages/member/member' });
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
    } finally {
      this.setData({ switchingTestAccount: false });
    }
  },

  async loadData() {
    this.setData({ loading: true, error: '' });
    try {
      const [u, c, signRes, lotteryRes] = await Promise.all([
        app.api('/api/user/info'),
        app.api('/api/config/all'),
        app.api('/api/user/signin-status').catch(() => null),
        app.api('/api/lottery/status').catch(() => null)
      ]);
      const threshold = Number(c.MEMBER_ENTRY_THRESHOLD), total = Number(u.total_consumption);
      const nextLottery = lotteryRes || this.data.lotteryInfo;
      this.setData({
        userInfo: u,
        isMember: u.is_member === 1,
        config: c,
        commissionRatePercent: Math.round(Number(c.COMMISSION_RATE || 0) * 100),
        rechargeEnabled: c.RECHARGE_ENABLED === '1',
        hasWalletBalance: Number(u.wallet_balance || 0) > 0,
        progressPercent: threshold > 0 ? Math.min(100, Math.floor(total / threshold * 100)) : 100,
        signInInfo: signRes || this.data.signInInfo,
        lotteryInfo: nextLottery,
        lotteryCards: this.buildLotteryCards(nextLottery, this._pickedLotteryCardIndex)
      });
    } catch (error) {
      this.setData({ error: error.message });
      wx.showToast({ title: error.message, icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  },

  requireMemberForActivity(actionText) {
    if (this.data.isMember) return true;
    wx.showToast({ title: `成为会员后即可${actionText}`, icon: 'none' });
    if (this.data.config && this.data.config.MEMBER_ENTRY_MODE === 'FREE') {
      this.openRegisterModal();
    }
    return false;
  },

  async handleDailySignIn() {
    if (!this.requireMemberForActivity('每日签到领积分')) return;
    if (this.data.signingIn || this.data.signInInfo.is_signed_today) return;
    this.setData({ signingIn: true });
    try {
      const res = await app.api('/api/user/signin', 'POST', {});
      wx.showToast({
        title: res.points_earned > 0 ? `🎉 签到成功 +${res.points_earned}分` : '🎉 签到成功',
        icon: 'success',
        duration: 2500
      });
      this.setData({
        'signInInfo.is_signed_today': true,
        'signInInfo.continuous_days': res.continuous_days,
        'userInfo.normal_points': res.total_normal_points
      });
      this.loadData();
    } catch (err) {
      wx.showToast({
        title: err.message || '签到失败',
        icon: 'none'
      });
    } finally {
      this.setData({ signingIn: false });
    }
  },

  // 打开会员注册/微信资料授权弹窗
  openRegisterModal() {
    const u = this.data.userInfo || {};
    this.setData({
      showProfileModal: true,
      editAvatarUrl: u.avatar_url || '',
      editNickname: (u.nickname && u.nickname !== '潘小兜客官' && u.nickname !== '食客') ? u.nickname : '',
      editPhone: u.phone || ''
    });
  },

  closeProfileModal() {
    if (this.data.profileSubmitting) return;
    this.setData({ showProfileModal: false });
  },
  preventTouchMove() {},
  stopBubble() {},

  // 微信原生选择头像
  onChooseAvatar(e) {
    const avatarUrl = e && e.detail && e.detail.avatarUrl;
    if (avatarUrl) {
      this.setData({ editAvatarUrl: avatarUrl });
    }
  },

  onNicknameChange(e) {
    this.setData({ editNickname: (e.detail.value || '').trim() });
  },

  onNicknameBlur(e) {
    this.setData({ editNickname: (e.detail.value || '').trim() });
  },

  onPhoneInput(e) {
    this.setData({ editPhone: (e.detail.value || '').trim() });
  },

  resolvePhoneAuthError(detail) {
    const errMsg = String((detail && detail.errMsg) || '').toLowerCase();
    const errno = Number(detail && detail.errno);
    if (errMsg.includes('deny') || errMsg.includes('cancel')) {
      return '已取消微信授权，可在下方手动输入手机号';
    }
    if (errMsg.includes('no permission') || errMsg.includes('not verified') || errno === 1400001 || errno === 104) {
      return '当前小程序暂未开通微信手机号权限，请先手动输入手机号';
    }
    return '微信授权未成功，请手动输入手机号';
  },

  async onOneTapRegisterPhone(e) {
    if (this.data.wxPhoneLoading || this.data.profileSubmitting) return;
    const detail = (e && e.detail) || {};
    const code = detail.code;
    if (!code) {
      wx.showToast({ title: this.resolvePhoneAuthError(detail), icon: 'none', duration: 2800 });
      return;
    }
    this.setData({ wxPhoneLoading: true, profileSubmitting: true });
    try {
      const regRes = await app.api('/api/user/activate-free', 'POST', { phone_code: code });
      const toastTitle = (regRes && regRes.bonus_points > 0)
        ? `🎉 注册成功，赠${regRes.bonus_points}积分`
        : '🎉 会员注册成功';
      wx.showToast({ title: toastTitle, icon: 'success' });
      this.setData({ showProfileModal: false });
      await this.loadData();
    } catch (err) {
      wx.showToast({ title: err.message || '快捷授权暂不可用，请手动输入手机号', icon: 'none', duration: 2800 });
    } finally {
      this.setData({ wxPhoneLoading: false, profileSubmitting: false });
    }
  },

  async onGetPhoneNumber(e) {
    const detail = (e && e.detail) || {};
    const code = detail.code;
    if (!code) {
      wx.showToast({ title: this.resolvePhoneAuthError(detail), icon: 'none', duration: 2800 });
      return;
    }
    this.setData({ wxPhoneLoading: true });
    try {
      const res = await app.api('/api/user/wx-phone', 'POST', { code });
      if (res && res.phone) {
        this.setData({ editPhone: res.phone });
        wx.showToast({ title: '手机号获取成功', icon: 'success' });
      }
    } catch (err) {
      wx.showToast({ title: err.message || '请手工输入11位手机号', icon: 'none', duration: 2800 });
    } finally {
      this.setData({ wxPhoneLoading: false });
    }
  },

  onAvatarImageError() {
    this.setData({ 'userInfo.avatar_url': '' });
  },

  async uploadAvatarIfNeeded(localPath) {
    if (!localPath) return { url: '', skipped: false };
    if (/^(https:\/\/|cloud:\/\/)/.test(localPath)) return { url: localPath, skipped: false };
    try {
      if (typeof wx.compressImage !== 'function' || typeof wx.getFileSystemManager !== 'function') {
        return { url: '', skipped: true };
      }
      const fs = wx.getFileSystemManager();
      let pickedPath = '';
      for (const quality of [75, 55]) {
        const compressed = await new Promise((resolve, reject) => wx.compressImage({
          src: localPath, quality, compressedWidth: 256, compressedHeight: 256, success: resolve, fail: reject
        }));
        const stat = await new Promise((resolve, reject) => fs.stat({ path: compressed.tempFilePath, success: resolve, fail: reject }));
        if (stat.stats && Number.isSafeInteger(stat.stats.size) && stat.stats.size > 0 && stat.stats.size <= 64 * 1024) {
          pickedPath = compressed.tempFilePath;
          break;
        }
      }
      if (!pickedPath) return { url: '', skipped: true };
      const file = await new Promise((resolve, reject) => fs.readFile({ filePath: pickedPath, encoding: 'base64', success: resolve, fail: reject }));
      if (!file || typeof file.data !== 'string' || !file.data.length) return { url: '', skipped: true };
      const res = await app.api('/api/user/avatar', 'POST', { base64: file.data });
      if (res && typeof res.file_id === 'string' && /^(https:\/\/|cloud:\/\/)/.test(res.file_id)) {
        return { url: res.file_id, skipped: false };
      }
      return { url: '', skipped: true };
    } catch (err) {
      return { url: '', skipped: true };
    }
  },

  // 提交个人资料并注册/激活会员
  async submitProfileAndRegister() {
    if (this.data.profileSubmitting) return;
    const nickname = this.data.editNickname || '临安街坊';
    const rawAvatarUrl = this.data.editAvatarUrl || '';
    const phone = (this.data.editPhone || '').trim();
    const registeringMember = !this.data.isMember && this.data.config.MEMBER_ENTRY_MODE === 'FREE';

    if (registeringMember && !/^1[3-9]\d{9}$/.test(phone)) {
      return wx.showToast({ title: '请授权或填写11位手机号完成注册', icon: 'none' });
    }
    if (phone && !/^1[3-9]\d{9}$/.test(phone)) {
      return wx.showToast({ title: '请输入正确的11位手机号', icon: 'none' });
    }

    this.setData({ profileSubmitting: true });
    try {
      const avatarResult = await this.uploadAvatarIfNeeded(rawAvatarUrl);
      const avatarUrl = avatarResult.url;
      let toastTitle = avatarResult.skipped ? '资料已保存（暂用默认头像）' : '保存成功';
      if (registeringMember) {
        const regPayload = { phone };
        if (this.data.editNickname) regPayload.nickname = this.data.editNickname;
        if (avatarUrl) regPayload.avatar_url = avatarUrl;
        const regRes = await app.api('/api/user/activate-free', 'POST', regPayload);
        if (regRes && regRes.bonus_points > 0) {
          toastTitle = `🎉 注册成功，赠${regRes.bonus_points}积分`;
        } else {
          toastTitle = '🎉 会员注册成功';
        }
      } else {
        const payload = { nickname };
        if (avatarUrl) payload.avatar_url = avatarUrl;
        if (phone) payload.phone = phone;
        await app.api('/api/user/update-profile', 'POST', payload);
      }

      wx.showToast({ title: toastTitle, icon: avatarResult.skipped ? 'none' : 'success' });
      this.setData({ showProfileModal: false });
      await this.loadData();
    } catch (err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    } finally {
      this.setData({ profileSubmitting: false });
    }
  },

  // ---------------- 每月幸运翻牌 ----------------
  buildLotteryCards(info, pickedCardIndex, revealOthers = true) {
    const prizes = (info && Array.isArray(info.prizes)) ? info.prizes : [];
    if (!prizes.length) return [];
    if (!info.has_drawn || !info.drawn_record) {
      return prizes.map((_, idx) => ({ cardIndex: idx, flipped: false, won: false, name: '', probability: 0 }));
    }
    const wonPrizeIndex = Number(info.drawn_record.prize_index || 0);
    const wonPrize = prizes[wonPrizeIndex] || {
      name: info.drawn_record.prize_label,
      points: info.drawn_record.points_reward,
      probability: 0
    };
    const others = prizes.filter((_, idx) => idx !== wonPrizeIndex);
    const targetPos = (typeof pickedCardIndex === 'number' && pickedCardIndex >= 0 && pickedCardIndex < prizes.length)
      ? pickedCardIndex
      : (wonPrizeIndex >= 0 && wonPrizeIndex < prizes.length ? wonPrizeIndex : 0);
    let otherCursor = 0;
    return prizes.map((_, idx) => {
      if (idx === targetPos) {
        return {
          cardIndex: idx,
          flipped: true,
          won: true,
          name: info.drawn_record.prize_label || wonPrize.name,
          probability: wonPrize.probability || 0
        };
      }
      const p = others[otherCursor++] || { name: '', probability: 0 };
      return {
        cardIndex: idx,
        flipped: revealOthers,
        won: false,
        name: p.name,
        probability: p.probability || 0
      };
    });
  },

  async openLotteryModal() {
    if (!this.requireMemberForActivity('参与每月翻牌抽奖')) return;
    this.setData({
      showLotteryModal: true,
      lotteryCards: this.buildLotteryCards(this.data.lotteryInfo, this._pickedLotteryCardIndex)
    });
    try {
      const status = await app.api('/api/lottery/status');
      if (status) {
        this.setData({
          lotteryInfo: status,
          lotteryCards: this.buildLotteryCards(status, this._pickedLotteryCardIndex)
        });
      }
    } catch (err) {}
  },

  closeLotteryModal() {
    if (this.data.lotteryDrawing) return;
    this.setData({ showLotteryModal: false, lotteryFlippingIndex: -1 });
  },

  handleFlipCard(e) {
    const idx = Number(e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.index : -1);
    return this.handleDrawLottery(idx);
  },

  async handleDrawLottery(cardIndex) {
    if (!this.requireMemberForActivity('参与每月翻牌抽奖')) return;
    const info = this.data.lotteryInfo || {};
    if (this.data.lotteryDrawing || info.has_drawn || !info.enabled) return;
    const count = (info.prizes && info.prizes.length) || 6;
    const picked = (typeof cardIndex === 'number' && Number.isInteger(cardIndex) && cardIndex >= 0 && cardIndex < count)
      ? cardIndex
      : Math.floor(Math.random() * count);
    this._pickedLotteryCardIndex = picked;
    this.setData({ lotteryDrawing: true, lotteryFlippingIndex: picked });
    try {
      const res = await app.api('/api/lottery/draw', 'POST', {});
      const nextInfo = Object.assign({}, info, {
        has_drawn: true,
        drawn_record: {
          prize_index: res.prize_index,
          prize_label: res.prize_label,
          points_reward: res.points_reward
        }
      });
      // 第一步：先翻开用户选中的那张牌
      this.setData({
        lotteryFlippingIndex: -1,
        lotteryInfo: nextInfo,
        lotteryCards: this.buildLotteryCards(nextInfo, picked, false),
        'userInfo.normal_points': res.total_normal_points
      });
      wx.showToast({
        title: res.points_reward > 0 ? `🎉 翻中${res.prize_label}` : `${res.prize_label}`,
        icon: res.points_reward > 0 ? 'success' : 'none',
        duration: 2500
      });
      // 第二步：短暂停顿后翻开其余底牌揭晓奖池
      await new Promise(resolve => setTimeout(resolve, 420));
      this.setData({
        lotteryCards: this.buildLotteryCards(nextInfo, picked, true)
      });
      this.loadData();
    } catch (err) {
      this._pickedLotteryCardIndex = undefined;
      this.setData({ lotteryFlippingIndex: -1 });
      wx.showToast({ title: err.message || '翻牌失败', icon: 'none' });
    } finally {
      this.setData({ lotteryDrawing: false });
    }
  },

  // ---------------- 固定档位充值 ----------------
  async openRechargeModal() {
    if (!this.data.config || this.data.config.RECHARGE_ENABLED !== '1') {
      wx.showToast({ title: '会员储值功能暂未开放', icon: 'none' });
      return;
    }
    if (!this.requireMemberForActivity('储值充值送积分')) return;
    this.setData({ showRechargeModal: true });
    try {
      const res = await app.api('/api/recharge/tiers');
      const tiers = (res && res.tiers) || [];
      const first = tiers[0] || null;
      const current = tiers.find(t => t.id === this.data.selectedRechargeTierId) || first;
      this._rechargeRequestId = null;
      this._rechargeRequestTier = null;
      this.setData({
        rechargeTiers: tiers,
        selectedRechargeTierId: current ? current.id : '',
        selectedRechargeAmount: current ? current.amount : '',
        'userInfo.wallet_balance': res.wallet_balance || this.data.userInfo.wallet_balance,
        'userInfo.normal_points': res.normal_points !== undefined ? res.normal_points : this.data.userInfo.normal_points
      });
    } catch (err) {
      wx.showToast({ title: err.message || '加载充值档位失败', icon: 'none' });
    }
  },

  closeRechargeModal() {
    if (this.data.rechargeSubmitting) return;
    this.setData({ showRechargeModal: false });
  },

  selectRechargeTier(e) {
    if (this.data.rechargeSubmitting) return;
    const id = e.currentTarget.dataset.id;
    const tier = (this.data.rechargeTiers || []).find(t => t.id === id);
    if (!tier) return;
    if (this._rechargeRequestTier !== id) {
      this._rechargeRequestId = null;
      this._rechargeRequestTier = id;
    }
    this.setData({ selectedRechargeTierId: tier.id, selectedRechargeAmount: tier.amount });
  },

  async submitRecharge() {
    if (!this.requireMemberForActivity('储值充值送积分')) return;
    if (this.data.rechargeSubmitting || !this.data.selectedRechargeTierId) return;
    const tierId = this.data.selectedRechargeTierId;
    if (!this._rechargeRequestId || this._rechargeRequestTier !== tierId) {
      this._rechargeRequestTier = tierId;
      this._rechargeRequestId = 'rch_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
    }
    this.setData({ rechargeSubmitting: true });
    try {
      const created = await app.api('/api/recharge/create', 'POST', {
        tier_id: tierId,
        request_id: this._rechargeRequestId
      });
      const paid = await payRecharge(created.recharge_id);
      this._rechargeRequestId = null;
      this._rechargeRequestTier = null;
      if (paid && paid.confirmed) {
        wx.showToast({
          title: created.bonus_points > 0 ? `充值成功，赠${created.bonus_points}积分` : '充值成功',
          icon: 'success',
          duration: 2500
        });
        this.setData({ showRechargeModal: false });
        await this.loadData();
      } else {
        wx.showToast({ title: '支付结果确认中，请稍后刷新', icon: 'none' });
      }
    } catch (err) {
      wx.showToast({ title: err.message || '充值未完成', icon: 'none' });
    } finally {
      this.setData({ rechargeSubmitting: false });
    }
  },

  // 快捷免费开通会员
  async activateFreeMember() {
    this.openRegisterModal();
  },

  confirmExitMember() {
    wx.showModal({
      title: '确认退出会员？',
      content: `退出后恢复原价，停止推荐奖励；现有红包余额 ¥${this.data.userInfo.red_packet_points} 将清零，普通积分保留。请先处理完进行中的订单，退出后不会自动再次入会。`,
      confirmText: '确认退出',
      success: async r => {
        if (!r.confirm) return;
        try {
          await app.api('/api/user/exit-member', 'POST', { confirm_clear_red: true });
          await this.loadData();
        } catch (error) {
          wx.showToast({ title: error.message, icon: 'none' });
        }
      }
    });
  },

  // ---------------- 配送地址自行维护 ----------------
  openAddressManager() {
    wx.navigateTo({ url: '/pages/address/address?mode=manage' });
  },

  // ---------------- 其他操作 ----------------
  contactShop() {
    if (this.data.config.DELIVERY_PERSON_PHONE) wx.makePhoneCall({ phoneNumber: this.data.config.DELIVERY_PERSON_PHONE });
  },
  copyShopAddress() {
    require('../../utils/copy-address').copyAddress(this.data.config.WORKSHOP_ADDRESS);
  },
  navToPromote() { wx.switchTab({ url: '/pages/promote/promote' }); },
  navToAdmin() { wx.navigateTo({ url: '/pages/admin/admin' }); },
  onAvatarSecretTap() {},
  onSecretAdminTrigger() { if (this.data.userInfo.is_admin === 1) this.navToAdmin(); },
  showAccountFlows() { wx.navigateTo({ url: '/pages/account/account' }); },
  showPrivacy() { wx.navigateTo({ url: '/pages/privacy/privacy' }); },
  showRules() { wx.navigateTo({ url: '/pages/rules/rules' }); },

  onEditProfile() {
    this.openRegisterModal();
  },

  copyReferralCode() {
    const code = this.data.userInfo && this.data.userInfo.invite_code;
    if (!code) return wx.showToast({ title: '邀请码正在生成中', icon: 'none' });
    wx.setClipboardData({ data: code, success: () => wx.showToast({ title: '邀请码已复制', icon: 'success' }) });
  },
  showTimelineGuide() { this.setData({ showTimelineGuide: true }); },
  closeTimelineGuide() { this.setData({ showTimelineGuide: false }); },
  timelineGuideToPromote() { this.setData({ showTimelineGuide: false }); this.navToPromote(); },
  onShareAppMessage() {
    const code = this.data.isMember && this.data.userInfo && this.data.userInfo.invite_code;
    return {
      title: '潘小兜老卤 · 预约现做，会员享菜品专属价',
      path: code ? `/pages/index/index?referrer=${encodeURIComponent(code)}` : '/pages/index/index',
      imageUrl: '/images/logo/share-card-500x400.jpg'
    };
  },
  onShareTimeline() {
    const code = this.data.isMember && this.data.userInfo && this.data.userInfo.invite_code;
    return {
      title: '潘小兜老卤 · 预约现做，新鲜现卤到店自提或周边自送',
      query: code ? `referrer=${encodeURIComponent(code)}` : '',
      imageUrl: '/images/logo/share-timeline-300x300.jpg'
    };
  }
});
