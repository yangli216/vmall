const app=getApp();
Page({
  data:{config:{},commissionRatePercent:3,redDeductPercent:100,error:''},
  onLoad(){
    app.api('/api/config/all').then(config=>this.setData({
      config,
      commissionRatePercent:Math.round(Number(config.COMMISSION_RATE || 0)*100),
      redDeductPercent:Math.round(Number(config.RED_PACKET_MAX_DEDUCT_RATIO || 0)*100)
    })).catch(error=>this.setData({error:error.message}));
  },
  copyShopAddress(){require('../../utils/copy-address').copyAddress(this.data.config.WORKSHOP_ADDRESS);},
  privacy(){wx.navigateTo({url:'/pages/privacy/privacy'});},
  contact(){if(this.data.config.DELIVERY_PERSON_PHONE)wx.makePhoneCall({phoneNumber:this.data.config.DELIVERY_PERSON_PHONE});}
});
