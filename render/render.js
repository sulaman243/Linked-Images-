// Renders every posts/*.json that has no matching .png.
//  - default layout: template/post-template.html -> still PNG
//  - "layout": "diagram": template/diagram-template.html -> looping animated GIF (dots moving
//    along the connectors) + a still PNG of one frame. The GIF is written first, so when the
//    PNG exists the GIF is ready too.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync, execSync } = require('child_process');
// ffmpeg: use the system one, otherwise fetch a static build into a separate folder
// (kept apart from node_modules so it doesn't disturb the playwright install).
let FFMPEG = null;
function ffmpeg() {
  if (FFMPEG) return FFMPEG;
  try { execSync('ffmpeg -version', { stdio: 'ignore' }); return (FFMPEG = 'ffmpeg'); } catch (e) {}
  const dir = path.join(require('os').tmpdir(), 'ffm');
  execSync('npm i --prefix ' + JSON.stringify(dir) + ' ffmpeg-static@5.2.0', { stdio: 'inherit' });
  return (FFMPEG = require(path.join(dir, 'node_modules', 'ffmpeg-static')));
}
(async () => {
  const root = path.resolve(__dirname, '..');
  const tpls = {
    list: fs.readFileSync(path.join(root, 'template/post-template.html'), 'utf8'),
    diagram: fs.readFileSync(path.join(root, 'template/diagram-template.html'), 'utf8'),
  };
  const postsDir = path.join(root, 'posts');
  const jobs = fs.readdirSync(postsDir).filter(f => f.endsWith('.json') && !fs.existsSync(path.join(postsDir, f.replace(/\.json$/, '.png'))));
  if (!jobs.length) { console.log('nothing to render'); return; }
  const browser = await chromium.launch();
  for (const f of jobs) {
    const data = fs.readFileSync(path.join(postsDir, f), 'utf8');
    const json = JSON.parse(data); // fail loudly on bad JSON
    const isDiagram = json.layout === 'diagram';
    const tpl = isDiagram ? tpls.diagram : tpls.list;
    const html = tpl.replace(/(<script id="data" type="application\/json">)[\s\S]*?(<\/script>)/, (_, a, b) => a + '\n' + data.replace(/<\//g, '<\\/') + '\n' + b);
    const tmp = path.join(root, 'template', '_render.html');
    fs.writeFileSync(tmp, html);
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
    await page.goto('file://' + tmp);
    await page.evaluate(() => document.fonts.ready);
    const over = await page.evaluate(() => document.querySelector('.foot').getBoundingClientRect().bottom > 1350);
    if (over) console.warn('WARNING: content overflows in ' + f);
    const png = path.join(postsDir, f.replace(/\.json$/, '.png'));
    if (isDiagram) {
      await page.evaluate(() => window.ready);
      const loop = await page.evaluate(() => window.LOOP_MS);
      const fps = 15, n = Math.round(loop / 1000 * fps);
      const frames = fs.mkdtempSync(path.join(root, 'template', '_frames-'));
      for (let i = 0; i < n; i++) {
        await page.evaluate(ms => window.renderFrame(ms), i * 1000 / fps);
        await page.screenshot({ path: path.join(frames, String(i).padStart(4, '0') + '.png'), type: 'png' });
      }
      const gif = png.replace(/\.png$/, '.gif');
      execFileSync(ffmpeg(), ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(frames, '%04d.png'),
        '-vf', 'scale=864:1080:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
        '-loop', '0', gif]);
      // LinkedIn GIF limit: width x height x frames <= 36,152,320 (864x1080x36 = 33.6M)
      if (864 * 1080 * n > 36152320) console.warn('WARNING: GIF exceeds LinkedIn pixel budget in ' + f);
      fs.rmSync(frames, { recursive: true, force: true });
      console.log('gif ' + (fs.statSync(gif).size / 1e6).toFixed(2) + ' MB');
      // the workflow's commit step only adds *.png, so stage the GIF here (it is committed with the PNG)
      try { execFileSync('git', ['add', gif], { cwd: root }); } catch (e) { console.warn('could not stage ' + gif); }
      await page.evaluate(ms => window.renderFrame(ms), loop * 0.3);
    }
    await page.screenshot({ path: png, type: 'png' });
    await page.close(); fs.unlinkSync(tmp);
    console.log('rendered ' + f);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
