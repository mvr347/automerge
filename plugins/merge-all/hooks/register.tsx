import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Phase } from '../types'

const phase = atom({ plugin: 'merge-all', key: 'phase' } as const, 'idle' as Phase)
const report = atom({ plugin: 'merge-all', key: 'report' } as const, '')

const OWNER = 'mvr347'
const BRANCH_PREFIX = 'ccr-c72ac3b9-p2hg8c'
const REPOS = [
  'Vesuvio', 'LoveClans', 'LoveCore', 'LoveActivities', 'LoveAdaptation', 'LoveAuth', 'LoveBrew',
  'LoveChatFilter', 'LoveBehaivor', 'LoveChat', 'LoveContracts', 'LoveWebAdmin', 'LoveClaims',
  'LoveDuels', 'LoveHunt', 'LoveEssential-', 'LoveLeaderboards', 'LoveShop', 'LoveSubnames',
  'LoveTrades', 'LoveTweaks',
]

type Run = (argv: string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }>

// Merges open PRs of this session's branches, lowest number first, so stacked PRs land in order.
async function mergeAll(run: Run): Promise<string> {
  const lines: string[] = []
  for (const repo of REPOS) {
    const base = await run(['gh', 'api', `repos/${OWNER}/${repo}`, '--jq', '.default_branch'])
    if (base.exitCode !== 0) {
      lines.push(`${repo}: нет доступа`)
      continue
    }
    const main = base.stdout.trim()
    const list = await run([
      'gh', 'api', `repos/${OWNER}/${repo}/pulls?state=open&per_page=100`,
      '--jq', '.[] | [.number, .head.ref] | @tsv',
    ])
    const prs = list.stdout
      .split('\n')
      .map(l => l.split('\t'))
      .filter((p): p is [string, string] => p.length === 2 && (p[1] ?? '').startsWith(BRANCH_PREFIX))
      .map(p => ({ n: Number(p[0]), ref: p[1] }))
      .sort((a, b) => a.n - b.n)
    for (const pr of prs) {
      const url = `repos/${OWNER}/${repo}/pulls/${pr.n}`
      // A stacked PR targets the previous branch; point it at the default branch before merging.
      await run(['gh', 'api', '-X', 'PATCH', url, '-f', `base=${main}`])
      let merged = false
      let why = ''
      for (let attempt = 0; attempt < 4 && !merged; attempt++) {
        const r = await run(['gh', 'api', '-X', 'PUT', `${url}/merge`, '-f', 'merge_method=merge'])
        merged = r.exitCode === 0
        if (!merged) {
          why = (r.stderr || r.stdout).replace(/\s+/g, ' ').slice(0, 90)
          await run(['sleep', '4']) // GitHub computes mergeability lazily after a retarget
        }
      }
      lines.push(merged ? `✔ ${repo} #${pr.n}` : `✘ ${repo} #${pr.n}: ${why}`)
    }
  }
  return lines.length ? lines.join('\n') : 'Открытых PR нет'
}

export const register: Register = on => {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const current = await read($, phase)
    const text = await read($, report)
    const { Box, Button, Text } = $.ui.resolve(e)

    const start = async () => {
      await update($, phase, () => 'running' as Phase)
      await update($, report, () => 'Мерж идёт…')
      let result: string
      try {
        result = await mergeAll(argv => $.process.run(argv, { timeoutMs: 60_000 }))
      } catch (err) {
        result = `Ошибка: ${String(err)}`
      }
      await update($, report, () => result)
      await update($, phase, () => 'idle' as Phase)
      $.ui.toast('Мерж завершён')
    }

    return (
      <Box flexDirection="column">
        <Box>
          {current === 'idle' && (
            <Button key="go" label="⇄ Замержить всё" onPress={() => update($, phase, () => 'confirm' as Phase)} />
          )}
          {current === 'confirm' && (
            <Box>
              <Text>Слить все открытые PR сессии в основную ветку? </Text>
              <Button key="yes" label="Да, мержить" onPress={start} />
              <Button key="no" label="Отмена" onPress={() => update($, phase, () => 'idle' as Phase)} />
            </Box>
          )}
          {current === 'running' && <Text dimColor>Мерж идёт…</Text>}
          {text !== '' && current === 'idle' && (
            <Button key="clear" label="Скрыть отчёт" onPress={() => update($, report, () => '')} />
          )}
        </Box>
        {text !== '' && <Text dimColor>{text}</Text>}
      </Box>
    )
  })
}
