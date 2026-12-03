// Renders every posts/*.json that has no matching .png, using template/post-template.html.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..');
  const tpl = fs.readFileSync(path.join(root, 'template/post-template.html'), 'utf8');
  const postsDir = path.join(root, 'posts');
  const jobs = fs.readdirSync(postsDir).filter(f => f.endsWith('.json') && !fs.existsSync(path.join(postsDir, f.replace(/\.json$/, '.png'))));
  if (!jobs.length) { console.log('nothing to render'); return; }
  const browser = await chromium.launch();
  for (const f of jobs) {
    const data = fs.readFileSync(path.join(postsDir, f), 'utf8');
    JSON.parse(data); // fail loudly on bad JSON
    const html = tpl.replace(/(<script id="data" type="application\/json">)[\s\S]*?(<\/script>)/, (_, a, b) => a + '\n' + data.replace(/<\//g, '<\\/') + '\n' + b);
    const tmp = path.join(root, 'template', '_render.html');
    fs.writeFileSync(tmp, html);
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
    await page.goto('file://' + tmp);
    await page.evaluate(() => document.fonts.ready);
    const over = await page.evaluate(() => document.querySelector('.foot').getBoundingClientRect().bottom > 1350);
    if (over) console.warn('WARNING: content overflows in ' + f);
    await page.screenshot({ path: path.join(postsDir, f.replace(/\.json$/, '.png')), type: 'png' });
    await page.close(); fs.unlinkSync(tmp);
    console.log('rendered ' + f);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
