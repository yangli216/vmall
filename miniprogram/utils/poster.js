const POSTER_LOGO_SRC='/images/logo/logo-256.png';
function wxCall(method,options) {
  return new Promise((resolve,reject)=>wx[method](Object.assign({},options,{success:resolve,fail:()=>reject(new Error('图片处理未完成，请稍后重试'))})));
}
function loadCanvasImage(canvas,src) {
  return new Promise((resolve,reject)=>{
    const img=canvas.createImage();
    img.onload=()=>resolve(img);
    img.onerror=()=>reject(new Error('图片读取失败'));
    img.src=src;
  });
}
function drawPoster(ctx,image,code,version,logo) {
  ctx.fillStyle='#FFF9EE';ctx.fillRect(0,0,750,1160);
  ctx.fillStyle='#C84E16';ctx.fillRect(36,36,678,274);
  ctx.fillStyle='#F7B917';ctx.fillRect(36,310,678,10);
  if(logo){
    ctx.drawImage(logo,74,76,192,192);
    ctx.textAlign='left';ctx.fillStyle='#FFF9EE';ctx.font='bold 64px sans-serif';ctx.fillText('潘小兜老卤',292,162);
    ctx.fillStyle='#FFE8B3';ctx.font='28px sans-serif';ctx.fillText('预约现做 · 街坊一起尝鲜',292,222);
  }else{
    ctx.textAlign='center';ctx.fillStyle='#FFF9EE';ctx.font='bold 70px sans-serif';ctx.fillText('潘小兜老卤',375,156);
    ctx.fillStyle='#FFE8B3';ctx.font='30px sans-serif';ctx.fillText('预约现做 · 街坊一起尝鲜',375,224);
  }
  ctx.textAlign='center';ctx.fillStyle='#422514';ctx.font='bold 40px sans-serif';ctx.fillText('长按识别，进入小程序',375,392);
  ctx.fillStyle='#FFFFFF';ctx.fillRect(130,430,490,490);
  ctx.drawImage(image,160,460,430,430);
  ctx.fillStyle='#C84E16';ctx.font='bold 30px sans-serif';ctx.fillText('好友邀请码：'+code,375,982);
  ctx.fillStyle='#7D6452';ctx.font='26px sans-serif';ctx.fillText('首次下单前可绑定推荐人',375,1030);
  ctx.fillText('预约日期、菜品价格以小程序为准',375,1072);
  if(version!=='release'){ctx.fillStyle='#C84E16';ctx.font='bold 24px sans-serif';ctx.fillText((version==='trial'?'体验版':'开发版')+' · 仅限联调，请勿公开推广',375,1120);}
}
async function createReferralPoster(page,image) {
  if(!image || !['image/png','image/jpeg'].includes(image.mime) || typeof image.base64!=='string' || image.base64.length>350000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.base64))throw new Error('邀请图片无效，请重试');
  if(!/^[A-Za-z0-9_-]{1,28}$/.test(image.invite_code) || !['release','trial','develop'].includes(image.version))throw new Error('邀请信息无效，请重试');
  const nodes=await new Promise(resolve=>wx.createSelectorQuery().in(page).select('#referralPosterCanvas').fields({node:true,size:true}).exec(resolve));
  const canvas=nodes && nodes[0] && nodes[0].node;if(!canvas)throw new Error('海报画布未就绪，请重试');
  canvas.width=750;canvas.height=1160;
  const fs=wx.getFileSystemManager(),file=wx.env.USER_DATA_PATH+'/referral-code-'+Date.now()+'-'+Math.random().toString(36).slice(2)+'.'+(image.mime==='image/png'?'png':'jpg');
  try {
    await new Promise((resolve,reject)=>fs.writeFile({filePath:file,data:image.base64,encoding:'base64',success:resolve,fail:()=>reject(new Error('图片写入失败，请检查存储空间后重试'))}));
    const code=await loadCanvasImage(canvas,file).catch(()=>{throw new Error('邀请图片读取失败，请重试');});
    const logo=await loadCanvasImage(canvas,POSTER_LOGO_SRC).catch(()=>null);
    drawPoster(canvas.getContext('2d'),code,image.invite_code,image.version,logo);
    const result=await wxCall('canvasToTempFilePath',{canvas,fileType:'png',destWidth:750,destHeight:1160});
    if(!result.tempFilePath)throw new Error('海报导出失败，请重试');
    return result.tempFilePath;
  }finally{fs.unlink({filePath:file,fail:()=>{}});}
}
module.exports={createReferralPoster,drawPoster};
