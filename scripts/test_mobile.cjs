// Run with Node.js, playwright-core and installed Microsoft Edge.
const {chromium}=require('playwright-core');
const http=require('node:http');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const server=http.createServer(async(req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
  const file=path.resolve(root,name);
  const type=types[path.extname(name)];
  if(!file.startsWith(root+path.sep)||!type)return res.writeHead(404).end();
  try{
    let data=await fs.readFile(file);
    if(name==='index.html')data=data.toString().replace(/^---[\s\S]*?---\s*/,'');
    res.setHeader('content-type',type);
    res.end(data);
  }catch{res.writeHead(404).end();}
});
async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({channel:'msedge',headless:true});
    const page=await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true,colorScheme:'dark'});
    page.setDefaultTimeout(4000);
    const errors=[];
    page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
    await page.route('https://**',route=>route.abort());
    await page.clock.setFixedTime(new Date('2026-12-17T10:00:00+10:00'));
    const origin='http://127.0.0.1:'+server.address().port+'/';
    const find=s=>page.locator(s);
    const preview=async name=>{
      if(process.env.MOBILE_PREVIEW)await page.screenshot({path:path.join(process.env.MOBILE_PREVIEW,name+'.png'),animations:'disabled'});
    };
    const open=async route=>{await page.goto(origin+'#'+route);await page.waitForLoadState('networkidle');};
    const nav=async route=>{await find('nav a[href="#'+route+'"]').click();await page.waitForURL('**/#'+route);};
    const ask=async q=>{
      await find('#ask-school input').fill(q);
      await find('#ask-school button').click();
      assert.equal(await find('.ask-question').innerText(),q);
      return find('.ask-answer').innerText();
    };
    const layout=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),page.url());
    await open('home');
    await nav('faq');
    assert.equal(await find('nav a').count(),6);
    assert.equal(await find('.helper-fab').count(),0);
    const faq=page.getByRole('region',{name:'Частые вопросы о ГТО'});
    assert.equal(await faq.locator('details').count(),9);
    assert.equal(await faq.getByRole('link',{name:'8 800 350 00 00'}).getAttribute('href'),'tel:+78003500000');
    for(const entry of await find('main details').all()){
      const q=await entry.locator('summary').innerText();
      const answer=await entry.locator('p').textContent();
      assert.equal(await ask(q),answer);
    }
    const uin='Что делать, если система не находит УИН?';
    assert.match(await ask(uin),/горячую линию/);
    assert.match(await ask('Когда ближайшие соревнования по шахматам?'),/18–21 декабря 2026/);
    assert.match(await find('.ask-panel a').getAttribute('href'),/#events/);
    await ask('Хочу заниматься плаванием');
    await ask('Для ребёнка 8 лет');
    assert.match(await ask('А в Хабаровске?'),/7 лет/);
    assert.equal(await find('[data-ask]').count(),0);
    await preview('assistant');
    const filters=new URLSearchParams((await find('.ask-panel a').first().getAttribute('href')).split('?')[1]);
    assert.deepEqual([filters.get('q'),filters.get('age'),filters.get('city')],['Плавание','8','Хабаровск']);
    await layout();
    await nav('saved');
    assert.match(await find('main').innerText(),/А в Хабаровске/);
    await nav('faq');
    await find('[data-reset-chat]').click();
    assert.equal(await find('.ask-answer').count(),0);
    await find('#global-search input').fill(uin);
    await find('#global-search input').press('Enter');
    await find('main details summary').first().click();
    assert.match(await find('main details[open]').innerText(),/горячую линию/);
    console.log('FAQ, search, events and context OK');
    await open('schedule?dept=resource&q=Плавание');
    const time=find('.my-time').first();
    const label=await time.innerText();
    await time.click();
    assert.equal(await time.getAttribute('aria-pressed'),'true');
    await nav('saved');
    await page.reload({waitUntil:'networkidle'});
    assert((await find('.training').innerText()).includes(label));
    assert.match(await find('.training').innerText(),/Ближайшая/i);
    await preview('saved');
    await page.route('**/data/feeds/resourceSchedule.json',async route=>{
      const source=await route.fetch();
      await route.fulfill({json:{...await source.json(),tables:[]}});
    });
    await open('schedule?dept=resource');
    await find('[data-sync="resourceSchedule"]').click();
    await page.getByText('Расписание не найдено',{exact:true}).waitFor();
    await nav('saved');
    assert.match(await find('.training').innerText(),/Нет в текущем расписании/i);
    await page.unroute('**/data/feeds/resourceSchedule.json');
    await open('schedule?dept=resource');
    await find('[data-sync="resourceSchedule"]').click();
    await find('.my-time').first().waitFor();
    await nav('saved');
    assert.match(await find('.training').innerText(),/Ближайшая/i);
    assert.equal(await find('.ask-question').count(),0);
    await find('.my-docs summary').first().click();
    await find('.my-docs input').first().check();
    assert.match(await find('.my-docs .tag').first().innerText(),/1 из/);
    await open('admission?dept=resource');
    assert(await find('[data-check]').first().isChecked());
    await nav('saved');
    await find('.training button').click();
    assert.equal(await find('.training').count(),0);
    console.log('Weekly schedule, persistence and checklist OK');
    await open('dept/gto?tab=faq');
    await faq.waitFor();
    await open('catalog');
    await find('[data-filter=q]').fill('плавание');
    await page.waitForURL(/catalog\?q=/);
    await find('article a[href^="#schedule"]').first().click();
    await page.waitForURL(/#schedule/);
    await page.waitForLoadState('networkidle');
    await find('.my-time').first().waitFor();
    for(const width of [320,360,430,1024]){
      await page.setViewportSize({width,height:800});
      for(const route of ['faq','saved','more','home','catalog','events']){
        await nav(route);
        await layout();
        assert(await find('nav a').evaluateAll(links=>links.every(a=>a.scrollWidth<=a.clientWidth+1)),'Navigation '+width);
      }
    }
    await nav('faq');
    await page.setViewportSize({width:360,height:800});
    await find('[data-a11y]').click();
    await find('[data-a11y-size]').last().click();
    await ask('Как проверить, присвоен ли знак ГТО?');
    await layout();
    await nav('saved');
    await layout();
    assert.deepEqual(errors,[]);
    console.log('Navigation, filters and layout OK');
  }finally{await browser?.close();server.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
