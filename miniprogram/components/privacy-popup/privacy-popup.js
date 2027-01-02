const activeInstances = [];
const pendingResolvers = [];
let listenerRegistered = false;

function getTopInstance() {
  for (let i = activeInstances.length - 1; i >= 0; i--) {
    if (activeInstances[i] && activeInstances[i]._visible) {
      return activeInstances[i];
    }
  }
  return activeInstances.length ? activeInstances[activeInstances.length - 1] : null;
}

function flushShow() {
  if (!pendingResolvers.length) return;
  const target = getTopInstance();
  if (target) {
    target.setData({ show: true });
  }
}

function ensurePrivacyListener() {
  if (listenerRegistered) return;
  if (typeof wx !== 'undefined' && typeof wx.onNeedPrivacyAuthorization === 'function') {
    listenerRegistered = true;
    wx.onNeedPrivacyAuthorization(resolve => {
      pendingResolvers.push(resolve);
      flushShow();
    });
  }
}

function resolveAll(payload) {
  while (pendingResolvers.length) {
    const fn = pendingResolvers.shift();
    if (typeof fn === 'function') {
      try { fn(payload); } catch (e) {}
    }
  }
  activeInstances.forEach(inst => {
    if (inst && inst.data && inst.data.show) {
      inst.setData({ show: false });
    }
  });
}

Component({
  data: {
    show: false
  },
  lifetimes: {
    attached() {
      this._visible = true;
      activeInstances.push(this);
      ensurePrivacyListener();
      flushShow();
    },
    detached() {
      this._visible = false;
      const idx = activeInstances.indexOf(this);
      if (idx !== -1) activeInstances.splice(idx, 1);
    }
  },
  pageLifetimes: {
    show() {
      this._visible = true;
      flushShow();
    },
    hide() {
      this._visible = false;
    }
  },
  methods: {
    preventTouchMove() {},
    openContract() {
      if (typeof wx.openPrivacyContract === 'function') {
        wx.openPrivacyContract({
          fail: () => wx.showToast({ title: '暂无法打开隐私指引', icon: 'none' })
        });
      }
    },
    handleAgree() {
      resolveAll({ buttonId: 'agree-btn', event: 'agree' });
    },
    handleDisagree() {
      resolveAll({ event: 'disagree' });
      wx.showToast({ title: '同意隐私指引后方可使用相关功能', icon: 'none' });
    }
  }
});
