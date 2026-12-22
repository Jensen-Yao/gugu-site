async page => {
  const base = new URL(page.url())
  if (!['localhost', '127.0.0.1', 'jensen-yao.github.io'].includes(base.hostname)) throw new Error('Open the local or deployed GuGu product website first')
  base.search = ''
  base.hash = ''
  const checks = [], errors = [], badResources = []
  function check(passed, label) {
    if (!passed) throw new Error(label)
    checks.push(label)
  }
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.url().startsWith(base.origin + '/') && response.status() >= 400) badResources.push(response.url())
  })
  await page.setViewportSize({ width:1440, height:950 })
  await page.goto(base.href)
  await page.evaluate(() => document.fonts.ready)
  check(await page.getByRole('heading', {level:1}).count() === 1, 'single product heading')
  const versionInfo = await page.evaluate(async () => (await fetch('./windows-release.json')).json())
  const installer = versionInfo.assets?.find(asset => asset.arch === 'x64' && asset.runtime === 'tauri')
  check(versionInfo.runtime === 'tauri' && installer?.name === `GuGu.AI_${versionInfo.version}_x64-setup.exe` &&
    installer.size > 0 && /^[a-f0-9]{64}$/.test(installer.sha256), 'Windows x64 package, runtime and checksum')
  check((await page.title()).includes(versionInfo.version) &&
    (await page.locator('.edition b span').innerText()) === versionInfo.version &&
    (await page.locator('#start .version').innerText()).endsWith(versionInfo.version), 'consistent public Windows version')
  await page.locator('.desk-shot img').evaluate(img => img.decode())
  check(await page.locator('.desk-shot img').evaluate(img => img.naturalWidth >= 1440), 'full Windows terminal screenshot')
  const ids = ['strategy', 'factor', 'agent', 'learn']
  for (const id of ids) {
    const tab = page.locator('#tab-' + id)
    await tab.click()
    const panel = page.locator('#preview-' + id)
    check(await panel.isVisible() && await page.getByRole('tabpanel').count() === 1, id + ' panel selection')
    await panel.locator('img').evaluate(img => img.decode())
    check(await panel.locator('img').evaluate(img => img.naturalWidth >= 1400 && !!img.alt), id + ' loads original screenshot')
    await panel.locator('a.zoom').last().click()
    const viewer = page.getByRole('dialog')
    check(await viewer.isVisible() && await viewer.locator('img').getAttribute('src') === await viewer.locator('#image-original').getAttribute('href'), id + ' opens correct original')
    await page.keyboard.press('Escape')
    check(!await viewer.isVisible() && await panel.locator('a.zoom').last().evaluate(link => document.activeElement === link), id + ' returns keyboard focus')
  }
  await page.locator('#tab-learn').focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  check(await page.locator('#tab-factor').getAttribute('aria-selected') === 'true', 'arrow key selects adjacent research view')
  await page.reload()
  check(await page.locator('#preview-factor').isVisible(), 'link to selected panel survives reload')
  const appearance = page.getByLabel('网页外观')
  await appearance.selectOption('dark')
  await page.reload()
  check(await appearance.inputValue() === 'dark' && await page.locator('html').evaluate(el => getComputedStyle(el).colorScheme) === 'dark', 'theme survives reload')
  await appearance.selectOption('auto')
  await page.emulateMedia({colorScheme:'light'})
  check(await page.locator('html').evaluate(el => getComputedStyle(el).colorScheme) === 'light', 'system light appearance')
  await page.emulateMedia({colorScheme:'dark'})
  check(await page.locator('html').evaluate(el => getComputedStyle(el).colorScheme) === 'dark', 'system dark appearance')
  for (const width of [1440, 1024, 768, 620, 390, 320]) {
    await page.setViewportSize({width, height:900})
    for (const id of ids) {
      await page.locator('#tab-' + id).click()
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width + 'px no overflow in ' + id)
    }
  }
  const example = page.getByText('怎样核对一份回测的样本和收益？', {exact:true})
  await example.click()
  await page.getByRole('link', {name:'查看 Windows 报告原图'}).click()
  const exampleImage = page.getByRole('dialog').locator('img')
  await exampleImage.evaluate(img => img.decode())
  check(await exampleImage.evaluate(img => img.naturalWidth >= 1400 && img.alt.includes('七年回测')), 'real ETF report opens from guide')
  await page.keyboard.press('Escape')
  await example.click()
  const question = page.locator('.guide-list details').last()
  await question.locator('summary').click()
  check(await question.locator('p').isVisible(), 'guide expands')
  await question.locator('summary').click()
  check(!await question.locator('p').isVisible(), 'guide collapses')
  check((await page.locator('#start').innerText()).includes('访问权限') && (await page.locator('#start a').innerText()).includes(versionInfo.version), 'release route and access requirements')
  check((await page.locator('#start a').getAttribute('href')).endsWith('/releases/tag/v' + versionInfo.version), 'desktop update channel matches the Windows download')
  const reading = page.locator('details').filter({hasText:'怎样连续复盘一组股票'})
  await reading.locator('summary').click()
  for (const name of ['查看涨幅榜实拍','查看分钟定位实拍']) {
    await reading.getByRole('link',{name}).click()
    await page.waitForFunction(() => {
      const img = document.querySelector('#lightbox[open] .viewer-image img')
      return img?.complete && img.naturalWidth >= 1200
    })
    check(await page.locator('#lightbox').isVisible(), name)
    await page.locator('#image-close').click()
  }
  const broken = await page.locator('a[href^="#"]').evaluateAll(links => links.filter(link => !document.getElementById(link.hash.slice(1))).map(link => link.hash))
  check(!broken.length, 'all local navigation anchors exist')
  await page.goto(new URL('demo.html', base).href, {waitUntil:'commit'})
  await page.waitForURL('**/#workflow')
  check(await page.locator('#workflow').isVisible(), 'legacy demo URL opens research gallery')
  await page.goto(base.href + '#tab-market')
  await page.waitForURL('**/#preview-market')
  check(await page.locator('#preview-market').isVisible(), 'legacy chart link opens current terminal')
  await page.emulateMedia({ reducedMotion:'reduce' })
  check(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior) === 'auto', 'reduced motion uses native unanimated navigation')
  check(!await page.locator('input[type=password], form').count(), 'showcase collects no credentials')
  check(!badResources.length, 'all local resources load')
  check(!errors.length, 'no page script errors')
  return {base:base.href, checks, errors, badResources}
}
