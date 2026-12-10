const {test}=require('node:test');const assert=require('node:assert/strict');
const {fen,yuan,normalizeItems,priceOrder}=require('../dist/domain/pricing');
const {DEFAULT_CONFIG,publicConfigs,validateConfigs,configRevision}=require('../dist/services/config');
const {parseLotteryPrizes,parseRechargeTiers,pickLotteryPrize}=require('../dist/domain/marketing');
const {batchSlots,validateFulfillment}=require('../dist/domain/batches');
const {identity}=require('../dist/middlewares/auth');
const products=[{id:1,title:'卤味',origin_price:12,member_price:10.5,status:1,stock_qty:2,is_deleted:0}];
const user={is_member:1,normal_points:100,red_packet_points:100};
const config={...DEFAULT_CONFIG,RED_PACKET_MAX_DEDUCT_RATIO:'1.00'};
const opts={delivery_type:2,use_normal_points:true,use_red_packet_points:true};
test('money preserves exact fen and rejects rounding, infinities and negatives',()=>{
 assert.equal(fen('0.29'),29);assert.equal(yuan(29),'0.29');
 for(const v of [-1,NaN,Infinity,'1.001','1e2','-0.1',null,{},''])assert.throws(()=>fen(v));
});
test('cart merges repeated products before quantity and stock validation',()=>{
 assert.deepEqual(normalizeItems([{product_id:2,quantity:2},{product_id:1,quantity:1},{product_id:2,quantity:3}]),[{product_id:1,quantity:1},{product_id:2,quantity:5}]);
 for(const q of [0,-1,0.5,100,'2',NaN])assert.throws(()=>normalizeItems([{product_id:1,quantity:q}]));
 assert.throws(()=>normalizeItems([{product_id:1,quantity:60},{product_id:1,quantity:50}]));
});
test('all invalid products fail instead of silently creating empty free orders',()=>{
 for(const changes of [{status:0},{is_deleted:1},{stock_qty:0}])assert.throws(()=>priceOrder([{...products[0],...changes}],[{product_id:1,quantity:1}],user,config,opts));
 assert.throws(()=>priceOrder([],[{product_id:1,quantity:1}],user,config,opts));
});
test('stacked benefits apply red packet first, then normal points, then wallet without wasting vouchers',()=>{
 const r=priceOrder(products,[{product_id:1,quantity:1}],user,config,opts);
 assert.equal(r.red_deduct,'10.50');assert.equal(r.normal_deduct,'0.00');assert.equal(r.used_normal_points,0);assert.equal(r.final_pay_amount,'0.00');
 const partial=priceOrder(products,[{product_id:1,quantity:1}],{...user,red_packet_points:7},config,opts);
 assert.equal(partial.red_deduct,'7.00');assert.equal(partial.normal_deduct,'0.00');assert.equal(partial.used_normal_points,0);assert.equal(partial.final_pay_amount,'3.50');
 const both=priceOrder(products,[{product_id:1,quantity:1}],{...user,red_packet_points:4},config,opts);
 assert.equal(both.red_deduct,'4.00');assert.equal(both.normal_deduct,'5.00');assert.equal(both.used_normal_points,100);assert.equal(both.final_pay_amount,'1.50');
 const withWallet=priceOrder(products,[{product_id:1,quantity:1}],{...user,red_packet_points:4,wallet_balance:10},config,{...opts,delivery_type:1,use_wallet_balance:true});
 assert.equal(withWallet.delivery_fee,'3.00');assert.equal(withWallet.wallet_deduct,'4.50');assert.equal(withWallet.final_pay_amount,'0.00');
 const cheap=priceOrder([{...products[0],member_price:3}],[{product_id:1,quantity:1}],user,config,opts);
 assert.equal(cheap.used_normal_points,0);assert.equal(cheap.red_deduct,'3.00');
});
test('benefits and referral base exclude delivery fee',()=>{
 const r=priceOrder(products,[{product_id:1,quantity:1}],user,config,{...opts,delivery_type:1});
 assert.equal(r.delivery_fee,'3.00');assert.equal(r.final_pay_amount,'3.00');assert.equal(r.commission_cash_base,'0.00');
});
test('normal customer cannot spend referral balance or receive member price',()=>{
 const r=priceOrder(products,[{product_id:1,quantity:1}],{...user,is_member:0},config,opts);
 assert.equal(r.member_discount,'0.00');assert.equal(r.red_deduct,'0.00');assert.equal(r.final_pay_amount,'7.00');
});
test('fee threshold uses member goods amount before point deductions',()=>{
 const r=priceOrder(products,[{product_id:1,quantity:2}],user,{...config,DELIVERY_FREE_THRESHOLD:'21.00'},{...opts,delivery_type:1});
 assert.equal(r.delivery_fee,'0.00');
});
test('public config and accepted writes exclude administrator credentials',()=>{
 assert.equal(configRevision({b:'2',a:'1'}),configRevision({a:'1',b:'2'}));assert.notEqual(configRevision({a:'1'}),configRevision({a:'2'}));
 assert.equal(publicConfigs([{config_key:'ADMIN_PASSCODE',config_value:'secret'}]).ADMIN_PASSCODE,undefined);
 assert.throws(()=>validateConfigs({ADMIN_PASSCODE:'changed'}));
 assert.throws(()=>validateConfigs({COMMISSION_RATE:'0.11'}));assert.throws(()=>validateConfigs({SHOP_OPEN:'true'}));
 for(const value of ['-1','1.5','10000','abc'])assert.throws(()=>validateConfigs({BATCH_MAX_ORDERS:value}));
 assert.equal(validateConfigs({BATCH_MAX_ORDERS:'100'}).BATCH_MAX_ORDERS,'100');
 assert.deepEqual(validateConfigs({COMMISSION_RATE:'0.03',DELIVERY_AREAS:'钱王新村'}),{COMMISSION_RATE:'0.03',DELIVERY_AREAS:'钱王新村'});
 assert.deepEqual(validateConfigs({DELIVERY_MAX_KM:'5',WORKSHOP_LAT:'30.2339',WORKSHOP_LNG:'119.7247'}),{DELIVERY_MAX_KM:'5',WORKSHOP_LAT:'30.2339',WORKSHOP_LNG:'119.7247'});
 for(const badKm of ['-1','55','3.15','abc'])assert.throws(()=>validateConfigs({DELIVERY_MAX_KM:badKm}));
 for(const badLat of ['91','-91','abc'])assert.throws(()=>validateConfigs({WORKSHOP_LAT:badLat}));
 assert.equal(validateConfigs({REGISTER_BONUS_POINTS:'30',SIGNIN_REWARD_POINTS:'15',LOTTERY_ENABLED:'1'}).SIGNIN_REWARD_POINTS,'15');
 assert.throws(()=>validateConfigs({REGISTER_BONUS_POINTS:'-1'}));
 assert.throws(()=>validateConfigs({REGISTER_BONUS_POINTS:'10001'}));
 assert.throws(()=>validateConfigs({SIGNIN_REWARD_POINTS:'1001'}));
 assert.throws(()=>validateConfigs({LOTTERY_PRIZES:'bad-json'}));
 assert.throws(()=>validateConfigs({LOTTERY_PRIZES:JSON.stringify([{name:'A',points:0,weight:0},{name:'B',points:5,weight:0}])}));
 assert.throws(()=>validateConfigs({LOTTERY_PRIZES:JSON.stringify([{name:'A',points:20000,weight:1},{name:'B',points:5,weight:1}])}));
 const prizes=parseLotteryPrizes(DEFAULT_CONFIG.LOTTERY_PRIZES);assert.equal(prizes.length,6);
 const picked=pickLotteryPrize([{name:'必中',points:10,weight:10},{name:'不中',points:0,weight:0}]);assert.equal(picked.index,0);assert.equal(picked.prize.points,10);
 const tiers=parseRechargeTiers(DEFAULT_CONFIG.RECHARGE_TIERS);assert.equal(tiers.length,4);
 assert.throws(()=>validateConfigs({RECHARGE_TIERS:JSON.stringify([{id:'x',amount:'0.50',bonus_points:10,label:'太低'}])}));
 assert.throws(()=>validateConfigs({RECHARGE_TIERS:JSON.stringify([{id:'x',amount:'10.00',bonus_points:5000,label:'超额赠分'}])}));
});
test('batch cutoff and dates use China timezone, independent of server timezone',()=>{
 const c={...DEFAULT_CONFIG};
 assert.deepEqual(batchSlots(c,new Date('2026-11-18T07:00:00Z')).map(s=>s.date),['2026-11-18','2026-11-19']);
 assert.deepEqual(batchSlots(c,new Date('2026-11-18T08:00:00Z')).map(s=>s.date),['2026-11-19']);
 assert.equal(batchSlots({...c,SHOP_OPEN:'0'},new Date()).length,0);
});
test('delivery whitelist and complete contacts are enforced before ordering',()=>{
 const now=new Date('2026-11-18T07:00:00Z'),c={...DEFAULT_CONFIG,DELIVERY_AREAS:'钱王新村,锦城小区'};
 const body={delivery_type:1,receiver_name:'王女士',receiver_phone:'13958001122',receiver_address:'钱王新村2幢302',delivery_area:'钱王新村',batch_date:'2026-11-18',batch_time:'16:30'};
 assert.equal(validateFulfillment(body,c,now).date,'2026-11-18');
 for(const changes of [{receiver_name:''},{receiver_phone:'123'},{delivery_area:'外地'},{receiver_address:'其他地址123'},{batch_date:'2026-11-20'},{delivery_type:3}])assert.throws(()=>validateFulfillment({...body,...changes},c,now));
 assert.throws(()=>validateFulfillment(body,{...c,DELIVERY_AREAS:''},now));

 // Radius mode: nearby map coordinates pass even without matching area keyword; far coordinates are rejected
 const dualCfg={...DEFAULT_CONFIG,DELIVERY_AREAS:'锦城街道,临安区',WORKSHOP_LAT:'30.2339',WORKSHOP_LNG:'119.7247',DELIVERY_MAX_KM:'5'};
 assert.equal(validateFulfillment({...body,receiver_address:'钱王财富中心8楼',delivery_area:'钱王财富中心',delivery_lat:30.2401,delivery_lng:119.7302},dualCfg,now).date,'2026-11-18');
 assert.throws(()=>validateFulfillment({...body,receiver_address:'滨江区坚塔街708号 创业慧康大厦',delivery_area:'创业慧康大厦',delivery_lat:30.1812,delivery_lng:120.1755},dualCfg,now),/超出5公里自送范围/);
 // Without coordinates: Lin'an street/district keyword passes, outside region rejects
 assert.equal(validateFulfillment({...body,receiver_address:'临安区 钱王街88号',delivery_area:'临安区'},dualCfg,now).date,'2026-11-18');
 assert.throws(()=>validateFulfillment({...body,receiver_address:'滨江区坚塔街708号 创业慧康大厦',delivery_area:'创业慧康大厦'},dualCfg,now),/不在可自送区域范围内/);
});
test('production identity ignores query and development headers',()=>{
 assert.equal(identity({'x-dev-openid':'test'},{NODE_ENV:'production',ALLOW_DEV_AUTH:'true'}),undefined);
 assert.equal(identity({'x-dev-openid':'test'},{NODE_ENV:'development',ALLOW_DEV_AUTH:'true'}),'test');
 assert.equal(identity({openid:'test'},{NODE_ENV:'development'}),undefined);
});
