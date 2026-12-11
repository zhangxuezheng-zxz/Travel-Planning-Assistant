const { chromium } = require('../../../node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const auth = JSON.parse(fs.readFileSync(process.env.TPA_MANUAL_AUTH_FILE || 'C:/Users/HONOR/AppData/Local/Codex-Account2/codex-home/tmp/'+(process.env.TPA_ISOLATED_LOCAL==='1'?'issue46-local-auth.json':'issue46-auth.json'),'utf8'));
const base = process.argv[2] || 'http://120.53.94.209';
const channel = process.argv[3] || 'msedge';
const mode = process.argv[4] || 'inspect';
const tag = (base.includes('localhost')?(process.env.TPA_ISOLATED_LOCAL==='1'?'isolated-local':'local'):'server')+'-'+channel+'-'+mode;
const results = {base,channel,mode,startedAt:new Date().toISOString(),checks:[],console:[],network:[]};
let browser,context,page;
async function shot(name) { const file=tag+'-'+name+'.png'; await page.screenshot({path:path.join(__dirname,'screenshots',file),fullPage:true,mask:[page.locator('input[type=password]'),page.getByRole('textbox',{name:'邮箱或已绑定的手机号'})]}); return file; }
async function check(id,fn) { try {const detail=await fn();results.checks.push({id,status:'passed',detail});}catch(e){const dom=(await page.locator('body').ariaSnapshot()).replaceAll(auth.email,'[REDACTED_EMAIL]').replaceAll(auth.password,'[REDACTED_PASSWORD]');fs.writeFileSync(path.join(__dirname,tag+'-'+id+'-failure-dom.txt'),dom);results.checks.push({id,status:'failed',reason:e.message.slice(0,2000),screenshot:await shot(id+'-failed')});} fs.writeFileSync(path.join(__dirname,tag+'.json'),JSON.stringify(results,null,2));console.log(id,results.checks.at(-1).status); }
async function login() {
  await page.goto(base,{waitUntil:'networkidle'});
  if(process.env.TPA_REUSE_SESSION==='1') {await page.getByRole('button',{name:'＋ 新建行程'}).waitFor({timeout:15000});return;}
  await page.getByRole('textbox',{name:'邮箱或已绑定的手机号'}).fill(auth.email);
  await page.getByRole('textbox',{name:'密码',exact:true}).fill(auth.password);
  await page.getByRole('button',{name:'登录',exact:true}).click();
  await page.getByRole('button',{name:'＋ 新建行程'}).waitFor({timeout:20000});
  await page.waitForLoadState('networkidle');
}
(async()=>{
 browser=await chromium.launch({channel,headless:true});
 results.version=browser.version();
 context=await browser.newContext({viewport:mode==='mobile-auth'?{width:390,height:844}:{width:1280,height:900}});
 if(process.env.TPA_REUSE_SESSION==='1') await context.addInitScript(s=>{if(!sessionStorage.getItem('travel:integration-session'))sessionStorage.setItem('travel:integration-session',JSON.stringify(s));},auth.session);
 page=await context.newPage();
 page.setDefaultTimeout(10000);
 page.on('pageerror',e=>results.console.push(e.message));
 page.on('response',r=>{if(r.url().startsWith(base))results.network.push({method:r.request().method(),path:new URL(r.url()).pathname+new URL(r.url()).search,status:r.status(),time:Date.now()});});
 await check('SMK-01',async()=>{await page.goto(base,{waitUntil:'networkidle'});await page.getByRole('button',{name:process.env.TPA_REUSE_SESSION==='1'?'＋ 新建行程':'登录',exact:true}).waitFor();await page.reload({waitUntil:'networkidle'});return {screenshot:await shot('login'),title:await page.title()};});
 await check('SMK-04',async()=>{await login();await page.reload({waitUntil:'networkidle'});await page.getByRole('heading',{name:'我的行程',exact:true}).waitFor();return {screenshot:await shot('trips')};});
 if(mode==='inspect') {fs.writeFileSync(path.join(__dirname,tag+'-dom.txt'),await page.locator('body').ariaSnapshot());}
 if(mode==='create') {
   await check('SMK-06',async()=>{
     await page.getByRole('button',{name:'＋ 新建行程'}).click();
     await page.getByLabel('出发日期',{exact:true}).fill('2026-12-20');
     await page.getByLabel('返程日期',{exact:true}).fill('2026-12-21');
     await page.getByRole('button',{name:/^景山公园 /}).click();
     await page.getByRole('button',{name:/^北海公园 /}).click();
     await page.getByRole('button',{name:'保存草稿',exact:true}).click();
     await page.getByRole('status').filter({hasText:'此次草稿快照已保存到服务器。'}).waitFor();
     await page.getByRole('button',{name:'生成行程',exact:true}).click();
     await page.getByRole('button',{name:'正在生成…',exact:true}).waitFor({state:'hidden',timeout:55000});
     fs.writeFileSync(path.join(__dirname,tag+'-generated-dom.txt'),await page.locator('body').ariaSnapshot());
     await page.getByRole('button',{name:'保存行程',exact:true}).click();
     await page.getByRole('heading',{name:'我的行程',exact:true}).waitFor();
     await page.getByText('北京 2 日游',{exact:true}).first().waitFor();
     const detail={screenshot:await shot('saved'),url:page.url()};
     if(await page.getByRole('alert').count()) detail.alert=await page.getByRole('alert').allTextContents();
     assert.ok(!(await page.getByRole('heading',{name:'新建行程',exact:true}).isVisible()),'生成后应进入行程结果');
     return detail;
   });
 }
 if(mode==='pages') {
   for(const label of ['旅行助手','足迹','我的']){
     await page.getByRole('button',{name:label,exact:true}).click();
     await page.waitForLoadState('networkidle');
     await page.getByText('正在打开页面…',{exact:true}).waitFor({state:'hidden'});
     if(label==='足迹') await page.getByText('正在加载行政区地图…',{exact:true}).waitFor({state:'hidden',timeout:20000});
     fs.writeFileSync(path.join(__dirname,tag+'-'+label+'-dom.txt'),await page.locator('body').ariaSnapshot());
     await shot(label);
   }
 }
 if(mode==='core') {
   const nav=async(name)=>{await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name,exact:true}).click();await page.getByText('正在打开页面…',{exact:true}).waitFor({state:'hidden'});};
   await check('SMK-05',async()=>{
     await nav('旅行助手');await page.getByRole('searchbox',{name:'选择城市',exact:true}).fill('北京');
     await page.getByRole('option',{name:'北京市',exact:true}).click();
     await page.getByRole('heading',{name:'城市推荐',exact:true}).waitFor();
     await page.getByText('正在查找城市地点…',{exact:true}).waitFor({state:'hidden',timeout:20000});
     await page.getByRole('button',{name:/查看全部 \d+ 个地点/}).waitFor({timeout:20000});
     return {screenshot:await shot('home-beijing'),text:(await page.locator('body').innerText()).slice(0,1500)};
   });
   await check('SMK-07',async()=>{
     await nav('行程');await page.getByRole('button',{name:/^查看行程北京 2 日游/}).first().click();
     await page.getByRole('region',{name:'每日行程',exact:true}).waitFor({timeout:20000});
     fs.writeFileSync(path.join(__dirname,tag+'-detail-dom.txt'),await page.locator('body').ariaSnapshot());
     if(await page.getByRole('button',{name:'稍后再说',exact:true}).isVisible())await page.getByRole('button',{name:'稍后再说',exact:true}).click();
     await page.getByRole('button',{name:'第 1 天 2026-12-20',exact:true}).click();
     await page.getByRole('button',{name:'展开行程',exact:true}).click();
     await page.getByRole('button',{name:/^1 景山公园 /}).waitFor();
     await page.getByRole('button',{name:'第 2 天 2026-12-21',exact:true}).click();
     await page.getByRole('button',{name:/^\d+ 北海公园 /}).waitFor();
     await page.getByText('正在加载高德底图…',{exact:true}).waitFor({state:'hidden',timeout:15000});
     const text=(await page.locator('body').innerText()).slice(0,2000);
     return {screenshot:await shot('detail'),text,limitation:text.includes('配置高德浏览器 Key')?'缺少本地高德浏览器 Key':undefined};
   });
   await check('SMK-09',async()=>{
     await nav('足迹');const map=page.getByRole('group',{name:'全国足迹分布图',exact:true});await map.waitFor({timeout:20000});
     const names=[...new Set((await map.getByRole('button').evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-label')))).filter(Boolean))];assert.equal(names.length,34);
     return {uniqueProvinces:names.length,screenshot:await shot('national')};
   });
   await check('SMK-10',async()=>{
     await page.getByRole('button',{name:'浙江省',exact:true}).first().click();const map=page.getByRole('group',{name:'省级足迹分布图',exact:true});await map.waitFor({timeout:20000});
     const cities=[...new Set((await map.getByRole('button').evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-label')))).filter(Boolean))];assert.equal(cities.length,11);
     const detail={uniqueCities:cities.length,screenshot:await shot('zhejiang')};
     await page.getByRole('button',{name:'← 返回全国地图',exact:true}).click();await page.getByRole('group',{name:'全国足迹分布图',exact:true}).waitFor();
     return detail;
   });
   await check('SMK-12',async()=>{
     await nav('我的');await page.getByRole('button',{name:'编辑资料',exact:true}).click();
     await page.getByRole('textbox',{name:'昵称',exact:true}).fill('验收46回归');
     await page.getByRole('textbox',{name:'常住城市',exact:true}).fill('北京');
     await page.getByRole('textbox',{name:/个人简介/}).fill('Issue46 合成测试资料');
     await page.getByRole('button',{name:'保存资料',exact:true}).click();
     await page.getByText('个人资料和旅行偏好已保存',{exact:true}).waitFor();
     await page.getByRole('combobox',{name:'页面主题',exact:true}).selectOption({label:'湖蓝'});
     await page.getByRole('slider',{name:'字体大小',exact:true}).fill('18');
     await page.reload({waitUntil:'networkidle'});await nav('我的');
     assert.equal(await page.getByRole('combobox',{name:'页面主题',exact:true}).inputValue(),'blue');
     assert.equal(await page.getByRole('slider',{name:'字体大小',exact:true}).inputValue(),'18');
     await page.getByRole('heading',{name:'验收46回归',exact:true}).waitFor();
     return {screenshot:await shot('profile'),font:18,theme:'blue'};
   });
   await check('SMK-13',async()=>{
     await page.setViewportSize({width:390,height:844});const layouts=[];
     for(const name of ['行程','足迹','我的']){await nav(name);await page.waitForLoadState('networkidle');const sizes=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));assert.ok(sizes.scroll<=sizes.client);layouts.push({name,...sizes});}
     return {layouts,screenshot:await shot('mobile')};
   });
   if(process.env.TPA_REUSE_SESSION!=='1') await check('SMK-14',async()=>{
     await nav('我的');await page.getByRole('button',{name:'退出登录',exact:true}).click();await page.getByRole('button',{name:'登录',exact:true}).waitFor();
     await login();await page.reload({waitUntil:'networkidle'});await page.getByRole('heading',{name:'我的行程',exact:true}).waitFor();
     return {screenshot:await shot('relogin')};
   });
 }
 if(mode==='memory') {
   await check('SMK-11',async()=>{
     await page.getByRole('button',{name:'足迹',exact:true}).click();
     await page.getByRole('button',{name:'＋ 写回忆',exact:true}).click();
     const title='Issue46-'+tag;
     await page.getByRole('textbox',{name:'回忆标题（可选）',exact:true}).fill(title);
     await page.getByRole('textbox',{name:'回忆正文（可选）',exact:true}).fill('2026-12-11 验收：合成图片上传并验证刷新后读取。');
     const fixtures=JSON.parse(fs.readFileSync(path.join(__dirname,'../../../cases/image-fixtures.json'),'utf8'));
     await page.locator('input[type=file]').setInputFiles({name:'issue46-synthetic.png',mimeType:'image/png',buffer:Buffer.from(fixtures.png,'base64')});
     await page.getByLabel('到访日期',{exact:true}).fill('2026-12-11');
     await page.getByText('手动填写坐标',{exact:true}).click();
     await page.getByRole('spinbutton',{name:'经度',exact:true}).fill('116.397');
     await page.getByRole('spinbutton',{name:'纬度',exact:true}).fill('39.918');
     await page.getByRole('button',{name:'保存回忆',exact:true}).click();
     await page.getByRole('heading',{name:'回忆录',exact:true}).waitFor({timeout:20000});
     await page.getByText(title,{exact:true}).waitFor();
     await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:'足迹',exact:true}).click();
     await page.getByText(title,{exact:true}).waitFor({timeout:15000});
     fs.writeFileSync(path.join(__dirname,tag+'-memory-dom.txt'),await page.locator('body').ariaSnapshot());
     return {screenshot:await shot('memory'),title};
   });
 }
 if(mode==='draft') {
   await check('SMK-08',async()=>{
     await page.getByRole('button',{name:'＋ 新建行程'}).click();
     await page.getByLabel('出发日期',{exact:true}).fill('2026-12-22');await page.getByLabel('返程日期',{exact:true}).fill('2026-12-23');
     await page.getByRole('button',{name:/^景山公园 /}).click();
     await page.getByRole('button',{name:'保存草稿',exact:true}).click();
     await page.getByRole('status').filter({hasText:'此次草稿快照已保存到服务器。'}).waitFor();
     await page.getByRole('button',{name:'关闭创建流程并保留草稿',exact:true}).click();
     await page.reload({waitUntil:'networkidle'});
     await page.getByRole('button',{name:/^继续填写/}).first().click();
     assert.equal(await page.getByLabel('出发日期',{exact:true}).inputValue(),'2026-12-22');
     assert.equal(await page.getByLabel('返程日期',{exact:true}).inputValue(),'2026-12-23');
     await page.getByRole('button',{name:'移除景山公园',exact:true}).waitFor();
     return {screenshot:await shot('restored-draft')};
   });
 }
 if(mode==='auth') {
   await check('AUTH-02',async()=>{
     const headers={'Content-Type':'application/json'};
     const a=await context.request.post(base+'/api/auth/login',{headers,data:{email:auth.email,password:'Incorrect-issue46-password'}});
     const b=await context.request.post(base+'/api/auth/login',{headers,data:{email:'nonexistent-issue46@example.invalid',password:'Incorrect-issue46-password'}});
     assert.equal(a.status(),401);assert.equal(b.status(),401);assert.deepEqual(await a.json(),await b.json());
     const token=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('travel:integration-session')).accessToken);
     await page.getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:'退出登录',exact:true}).click();await page.getByRole('button',{name:'登录',exact:true}).waitFor();
     const revoked=await context.request.get(base+'/api/users/me',{headers:{Authorization:'Bearer '+token}});assert.equal(revoked.status(),401);
     return {wrongPassword:a.status(),unknownAccount:b.status(),logoutOldToken:revoked.status()};
   });
   await check('SMK-14',async()=>{await login();await page.reload({waitUntil:'networkidle'});await page.getByRole('heading',{name:'我的行程',exact:true}).waitFor();return {screenshot:await shot('relogin')};});
 }
 if(mode==='home') {
   await check('HOME-03',async()=>{
     await page.getByRole('button',{name:'旅行助手',exact:true}).click();
     const input=page.getByRole('textbox',{name:'例如：有什么景点推荐？',exact:true});await input.fill('请推荐北京适合步行游玩的景点，不需要具体票价。');
     await page.getByRole('button',{name:'发送',exact:true}).click();
     await page.getByRole('button',{name:'发送',exact:true}).waitFor({state:'visible',timeout:55000});
     await page.waitForTimeout(2000);
     const text=await page.locator('body').innerText();fs.writeFileSync(path.join(__dirname,tag+'-chat.txt'),text);
     return {screenshot:await shot('chat'),text:text.slice(-3000)};
   });
 }
 if(mode==='errors') {
   await check('ERR-03',async()=>{const token=auth.session.accessToken;const r=await context.request.get(base+'/api/trips/00000000-0000-4000-8000-000000000001',{headers:{Authorization:'Bearer '+token}});assert.equal(r.status(),404);return {status:r.status()};});
   await check('ERR-08',async()=>{
     await page.route('**/api/trips?*',async route=>{await new Promise(r=>setTimeout(r,1200));await route.continue().catch(()=>{});});
     await page.reload({waitUntil:'domcontentloaded'});await page.getByText('正在读取行程…',{exact:true}).waitFor({timeout:15000});
     await page.getByRole('button',{name:'＋ 新建行程'}).waitFor({timeout:15000});await page.unrouteAll({behavior:'wait'});return {screenshot:await shot('slow-network')};
   });
   await check('ERR-01',async()=>{
     await page.getByRole('button',{name:'＋ 新建行程'}).click();await page.getByLabel('出发日期',{exact:true}).fill('2026-12-22');
     await context.setOffline(true);await page.getByRole('button',{name:'保存草稿',exact:true}).click();const notice=page.getByRole('status').filter({hasText:'无法连接服务器'});await notice.waitFor();
     assert.equal(await page.getByLabel('出发日期',{exact:true}).inputValue(),'2026-12-22');const detail={screenshot:await shot('offline-preserves-input'),notice:await notice.innerText()};await context.setOffline(false);return detail;
   });
   await check('ERR-02',async()=>{
     await context.setOffline(false);await page.evaluate(()=>{const s=JSON.parse(sessionStorage.getItem('travel:integration-session'));s.expiresAt='2000-01-01T00:00:00Z';sessionStorage.setItem('travel:integration-session',JSON.stringify(s));});
     await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:'登录',exact:true}).waitFor();return {screenshot:await shot('expired-session')};
   });
 }
 if(mode==='performance') {
   const nav=async(name)=>{await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name,exact:true}).click();await page.getByText('正在打开页面…',{exact:true}).waitFor({state:'hidden'});};
   await check('PERF-01',async()=>{
     const start=results.network.length;await page.reload({waitUntil:'networkidle'});await nav('旅行助手');await page.waitForTimeout(5000);
     const req=results.network.slice(start);const counts={};for(const r of req.filter(x=>x.method==='GET'&&x.path.startsWith('/api/'))) counts[r.path]=(counts[r.path]||0)+1;
     const timing=await page.evaluate(()=>({navigation:performance.getEntriesByType('navigation').map(x=>({domContentLoaded:x.domContentLoadedEventEnd,load:x.loadEventEnd})),paint:performance.getEntriesByType('paint').map(x=>({name:x.name,ms:x.startTime}))}));
     return {counts,timing,duplicatePaths:Object.fromEntries(Object.entries(counts).filter(([k,v])=>v>1))};
   });
   await check('PERF-03',async()=>{
     await nav('足迹');await page.getByRole('group',{name:'全国足迹分布图',exact:true}).waitFor();const switches=[];
     for(let i=0;i<5;i++)for(const [province,count] of [['浙江省',11],['四川省',21]]){
       const t=Date.now();await page.getByRole('button',{name:province,exact:true}).last().click();const map=page.getByRole('group',{name:'省级足迹分布图',exact:true});await map.waitFor({timeout:15000});
       const names=[...new Set((await map.getByRole('button').evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-label')))).filter(Boolean))];assert.equal(names.length,count);switches.push({province,cities:names.length,ms:Date.now()-t});
       await page.getByRole('button',{name:'← 返回全国地图',exact:true}).click();await page.getByRole('group',{name:'全国足迹分布图',exact:true}).waitFor();
     }
     return {switches,screenshot:await shot('map-after-five-rounds')};
   });
   await check('PERF-02',async()=>{
     await nav('行程');await page.getByRole('button',{name:/^查看行程北京 2 日游/}).first().click();await page.getByRole('region',{name:'每日行程'}).waitFor();const timings=[];
     for(let i=0;i<20;i++){const t=Date.now();await page.getByRole('button',{name:`第 ${i%2+1} 天 2026-12-${i%2+20}`,exact:true}).click();timings.push(Date.now()-t);}
     return {operations:20,maxMs:Math.max(...timings),screenshot:await shot('date-switches')};
   });
 }
 if(mode==='soak') {
   await check('PERF-02-10MIN',async()=>{
     const start=Date.now(),rounds=[];while(Date.now()-start<600000){
       await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'足迹',exact:true}).click();await page.getByRole('group',{name:'全国足迹分布图',exact:true}).waitFor();
       const t=Date.now();await page.getByRole('button',{name:'浙江省',exact:true}).last().click();await page.getByRole('group',{name:'省级足迹分布图',exact:true}).waitFor();
       await page.getByRole('button',{name:'← 返回全国地图',exact:true}).click();await page.getByRole('group',{name:'全国足迹分布图',exact:true}).waitFor();
       await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'行程',exact:true}).click();await page.getByRole('heading',{name:'我的行程',exact:true}).waitFor();
       rounds.push({elapsedMs:Date.now()-start,operationMs:Date.now()-t});fs.writeFileSync(path.join(__dirname,tag+'-progress.json'),JSON.stringify({start,rounds}));
       await page.waitForTimeout(20000);
     }
     return {elapsedMs:Date.now()-start,rounds:rounds.length,maxOperationMs:Math.max(...rounds.map(x=>x.operationMs)),pageErrors:results.console,screenshot:await shot('soak')};
   });
 }
 if(mode==='layout') {
   await check('SMK-13',async()=>{
     const rows=[];for(const width of [1280,390]){
       await page.setViewportSize({width,height:width===390?844:900});
       for(const label of ['行程','足迹','我的']){
         await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:label,exact:true}).click();
         if(label==='行程')await page.getByRole('button',{name:'＋ 新建行程',exact:true}).waitFor();
         if(label==='足迹')await page.getByRole('group',{name:'全国足迹分布图',exact:true}).waitFor();
         if(label==='我的')await page.getByRole('button',{name:'编辑资料',exact:true}).waitFor();
         const sizes=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));assert.ok(sizes.scroll<=sizes.client);
         rows.push({width,label,...sizes,screenshot:await shot(width+'-'+label)});
       }
     }return rows;
   });
 }
 if(mode==='mobile-auth') {
   await check('SMK-13',async()=>{
     await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'足迹',exact:true}).click();await page.getByRole('group',{name:'全国足迹分布图',exact:true}).waitFor();
     const size=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));assert.equal(size.client,390);assert.equal(size.scroll,390);
     return {freshLogin:true,flow:'登录→我的行程→足迹',viewport:'390x844',screenshot:await shot('mobile-login-trip-footprint')};
   });
 }
 if(mode==='quick') {
   await check('HOME-04',async()=>{
     await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'旅行助手',exact:true}).click();
     const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.includes('/chat'),{timeout:55000});
     await page.getByRole('button',{name:'推荐附近值得去的景点',exact:true}).click();const r=await response;assert.equal(r.status(),200);
     assert.ok(await page.getByText('推荐附近值得去的景点',{exact:true}).count()>=2);
     await page.setViewportSize({width:390,height:844});await page.getByRole('textbox',{name:'例如：有什么景点推荐？',exact:true}).waitFor();
     return {status:r.status(),screenshot:await shot('quick-question')};
   });
 }
 results.finishedAt=new Date().toISOString();
 fs.writeFileSync(path.join(__dirname,tag+'.json'),JSON.stringify(results,null,2));
 console.log(JSON.stringify({tag,version:results.version,checks:results.checks},null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(async()=>{await browser?.close();});
