import { expect, test } from './fixtures'

test('@game-overview tool activation and single-frame reads follow visible targets', async ({
  app,
  page,
}) => {
  test.skip(
    process.env.AUTO_MAS_E2E_IN_PLACE === '1' || process.env.AUTO_MAS_E2E_REAL === '1',
    'Requires the optional overview wheel and an isolated profile'
  )
  const backend = 'http://127.0.0.1:' + (process.env.AUTO_MAS_E2E_BACKEND_PORT ?? '36174')
  const post = async (path: string, data: object) => {
    const response = await page.request.post(backend + path, { data })
    expect(response.ok()).toBe(true)
    const body = await response.json()
    expect(body.code, body.message).toBe(200)
    return body
  }
  const { data: records } = await post('/api/plugin_registry/get', {})
  const record = Object.values(records).find(
    (row): row is { uid: string; info: { state: string } } =>
      (row as { info?: { plugin_name?: string } }).info?.plugin_name === 'running_overview'
  )
  expect(record).toBeDefined()
  const command = async (field: 'enable' | 'disable') => {
    const { triggerTasks } = await post('/api/plugin_registry/update', {
      recordId: record!.uid,
      data: { info: { [field]: true } },
    })
    const taskId = triggerTasks[`info.${field}`]
    await expect
      .poll(async () => (await post('/api/background_tasks/get', { taskId })).data.state)
      .toBe('succeeded')
  }
  // 当前宿主会在创建隔离环境时启用额外的 wheel。
  if (record!.info.state === 'enabled') await command('disable')
  const name = 'LDPlayer · Test device'
  const key = '00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002'
  let sid: number | null = 2
  const reads = { desktop: 0, device: 0 }
  let heldFrame: Promise<void> | undefined
  let releaseFrame: (() => void) | undefined
  await app.goto('/tools')
  const tools = page.locator('.tools-page')
  await expect(tools).toBeVisible()
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 160
    canvas.height = 90
    return canvas.toDataURL('image/jpeg').split(',')[1]!
  })
  const overview = page.getByRole('tab', { name: 'Running overview', exact: true })
  const panel = page.locator('.ro-overview-panel')
  await expect(overview).toHaveCount(0)
  try {
    await page.evaluate(() => {
      Object.assign(window.electronAPI, {
        authorizeLocalTool: async () => 'browser-fixture',
        onDesktopSessionConnectionChanged(fn: (sid: number | null) => void) {
          const listener = (event: Event) => fn((event as CustomEvent<number | null>).detail)
          window.addEventListener('fixture-session', listener)
          return () => window.removeEventListener('fixture-session', listener)
        },
      })
    })
    await page.route('**/api/plugin/running_overview/targets', route => {
      expect(route.request().headers()['x-mas-local-tool']).toBe('browser-fixture')
      return route.fulfill({
        json: {
          targets: [
            ...(sid === null
              ? []
              : [{ key: 'desktop', desktop: true, sessionId: sid, preview: true }]),
            { key, name: 'Test device', installation: 'LDPlayer', preview: true },
          ],
        },
      })
    })
    await page.route('**/api/plugin/running_overview/frame', async route => {
      expect(route.request().headers()['x-mas-local-tool']).toBe('browser-fixture')
      const target = route.request().postDataJSON()
      if (target.key === 'desktop') {
        if (target.sessionId !== sid)
          return route.fulfill({ status: 409, json: { detail: 'Session disconnected' } })
        reads.desktop++
      } else {
        expect(target.key).toBe(key)
        reads.device++
        await heldFrame
      }
      return route.fulfill({ json: { jpeg } })
    })
    expect(reads).toEqual({ desktop: 0, device: 0 })
    await command('enable')
    expect(
      (await page.request.get(backend + '/api/plugin/running_overview/targets')).status()
    ).toBe(403)
    await overview.click()
    await expect(panel.getByRole('img', { name, exact: true })).toBeVisible()
    await expect(panel.getByRole('img', { name: 'Desktop Session', exact: true })).toBeVisible()
    const device = panel.getByRole('img', { name, exact: true })
    const card = panel.locator('article').filter({ hasText: name })
    const beforeHold = reads.device
    heldFrame = new Promise<void>(resolve => {
      releaseFrame = resolve
    })
    await expect.poll(() => reads.device).toBe(beforeHold + 1)
    for (const visible of [false, true]) {
      await card.evaluate(
        (node, visible) =>
          new Promise<void>(resolve => {
            const observer = new IntersectionObserver(([entry]) => {
              if (entry?.isIntersecting === visible) {
                observer.disconnect()
                resolve()
              }
            })
            node.style.transform = visible ? '' : 'translateY(200vh)'
            observer.observe(node)
          }),
        visible
      )
    }
    await expect(device).toBeHidden()
    await panel.locator('summary').click()
    const toggle = panel.getByRole('checkbox', { name })
    await toggle.uncheck()
    await expect(panel.locator('fieldset')).toBeEnabled()
    await toggle.check()
    await expect(card).toBeVisible()
    const otherReads = reads.desktop
    await expect.poll(() => reads.desktop).toBeGreaterThan(otherReads)
    expect(reads.device).toBe(beforeHold + 1)
    releaseFrame?.()
    heldFrame = undefined
    await expect(device).toBeVisible()
    expect(reads.device).toBeGreaterThan(beforeHold + 1)
    await toggle.uncheck()
    await expect(panel.locator('fieldset')).toBeEnabled()
    const before = { ...reads }
    await expect.poll(() => reads.desktop).toBeGreaterThan(before.desktop)
    expect(reads.device).toBe(before.device)
    await app.evidence('running-overview-selection')
    await app.goto('/plugins')
    await expect(tools).toHaveCount(0)
    await expect(page.locator('.ro-overview-panel')).toHaveCount(0)
    await app.goto('/tools')
    await overview.click()
    await expect(panel.getByRole('img', { name: 'Desktop Session', exact: true })).toBeVisible()
    expect(reads.device).toBe(before.device)
    sid = null
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent('fixture-session', { detail: null }))
    )
    await expect(panel.getByRole('img', { name: 'Desktop Session' })).toHaveCount(0)
    sid = 3
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent('fixture-session', { detail: 3 }))
    )
    await expect(panel.getByRole('img', { name: 'Desktop Session' })).toBeVisible()
    expect(reads.device).toBe(before.device)
  } finally {
    releaseFrame?.()
    await command('disable')
  }
  await expect(overview).toHaveCount(0)
})
