import { Challenge, type ChallengeContext } from '../src/types'
export const challenge = new Challenge({
  browser: 'chrome', timeoutMilliseconds: 30_000,
  inputs: { action: { pattern: '^test$' } },
  handler: async (ctx: ChallengeContext) => {
    const page = await ctx.browserContext.newPage()
    try {
      const response = await page.goto('https://__HOST__:__HTTPS_PORT__', { timeout: 15000 })
      if (!response?.ok()) { ctx.output.fatal('challenge', 'HTTP request failed'); return }
      ctx.output.info('challenge', 'Browser test passed', { status: response.status() })
    } finally { await page.close() }
  },
  hooksConfig: { showNavigation: true, limitTabsNumber: 2 },
  restrictDomains: { host: { allowRegex: [{ pattern: '^__HOST_REGEX__$' }], disallowRegex: [{ pattern: '.*' }] } },
})
