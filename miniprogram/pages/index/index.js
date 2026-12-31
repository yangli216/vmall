const app = getApp();
const { payOrder } = require('../../utils/payment');
const {captureReferral} = require('../../utils/referral');
const addressUtil = require('../../utils/address');
Page({
  data: {
    deliveryType: 2, destAddress: '', receiverName: '', receiverPhone: '', deliveryArea: '', deliveryLat: null, deliveryLng: null,
    currentBatchText: '正在加载可预约批次', slots: [], slotIndex: 0, fullBatchText:'', deliveryAreas: [], config: {},
    categories: [{ id: 0, name: '全部卤味' }, { id: 1, name: '招牌必吃', iconNormal:'/images/category/cat_1.png',iconActive:'/images/category/cat_1_active.png' },
      { id: 2, name: '秘制酱牛肉',iconNormal:'/images/category/cat_2.png',iconActive:'/images/category/cat_2_active.png' },
      { id: 3, name: '麻辣鸭副件',iconNormal:'/images/category/cat_3.png',iconActive:'/images/category/cat_3_active.png' },
      { id: 4, name: '爽脆下酒菜',iconNormal:'/images/category/cat_4.png',iconActive:'/images/category/cat_4_active.png' },{id:5,name:'手工饮品'}],
    currentCatId: 0, allDishes: [], dishes: [], cart: {}, cartList: [], cartCount: 0, cartTotal: '0.00', isDrawerOpen: false,
    orderRemark: '', isMember: false, myReferralCode: '', userNormalPoints: 0, userRedPoints: '0.00', userWalletBalance: '0.00',
    canUseRedPoints: false, canUseNormalPoints: false, canUseWallet: false, normalPointsGap: 100, maxNormalPointsDeduct: 0,
    useNormalPoints: false, useRedPoints: false, useWalletBalance: false,
    inputRedAmount: '0.00', loadingProducts: true, productError: '', calcError: '', calcReady: false, calculating: false, submitting: false,
    redLimitPercent: 100, signInRewardPoints: 10, calcResult: {}, contactFormOpen: false,
    showAddressPicker: false, addressList: [],
    showContactModal: false, tempReceiverName: '', tempReceiverPhone: '',
    showDeliveryModal: false, showManualEdit: false,
    editReceiverName: '', editReceiverPhone: '', editDestAddress: '', editDeliveryArea: '', editAreaIndex: 0
  },
  onLoad(options) {
    captureReferral(options);
    this.syncSavedContact(true);
    const saved = wx.getStorageSync('pandou_cart');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) this.data.cart = saved;
  },
  onShow() { this.syncSavedContact();if(wx.getStorageSync('pandou_reorder')) { this.data.cart=wx.getStorageSync('pandou_cart') || {}; wx.removeStorageSync('pandou_reorder'); } this.refresh(); },
  syncSavedContact(force=false) {
    const revision=wx.getStorageSync('pandou_contact_revision') || '';
    if(!force && revision===this._contactRevision)return;
    this._contactRevision=revision;
    const contact=wx.getStorageSync('pandou_contact'),fields={};
    ['receiverName','receiverPhone','destAddress','deliveryArea'].forEach(key=>{fields[key]=contact && typeof contact[key]==='string'?contact[key]:'';});
    fields.deliveryLat = contact && typeof contact.deliveryLat === 'number' ? contact.deliveryLat : null;
    fields.deliveryLng = contact && typeof contact.deliveryLng === 'number' ? contact.deliveryLng : null;
    this.requestId=null;this.setData(fields);this.invalidateBill();
    if (this.data.isDrawerOpen && this.data.cartCount > 0) this.calculateBill();
  },
  onPullDownRefresh() { this.refresh().finally(() => wx.stopPullDownRefresh()); },
  async refresh() {
    if (this.data.submitting) return;
    const sequence = this.refreshSequence = (this.refreshSequence || 0) + 1;
    this.productSequence = (this.productSequence || 0) + 1;
    this.invalidateBill();
    this.setData({ loadingProducts: true, productError: '' });
    try {
      const results = await Promise.all([app.api('/api/batches'), app.api('/api/user/info'), app.api('/api/user/signin-status').catch(() => null), app.api('/api/categories').catch(() => null)]);
      if (sequence !== this.refreshSequence) return;
      const business = results[0], user = results[1], signRes = results[2], remoteCats = results[3], previous = this.data.slots[this.data.slotIndex];
      let slotIndex = previous ? business.slots.findIndex(s => s.date === previous.date && s.time === previous.time) : 0;
      if (slotIndex < 0) slotIndex = 0;
      const fullBatchText=(business.full_batch_labels || []).join('、');
      const iconMap = {
        1: { iconNormal: '/images/category/cat_1.png', iconActive: '/images/category/cat_1_active.png' },
        2: { iconNormal: '/images/category/cat_2.png', iconActive: '/images/category/cat_2_active.png' },
        3: { iconNormal: '/images/category/cat_3.png', iconActive: '/images/category/cat_3_active.png' },
        4: { iconNormal: '/images/category/cat_4.png', iconActive: '/images/category/cat_4_active.png' }
      };
      let nextCategories = this.data.categories;
      let nextCatId = this.data.currentCatId;
      if (Array.isArray(remoteCats) && remoteCats.length) {
        nextCategories = [{ id: 0, name: '全部卤味' }].concat(remoteCats.map(c => Object.assign({ id: c.id, name: c.name }, iconMap[c.id] || {})));
        if (nextCatId !== 0 && !nextCategories.some(c => c.id === nextCatId)) nextCatId = 0;
      }
      const normalPts = Math.max(0, Math.floor(Number(user.normal_points || 0)));
      const redPtsNum = Number(user.red_packet_points || 0);
      const walletNum = Number(user.wallet_balance || 0);
      const isMemberFlag = user.is_member === 1;
      const canUseRedPoints = isMemberFlag && redPtsNum > 0;
      const canUseNormalPoints = normalPts >= 100;
      const canUseWallet = walletNum > 0;
      this.setData({ slots: business.slots, slotIndex,fullBatchText, currentBatchText: business.slots[slotIndex] ? business.slots[slotIndex].label : fullBatchText ? '可预约批次已接满' : '当前暂无可预约批次',
        config: business.config, deliveryAreas: business.delivery_areas, redLimitPercent: Math.round(Number(business.config.RED_PACKET_MAX_DEDUCT_RATIO) * 100),
        isMember: isMemberFlag, myReferralCode: user.invite_code || '', userNormalPoints: normalPts, userRedPoints: user.red_packet_points, userWalletBalance: user.wallet_balance || '0.00',
        canUseRedPoints, canUseNormalPoints, canUseWallet,
        normalPointsGap: Math.max(0, 100 - normalPts),
        maxNormalPointsDeduct: Math.floor(normalPts / 100) * 5,
        useRedPoints: canUseRedPoints ? this.data.useRedPoints : false,
        useNormalPoints: canUseNormalPoints ? this.data.useNormalPoints : false,
        useWalletBalance: canUseWallet ? this.data.useWalletBalance : false,
        inputRedAmount: user.red_packet_points, isSignedToday: signRes ? Boolean(signRes.is_signed_today) : false,
        signInRewardPoints: signRes && signRes.reward_points !== undefined ? Number(signRes.reward_points) : Number(business.config.SIGNIN_REWARD_POINTS || 10),
        categories: nextCategories, currentCatId: nextCatId });
      const pending = wx.getStorageSync('pandou_pending_referrer');
      if (pending) {
        try { await app.api('/api/user/bind-referrer', 'POST', { invite_code: pending }); wx.removeStorageSync('pandou_pending_referrer'); wx.showToast({ title: '已绑定推荐好友', icon: 'success' }); }
        catch (error) { if ([400,403,409].includes(error.code)) wx.removeStorageSync('pandou_pending_referrer'); wx.showToast({ title: error.message, icon: 'none' }); }
      }
      if (sequence !== this.refreshSequence) return;
      await this.fetchProductList();
    } catch (error) {
      if (sequence !== this.refreshSequence) return;
      this.setData({ loadingProducts: false, productError: error.message, allDishes: [], dishes: [] });
    }
  },
  async fetchProductList() {
    const sequence = this.productSequence = (this.productSequence || 0) + 1;
    this.invalidateBill();
    this.setData({loadingProducts:true});
    const slot = this.data.slots[this.data.slotIndex];
    const query = slot ? `?batch_date=${slot.date}&batch_time=${slot.time}` : '';
    try {
      const list = await app.api('/api/products' + query);
      if (sequence !== this.productSequence) return;
      this.setData({ allDishes: list, loadingProducts: false, productError: '' });
      this.filterDishes();
      const cart = {};
      Object.keys(this.data.cart).forEach(id => {
        const dish = list.find(p => p.id === Number(id)), old = this.data.cart[id];
        if (dish && dish.status === 1 && dish.stock_qty > 0 && old && Number.isSafeInteger(old.quantity) && old.quantity > 0) cart[id] = { id: dish.id, dish, quantity: Math.min(old.quantity, dish.stock_qty, 99) };
      });
      this.updateCartState(cart);
    } catch (error) { if (sequence === this.productSequence) this.setData({ loadingProducts: false, productError: error.message, allDishes: [], dishes: [], calcReady: false }); }
  },
  invalidateBill() { this.calcSequence = (this.calcSequence || 0) + 1; this.setData({calcReady:false, calculating:false, calcResult:{}}); },
  changeSlot(e) { if(this.data.submitting)return; const index = Number(e.detail.value); if(!this.data.slots[index])return; this.setData({ slotIndex: index, currentBatchText: this.data.slots[index].label }); this.fetchProductList(); },
  filterDishes() { this.setData({ dishes: this.data.currentCatId === 0 ? this.data.allDishes : this.data.allDishes.filter(p => p.category_id === this.data.currentCatId) }); },
  selectCategory(e) { this.setData({ currentCatId: Number(e.currentTarget.dataset.id) }); this.filterDishes(); },
  changeDelType(e) { if(this.data.submitting)return; this.invalidateBill(); this.setData({ deliveryType: Number(e.currentTarget.dataset.type) }); if (this.data.isDrawerOpen) this.calculateBill(); },
  changeDrawerDelType(e) {
    if (this.data.submitting) return;
    const type = Number(e.currentTarget.dataset.type);
    if (this.data.deliveryType === type) return;
    this.invalidateBill();
    this.setData({ deliveryType: type });
    if (type === 1 && !this.data.destAddress) {
      const def = addressUtil.getDefaultAddress();
      if (def) {
        const address = def.detail || '';
        let matchedArea = '';
        if (def.area && this.data.deliveryAreas.includes(def.area)) {
          matchedArea = def.area;
        } else {
          matchedArea = this.data.deliveryAreas.find(a => address.includes(a)) || (this.data.deliveryAreas[0] || '');
        }
        this.setData({
          destAddress: address,
          receiverName: def.name || '',
          receiverPhone: def.phone || '',
          deliveryArea: matchedArea,
          deliveryLat: typeof def.latitude === 'number' ? def.latitude : null,
          deliveryLng: typeof def.longitude === 'number' ? def.longitude : null
        });
        this.saveContact();
      }
    }
    this.calculateBill();
  },
  updateCartState(cart) {
    this.invalidateBill();
    let count = 0, total = 0;
    const list = Object.keys(cart).map(id => cart[id]);
    list.forEach(item => { count += item.quantity; total += Math.round(Number(this.data.isMember ? item.dish.member_price : item.dish.origin_price) * 100) * item.quantity; });
    this.setData({ cart, cartList: list, cartCount: count, cartTotal: (total / 100).toFixed(2), calcReady: false });
    wx.setStorageSync('pandou_cart', cart);
    this.requestId = null;
    if (!count) this.setData({ isDrawerOpen: false }); else if (this.data.isDrawerOpen) this.calculateBill();
  },
  addToCart(e) {
    if (this.data.submitting || this.data.loadingProducts) return;
    const dish = e.currentTarget.dataset.dish, cart = Object.assign({}, this.data.cart), quantity = (cart[dish.id] ? cart[dish.id].quantity : 0) + 1;
    if (!this.data.slots.length || this.data.productError) return wx.showToast({ title: '当前不可下单，请刷新后再试', icon: 'none' });
    if (dish.status !== 1 || quantity > dish.stock_qty || quantity > 99) return wx.showToast({ title: '剩余份数不足', icon: 'none' });
    cart[dish.id] = { id: dish.id, dish, quantity }; this.updateCartState(cart);
  },
  decreaseCart(e) { if(this.data.submitting)return; const id = e.currentTarget.dataset.dish.id, cart = Object.assign({}, this.data.cart); if (!cart[id]) return; cart[id] = Object.assign({}, cart[id], { quantity: cart[id].quantity - 1 }); if (!cart[id].quantity) delete cart[id]; this.updateCartState(cart); },
  clearCart() { if(this.data.submitting)return; wx.showModal({ title: '清空购物车', content: '确认清空已选菜品？', success: r => { if (r.confirm && !this.data.submitting) this.updateCartState({}); } }); },
  openCheckoutSheet() {
    if (!this.data.cartCount || !this.data.slots.length) return wx.showToast({ title: '请先选择批次和菜品', icon: 'none' });
    if (this.data.deliveryType === 1 && !this.data.destAddress) {
      const def = addressUtil.getDefaultAddress();
      if (def) {
        const address = def.detail || '';
        const matchedArea = this.data.deliveryAreas.find(a => address.includes(a) || (def.area && def.area.includes(a))) || def.area || '';
        this.setData({
          destAddress: address,
          receiverName: def.name || '',
          receiverPhone: def.phone || '',
          deliveryArea: matchedArea,
          deliveryLat: typeof def.latitude === 'number' ? def.latitude : null,
          deliveryLng: typeof def.longitude === 'number' ? def.longitude : null
        });
        this.saveContact();
      }
    }
    this.setData({ isDrawerOpen: true });
    this.calculateBill();
  },
  closeCheckoutSheet() { if (!this.data.submitting) this.setData({ isDrawerOpen: false }); },
  editAddress() {
    if (this.data.submitting) return;
    this.openDeliveryModal();
  },
  openDeliveryModal() {
    if (this.data.submitting) return;
    if (this.data.deliveryType === 2) {
      this.openContactModal();
      return;
    }
    this.openAddressPicker();
  },
  openAddressPicker() {
    if (this.data.submitting) return;
    wx.navigateTo({ url: '/pages/address/address?mode=select' });
  },
  closeDeliveryModal() {
    this.setData({ showDeliveryModal: false, showAddressPicker: false, showManualEdit: false });
  },
  closeAddressPicker() {
    this.closeDeliveryModal();
  },
  openContactModal() {
    if (this.data.submitting) return;
    this.setData({
      showContactModal: true,
      tempReceiverName: this.data.receiverName || '',
      tempReceiverPhone: this.data.receiverPhone || ''
    });
  },
  closeContactModal() {
    this.setData({ showContactModal: false });
  },
  navToMemberAddress() {
    this.setData({ isDrawerOpen: false, showDeliveryModal: false, showAddressPicker: false, showContactModal: false });
    app.globalData = app.globalData || {};
    app.globalData.openAddressManager = true;
    wx.switchTab({ url: '/pages/member/member' });
  },
  switchToDeliveryAndManageAddress() {
    this.setData({ showContactModal: false });
    this.changeDrawerDelType({ currentTarget: { dataset: { type: 1 } } });
    this.openAddressPicker();
  },
  onTempNameInput(e) {
    this.setData({ tempReceiverName: e.detail.value });
  },
  onTempPhoneInput(e) {
    this.setData({ tempReceiverPhone: e.detail.value });
  },
  saveContactModal() {
    const name = (this.data.tempReceiverName || '').trim();
    const phone = (this.data.tempReceiverPhone || '').trim();
    if (!name) return wx.showToast({ title: '请填写联系人姓名', icon: 'none' });
    if (!/^1[3-9]\d{9}$/.test(phone)) return wx.showToast({ title: '请填写11位有效手机号', icon: 'none' });
    this.setData({
      receiverName: name,
      receiverPhone: phone,
      showContactModal: false
    });
    this.saveContact();
    this.invalidateBill();
    wx.showToast({ title: '联系信息已更新', icon: 'success' });
  },
  preventTouchMove() {},
  stopBubble() {},
  onContactInput(e) { if(this.data.submitting)return; const field = e.currentTarget.dataset.field; if (!['receiverName','receiverPhone','destAddress'].includes(field)) return; this.setData({ [field]: e.detail.value }); this.requestId = null; this.saveContact(); },
  onAreaChange(e) { if(this.data.submitting)return; this.setData({ deliveryArea: this.data.deliveryAreas[Number(e.detail.value)] }); this.requestId = null; this.saveContact(); },
  saveContact() { wx.setStorageSync('pandou_contact', { receiverName: this.data.receiverName, receiverPhone: this.data.receiverPhone, destAddress: this.data.destAddress, deliveryArea: this.data.deliveryArea, deliveryLat: this.data.deliveryLat ?? null, deliveryLng: this.data.deliveryLng ?? null }); },
  toggleNormalPoints(e) {
    if (this.data.submitting) return;
    if (e.detail.value && !this.data.canUseNormalPoints) {
      this.setData({ useNormalPoints: false });
      return wx.showToast({ title: `满100分可用，还差${this.data.normalPointsGap}分`, icon: 'none' });
    }
    this.setData({ useNormalPoints: e.detail.value });
    this.calculateBill();
  },
  toggleRedPoints(e) {
    if (this.data.submitting) return;
    if (e.detail.value && !this.data.canUseRedPoints) {
      this.setData({ useRedPoints: false });
      return wx.showToast({ title: this.data.isMember ? '暂无可用推荐红包' : '开通会员后可使用推荐红包', icon: 'none' });
    }
    this.setData({ useRedPoints: e.detail.value });
    this.calculateBill();
  },
  toggleWalletBalance(e) {
    if (this.data.submitting) return;
    if (e.detail.value && !this.data.canUseWallet) {
      this.setData({ useWalletBalance: false });
      return wx.showToast({ title: '暂无可用储值余额', icon: 'none' });
    }
    this.setData({ useWalletBalance: e.detail.value });
    this.calculateBill();
  },
  onRedAmountChange(e) { if(this.data.submitting)return; this.setData({ inputRedAmount: e.detail.value }); this.calculateBill(); },
  onRemarkInput(e) { if(this.data.submitting)return; this.setData({ orderRemark: e.detail.value }); this.requestId = null; },
  payload() {
    const slot = this.data.slots[this.data.slotIndex];
    return { items: this.data.cartList.map(item => ({ product_id: item.id, quantity: item.quantity })), delivery_type: this.data.deliveryType,
      batch_date: slot && slot.date, batch_time: slot && slot.time, use_normal_points: this.data.useNormalPoints, use_red_packet_points: this.data.useRedPoints, use_wallet_balance: this.data.useWalletBalance,
      custom_red_amount: this.data.inputRedAmount || '0.00' };
  },
  async calculateBill() {
    if(this.data.submitting)return;
    const seq = (this.calcSequence || 0) + 1; this.calcSequence = seq; this.requestId = null;
    this.setData({ calcReady: false, calculating: true, calcError: '' });
    try {
      const result = await app.api('/api/order/calculate', 'POST', this.payload());
      if (this.calcSequence === seq) this.setData({ calcReady: true, calculating: false, calcResult: result });
    } catch (error) { if (this.calcSequence === seq) this.setData({ calcReady: false, calculating: false, calcError: error.message }); }
  },
  async submitOrderPay() {
    if (this.data.submitting || !this.data.calcReady) return;
    const receiverName = (this.data.receiverName || '').trim() || (this.data.deliveryType === 2 ? '自提顾客' : '');
    const receiverPhone = (this.data.receiverPhone || '').trim();
    if (this.data.deliveryType === 1) {
      if (!this.data.destAddress || !receiverName || !/^1[3-9]\d{9}$/.test(receiverPhone)) {
        wx.showToast({ title: '请选择或完善配送地址', icon: 'none' });
        this.openAddressPicker();
        return;
      }
      const cfg = Object.assign({ delivery_areas: this.data.deliveryAreas }, this.data.config || {});
      const range = addressUtil.checkDeliveryRange({
        area: this.data.deliveryArea,
        detail: this.data.destAddress,
        latitude: this.data.deliveryLat,
        longitude: this.data.deliveryLng
      }, cfg);
      if (!range.ok) {
        return wx.showToast({ title: range.reason || '地址不在可自送范围内', icon: 'none' });
      }
    } else {
      if (!/^1[3-9]\d{9}$/.test(receiverPhone)) {
        return wx.showToast({ title: '请填写提货有效手机号', icon: 'none' });
      }
    }
    const payload = Object.assign(this.payload(), {
      receiver_name: receiverName,
      receiver_phone: receiverPhone,
      receiver_address: this.data.deliveryType === 1 ? this.data.destAddress : (this.data.config.WORKSHOP_ADDRESS || ''),
      delivery_area: this.data.deliveryArea || '',
      delivery_lat: this.data.deliveryType === 1 && typeof this.data.deliveryLat === 'number' ? this.data.deliveryLat : null,
      delivery_lng: this.data.deliveryType === 1 && typeof this.data.deliveryLng === 'number' ? this.data.deliveryLng : null,
      order_remark: this.data.orderRemark || '',
      expected_pay_amount: this.data.calcResult.final_pay_amount
    });
    // Preserve the same key for a retry after a lost response, including across app restarts.
    const fingerprint = JSON.stringify(payload), pending = wx.getStorageSync('pandou_pending_checkout');
    this.requestId = pending && pending.fingerprint === fingerprint ? pending.requestId : `order_${Date.now()}_${Math.random().toString(36).slice(2,12)}`;
    wx.setStorageSync('pandou_pending_checkout', { fingerprint, requestId: this.requestId });
    payload.request_id = this.requestId;
    this.setData({ submitting: true }); wx.showLoading({ title: '正在创建订单' });
    let created = false;
    try {
      const order = await app.api('/api/order/create', 'POST', payload); created = true;
      wx.removeStorageSync('pandou_pending_checkout');
      wx.hideLoading();
      this.updateCartState({});
      const result = await payOrder(order.order_id);
      wx.showToast({ title: result.confirmed ? '付款已确认，等待备餐' : result.refunding ? '订单已取消，退款处理中' : '支付结果确认中，请查看订单', icon: 'none' });
    } catch (error) {
      wx.hideLoading(); wx.showToast({ title: error.message, icon: 'none', duration: 3000 });
      if (!created && error.code === 409) {
        this.setData({submitting:false}); this.invalidateBill(); await this.refresh();
      }
    }
    finally {
      this.setData({ submitting: false });
      if (created) wx.switchTab({ url: '/pages/order/order' });
    }
  },
  showDishDetail(e) { const p=e.currentTarget.dataset.dish; wx.showModal({ title:p.title, content:`${p.specification || '份量见菜品名称'}\n${p.intro || ''}\n${p.storage_note || '保存及食用方式请咨询掌柜'}\n本批剩余：${p.stock_qty}份`,showCancel:false }); },
  onImageError(e) { this.setData({ [`dishes[${e.currentTarget.dataset.index}].cover_img`]: '' }); },
  showRules() { wx.navigateTo({url:'/pages/rules/rules'}); },
  copyShopAddress(){require('../../utils/copy-address').copyAddress(this.data.config.WORKSHOP_ADDRESS);},
  navToMember() { wx.switchTab({ url: '/pages/member/member' }); },
  onShareAppMessage() {
    const code = this.data.isMember && this.data.myReferralCode;
    return {
      title: '潘小兜老卤 · 预约现做，会员享菜品专属价',
      path: code ? `/pages/index/index?referrer=${encodeURIComponent(code)}` : '/pages/index/index',
      imageUrl: '/images/logo/share-card-500x400.jpg'
    };
  },
  onShareTimeline() {
    const code = this.data.isMember && this.data.myReferralCode;
    return {
      title: '潘小兜老卤 · 预约现做，新鲜现卤到店自提或周边自送',
      query: code ? `referrer=${encodeURIComponent(code)}` : '',
      imageUrl: '/images/logo/share-timeline-300x300.jpg'
    };
  }
});
