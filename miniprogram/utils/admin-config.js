const app=getApp();
const keys=['MEMBER_ENTRY_MODE','MEMBER_ENTRY_THRESHOLD','REGISTER_BONUS_POINTS','SIGNIN_REWARD_POINTS','LOTTERY_ENABLED','RECHARGE_ENABLED','DELIVERY_BASE_FEE','DELIVERY_FREE_THRESHOLD','DELIVERY_PERSON_PHONE','DELIVERY_PERSON_NAME','WORKSHOP_ADDRESS','WORKSHOP_LAT','WORKSHOP_LNG','DELIVERY_MAX_KM','WORKSHOP_ANNOUNCEMENT','DELIVERY_AREAS','BATCH_SCHEDULE_TIME','BATCH_CUTOFF_TIME','BOOKING_DAYS','SHOP_OPEN','BATCH_MAX_ORDERS','ORDER_EXPIRE_MINUTES'];

function computePrizeProbs(prizes){
  const list=Array.isArray(prizes)?prizes:[];
  const total=list.reduce((s,x)=>s+Math.max(0,Number(x.weight)||0),0);
  return list.map(p=>({
    name:String(p.name||''),
    points:String(p.points===undefined?0:p.points),
    weight:String(p.weight===undefined?0:p.weight),
    probability:total>0?((Math.max(0,Number(p.weight)||0)/total)*100).toFixed(1):'0.0'
  }));
}

function parseJsonSafe(raw,fallback){
  try{const parsed=JSON.parse(raw);return Array.isArray(parsed)?parsed:fallback;}catch{return fallback;}
}

const methods={
  editConfigFields(fields){
    if(!this.data.configLoaded || this.data.configLoading || this.data.configSaving || this._configUnloaded)return;
    this.setData(Object.assign({configDirty:true},fields));
  },
  applyConfigs(result){
    if(!result || !result.configs || typeof result.revision!=='string' || !/^[a-f0-9]{64}$/.test(result.revision) || keys.concat(['RED_PACKET_MAX_DEDUCT_RATIO','COMMISSION_RATE','LOTTERY_PRIZES','RECHARGE_TIERS']).some(key=>typeof result.configs[key]!=='string'))throw new Error('营业设置未完整读取，请重试');
    this._configRevision=result.revision;
    const rawPrizes=parseJsonSafe(result.configs.LOTTERY_PRIZES,[]);
    const rawTiers=parseJsonSafe(result.configs.RECHARGE_TIERS,[]);
    this.setData({
      config:result.configs,
      configLoaded:true,
      configDirty:false,
      configError:'',
      redDeductPercent:Math.round(Number(result.configs.RED_PACKET_MAX_DEDUCT_RATIO)*100),
      commissionPercent:Math.round(Number(result.configs.COMMISSION_RATE)*100),
      lotteryPrizes:computePrizeProbs(rawPrizes),
      rechargeTiers:rawTiers.map((t,idx)=>({
        id:String(t.id||`t${idx+1}`),
        amount:String(t.amount||''),
        bonus_points:String(t.bonus_points===undefined?0:t.bonus_points),
        label:String(t.label||'')
      }))
    });
  },
  async loadConfigs(cb,discard=false){
    if(this.data.configSaving || this._configUnloaded || (this.data.configDirty && !discard)){if(typeof cb==='function')cb();return false;}
    const sequence=this._configSequence=(this._configSequence||0)+1;
    this.setData({configLoading:true,configError:''});
    try{
      const result=await app.api('/api/admin/config');
      if(this._configUnloaded || sequence!==this._configSequence)return false;
      this.applyConfigs(result);return true;
    }catch(error){if(!this._configUnloaded && sequence===this._configSequence)this.setData({configError:error.message || '营业设置读取失败'});return false;}
    finally{if(!this._configUnloaded && sequence===this._configSequence)this.setData({configLoading:false});if(typeof cb==='function')cb();}
  },
  async reloadConfigs(){
    if(this.data.configSaving || this.data.configLoading || this._configUnloaded)return;
    if(this.data.configDirty){const discard=await new Promise(resolve=>wx.showModal({title:'重新读取营业设置？',content:'尚未保存的填写会被覆盖。需要保留的内容请先复制记录，再读取最新设置并核对。',confirmText:'重新读取',success:r=>resolve(r.confirm),fail:()=>resolve(false)}));if(!discard || this._configUnloaded)return;}
    const loaded=await this.loadConfigs(undefined,true);
    if(loaded && !this._configUnloaded){this.loadDishes();this.loadPendingOrders();this.loadMembers();}
    return loaded;
  },
  onConfigInput(e){const field=e.currentTarget.dataset.field;if(keys.includes(field))this.editConfigFields({['config.'+field]:e.detail.value});},
  onShopOpen(e){this.editConfigFields({'config.SHOP_OPEN':e.detail.value?'1':'0'});},
  onLotteryEnabled(e){this.editConfigFields({'config.LOTTERY_ENABLED':e.detail.value?'1':'0'});},
  onRechargeEnabled(e){this.editConfigFields({'config.RECHARGE_ENABLED':e.detail.value?'1':'0'});},
  changeUpgradeType(e){if(['FREE','CONSUME','MANUAL'].includes(e.currentTarget.dataset.type))this.editConfigFields({'config.MEMBER_ENTRY_MODE':e.currentTarget.dataset.type});},
  updateThresholdSlider(e){this.editConfigFields({'config.MEMBER_ENTRY_THRESHOLD':e.detail.value});},
  updateRedRatioSlider(e){this.editConfigFields({redDeductPercent:e.detail.value});},
  updateCommissionSlider(e){this.editConfigFields({commissionPercent:e.detail.value});},
  onInputDeliveryFee(e){this.editConfigFields({'config.DELIVERY_BASE_FEE':e.detail.value});},
  onInputFreeThreshold(e){this.editConfigFields({'config.DELIVERY_FREE_THRESHOLD':e.detail.value});},
  onInputPhone(e){this.editConfigFields({'config.DELIVERY_PERSON_PHONE':e.detail.value});},
  onInputAnnouncement(e){this.editConfigFields({'config.WORKSHOP_ANNOUNCEMENT':e.detail.value});},
  onLotteryPrizeInput(e){
    const idx=Number(e.currentTarget.dataset.index),field=e.currentTarget.dataset.field;
    if(!Number.isInteger(idx) || !['name','points','weight'].includes(field))return;
    const list=(this.data.lotteryPrizes||[]).map((p,i)=>i===idx?Object.assign({},p,{[field]:e.detail.value}):p);
    this.editConfigFields({lotteryPrizes:computePrizeProbs(list)});
  },
  addLotteryPrize(){
    const list=(this.data.lotteryPrizes||[]).slice();
    if(list.length>=8)return wx.showToast({title:'最多配置8个奖项',icon:'none'});
    list.push({name:'新奖项',points:'10',weight:'10'});
    this.editConfigFields({lotteryPrizes:computePrizeProbs(list)});
  },
  removeLotteryPrize(e){
    const idx=Number(e.currentTarget.dataset.index);
    const list=(this.data.lotteryPrizes||[]).slice();
    if(list.length<=2)return wx.showToast({title:'至少保留2个奖项',icon:'none'});
    list.splice(idx,1);
    this.editConfigFields({lotteryPrizes:computePrizeProbs(list)});
  },
  onRechargeTierInput(e){
    const idx=Number(e.currentTarget.dataset.index),field=e.currentTarget.dataset.field;
    if(!Number.isInteger(idx) || !['amount','bonus_points','label'].includes(field))return;
    const list=(this.data.rechargeTiers||[]).map((t,i)=>i===idx?Object.assign({},t,{[field]:e.detail.value}):t);
    this.editConfigFields({rechargeTiers:list});
  },
  addRechargeTier(){
    const list=(this.data.rechargeTiers||[]).slice();
    if(list.length>=6)return wx.showToast({title:'最多配置6个充值档位',icon:'none'});
    const num=list.length+1;
    list.push({id:`t${Date.now().toString(36).slice(-4)}_${num}`,amount:'100.00',bonus_points:'100',label:'充100元送100积分'});
    this.editConfigFields({rechargeTiers:list});
  },
  removeRechargeTier(e){
    const idx=Number(e.currentTarget.dataset.index);
    const list=(this.data.rechargeTiers||[]).slice();
    if(list.length<=1)return wx.showToast({title:'至少保留1个充值档位',icon:'none'});
    list.splice(idx,1);
    this.editConfigFields({rechargeTiers:list});
  },
  fillLinanCoreAreas(){
    this.editConfigFields({'config.DELIVERY_AREAS':'临安区,锦城街道,锦北街道,锦南街道,青山湖街道,玲珑街道'});
    wx.showToast({title:'已填入临安主城区',icon:'none'});
  },
  pickWorkshopLocation(){
    if(!this.data.configLoaded || this.data.configLoading || this.data.configSaving || this._configUnloaded)return;
    wx.chooseLocation({
      success:res=>{
        const addr=[res.address,res.name].filter(Boolean).join(' ').trim();
        const updates={
          'config.WORKSHOP_LAT':Number(res.latitude).toFixed(6),
          'config.WORKSHOP_LNG':Number(res.longitude).toFixed(6)
        };
        if(addr)updates['config.WORKSHOP_ADDRESS']=addr.slice(0,255);
        this.editConfigFields(updates);
        wx.showToast({title:'门店坐标已更新，记得保存',icon:'none'});
      },
      fail:err=>{
        if(!/cancel/i.test((err&&err.errMsg)||''))wx.showToast({title:'未获取到位置，请检查定位权限',icon:'none'});
      }
    });
  },
  async saveAllConfigs(){
    if(!this.data.configLoaded || this.data.configLoading || this.data.configSaving || this._configUnloaded)return;
    const configs={};keys.forEach(key=>{configs[key]=this.data.config[key];});
    configs.RED_PACKET_MAX_DEDUCT_RATIO=(this.data.redDeductPercent/100).toFixed(2);
    configs.COMMISSION_RATE=(this.data.commissionPercent/100).toFixed(2);
    configs.LOTTERY_PRIZES=JSON.stringify((this.data.lotteryPrizes||[]).map(p=>({name:String(p.name||'').trim(),points:Number(p.points),weight:Number(p.weight)})));
    configs.RECHARGE_TIERS=JSON.stringify((this.data.rechargeTiers||[]).map((t,idx)=>({id:String(t.id||`t${idx+1}`).trim(),amount:String(t.amount||'').trim(),bonus_points:Number(t.bonus_points),label:String(t.label||'').trim()})));
    this._configSequence=(this._configSequence||0)+1;this.setData({configSaving:true,configError:''});
    try{
      const result=await app.api('/api/admin/config/update','POST',{configs,expected_revision:this._configRevision});
      if(this._configUnloaded)return;
      this.applyConfigs(result);wx.showToast({title:'营业设置已保存'});
    }catch(error){if(!this._configUnloaded){const msg=error.message || '保存失败，填写已保留，可重试';this.setData({configError:msg});wx.showToast({title:msg,icon:'none',duration:3000});}}
    finally{if(!this._configUnloaded)this.setData({configSaving:false});}
  }
};
module.exports={methods};
