const fs = require('fs')
const path = require('path')

describe('Cloudflare assessment production release contract', () => {
  test('assessment Worker promotion preserves configured Cloudflare variables', () => {
    const workflowPath = path.join(__dirname, '../../../.github/workflows/cloudflare-assessment-production-deploy.yml')
    const workflow = fs.readFileSync(workflowPath, 'utf8')
    expect(workflow).toContain('wrangler@4.156.0 deploy --config wrangler.jsonc --keep-vars')
    expect(workflow).not.toMatch(/vercel deploy/i)
    const configPath = path.join(__dirname, '../../wrangler.jsonc')
    const config = fs.readFileSync(configPath, 'utf8')
    expect(config).toContain('"redactQueryString": true')
    expect(config).toContain('"headSamplingRate": 0.1')
    expect(config).toContain('"enabled": false')
  })
})
