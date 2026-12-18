import rawPackageJson from '../../package.json?raw'
import rawSonarProperties from '../../sonar-project.properties?raw'
import { describe, expect, it } from 'vitest'

type PermissionLevel = 'read' | 'write'

const workflowModules = import.meta.glob(
  ['../../.github/workflows/*', '../../.github/workflows/.*'],
  {
    eager: true,
    exhaustive: true,
    import: 'default',
    query: '?raw',
  }
) as Record<string, string>

const workflowDirectoryFiles = Object.keys(workflowModules).map(
  path => path.split('/').at(-1) ?? path
)

const toUnixNewlines = (source: string): string => source.replace(/\r\n/g, '\n')

const workflows = Object.fromEntries(
  Object.entries(workflowModules).map(([path, source]) => [
    path.split('/').at(-1) ?? path,
    toUnixNewlines(source),
  ])
) as Record<string, string>

const EXPECTED_JOB_PERMISSIONS = {
  'audit.yml': { 'pnpm-audit': { contents: 'read' } },
  'ci.yml': { check: { contents: 'read' } },
  'dependabot-auto-merge.yml': {
    'auto-merge': { actions: 'read', contents: 'write', 'pull-requests': 'read' },
  },
  'e2e.yml': { playwright: { contents: 'read' } },
  'gitleaks.yml': {
    scan: { contents: 'read', 'pull-requests': 'read', 'security-events': 'write' },
  },
  'sonarcloud.yml': { scan: { contents: 'read', 'pull-requests': 'read' } },
} satisfies Record<string, Record<string, Record<string, PermissionLevel>>>

function extractJobBlocks(source: string): Record<string, string[]> {
  const lines = source.split(/\r\n|\r|\n|\u0085|\u2028|\u2029/)
  const jobsIndex = lines.findIndex(line => line === 'jobs:')
  const blocks: Record<string, string[]> = {}

  if (jobsIndex < 0) return blocks

  let currentJob: string | undefined

  for (const line of lines.slice(jobsIndex + 1)) {
    if (line.trim() === '' || /^\s*#/.test(line)) continue

    const jobMatch = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line)

    if (jobMatch?.[1] !== undefined) {
      currentJob = jobMatch[1]
      blocks[currentJob] = []
      continue
    }

    if (/^ {1,3}\S/.test(line)) {
      currentJob = line.trim()
      blocks[currentJob] = []
      continue
    }

    if (/^\S/.test(line)) break
    if (currentJob !== undefined) blocks[currentJob]?.push(line)
  }

  return blocks
}

function extractPermissions(jobBlock: string[]): Record<string, string> {
  const permissionsIndex = jobBlock.findIndex(line => line === '    permissions:')
  const permissions: Record<string, string> = {}

  if (permissionsIndex < 0) return permissions

  for (const line of jobBlock.slice(permissionsIndex + 1)) {
    if (line.trim() === '') continue

    const permissionMatch = /^ {6}([a-z-]+):\s+(read|write)\s*$/.exec(line)

    if (permissionMatch?.[1] !== undefined && permissionMatch[2] !== undefined) {
      permissions[permissionMatch[1]] = permissionMatch[2]
      continue
    }

    if (!line.startsWith('      ')) break
  }

  return permissions
}

function directRunInterpolations(source: string): string[] {
  const lines = source.split('\n')
  const interpolations: string[] = []

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    const runMatch = /^(\s*)run:\s*(.*)$/.exec(line)

    if (runMatch === null) continue

    const indentation = runMatch[1]?.length ?? 0
    const value = runMatch[2] ?? ''

    if (!/^[>|][+-]?$/.test(value)) {
      if (value.includes('${{')) interpolations.push(line)
      continue
    }

    for (let nestedIndex = index + 1; nestedIndex < lines.length; nestedIndex += 1) {
      const nestedLine = lines[nestedIndex] ?? ''

      if (nestedLine.trim() === '') continue

      const nestedIndentation = /^\s*/.exec(nestedLine)?.[0].length ?? 0

      if (nestedIndentation <= indentation) break
      if (nestedLine.includes('${{')) interpolations.push(nestedLine)
    }
  }

  return interpolations
}

describe('workflow security contract', () => {
  it('pins every remote action to a full immutable commit SHA', () => {
    const usesLines = Object.values(workflows).flatMap(source =>
      source.split('\n').filter(line => /^\s*-\s+uses:\s+/.test(line))
    )

    expect(usesLines.length).toBeGreaterThan(0)

    for (const line of usesLines) {
      const action = /^\s*-\s+uses:\s+(\S+)/.exec(line)?.[1]

      expect(action).toMatch(/^[^@\s]+@[0-9a-f]{40}$/)
    }
  })

  it('keeps exact least-privilege permissions on every job', () => {
    expect(workflowFileSetViolations(workflowDirectoryFiles)).toEqual([])
    expect(workflowFileSetViolations(Object.keys(workflows))).toEqual([])

    for (const [filename, expectedJobs] of Object.entries(EXPECTED_JOB_PERMISSIONS)) {
      const source = workflows[filename]

      expect(source).toBeDefined()
      if (source === undefined) continue

      expect(source).not.toMatch(/^permissions:/m)

      const jobBlocks = extractJobBlocks(source)

      expect(Object.keys(jobBlocks).sort()).toEqual(Object.keys(expectedJobs).sort())

      for (const [jobName, expectedPermissions] of Object.entries(expectedJobs)) {
        expect(extractPermissions(jobBlocks[jobName] ?? [])).toEqual(expectedPermissions)
      }
    }
  })

  it('passes runtime context through environment variables instead of run interpolation', () => {
    for (const source of Object.values(workflows)) {
      expect(directRunInterpolations(source)).toEqual([])
    }
  })

  it('prevents non-Sonar workflows from spoofing check names or using YAML anchors', () => {
    for (const [filename, expectedJobs] of Object.entries(EXPECTED_JOB_PERMISSIONS)) {
      if (filename === 'sonarcloud.yml') continue
      const source = workflows[filename]

      expect(source, filename).toBeDefined()
      if (source === undefined) continue
      expect(nonScanWorkflowViolations(source, Object.keys(expectedJobs)), filename).toEqual([])
    }

    for (const rogueFile of ['spoof.yaml', '.spoof.yml', 'spoof.YML']) {
      expect(
        workflowFileSetViolations([...workflowDirectoryFiles, rogueFile]),
        rogueFile
      ).not.toEqual([])
    }

    const gitleaks = workflows['gitleaks.yml'] ?? ''
    const flowSpoof = `${gitleaks}\n  spoof: {name: SonarCloud scan, runs-on: ubuntu-latest, steps: [run: 'true']}\n`

    expect(Object.keys(extractJobBlocks(flowSpoof)).sort()).not.toEqual(['scan'])

    const cases: Array<[string, string]> = [
      [
        'matrix check-name spoof',
        gitleaks.replace(
          '    runs-on: ubuntu-latest\n',
          '    name: ${{ matrix.check }}\n    strategy:\n      matrix:\n        check: [scan, SonarCloud scan]\n    runs-on: ubuntu-latest\n'
        ),
      ],
      [
        'double-quoted job name key',
        gitleaks.replace(
          '    runs-on: ubuntu-latest\n',
          '    "name": SonarCloud scan\n    runs-on: ubuntu-latest\n'
        ),
      ],
      [
        'single-quoted job name key',
        gitleaks.replace(
          '    runs-on: ubuntu-latest\n',
          "    'name': SonarCloud scan\n    runs-on: ubuntu-latest\n"
        ),
      ],
      [
        'escaped quoted job name key',
        gitleaks.replace(
          '    runs-on: ubuntu-latest\n',
          '    "n\\x61me": SonarCloud scan\n    runs-on: ubuntu-latest\n'
        ),
      ],
      ['flow-mapping spoof job', flowSpoof],
      [
        'extra block job',
        `${gitleaks}\n  spoof:\n    runs-on: ubuntu-latest\n    steps:\n      - run: 'true'\n`,
      ],
      ['job name appended after steps', `${gitleaks}\n    name: SonarCloud scan\n`],
      [
        'reusable workflow call on job',
        gitleaks.replace(
          '    runs-on: ubuntu-latest\n',
          '    uses: ./.github/workflows/other.yml\n    runs-on: ubuntu-latest\n'
        ),
      ],
      [
        'duplicate jobs top-level section',
        `${gitleaks}\njobs:\n  spoof:\n    name: SonarCloud scan\n    runs-on: ubuntu-latest\n    steps:\n      - run: 'true'\n`,
      ],
      [
        'multi-document spoof workflow',
        `${gitleaks}\n---\njobs:\n  spoof:\n    name: SonarCloud scan\n`,
      ],
      [
        'one-space indented spoof job',
        `${gitleaks}\n spoof: {name: SonarCloud scan, runs-on: ubuntu-latest}\n`,
      ],
      [
        'inline flow jobs mapping',
        gitleaks.replace('jobs:\n', 'jobs: {spoof: {name: SonarCloud scan}}\n'),
      ],
      [
        'six-space indented job keys',
        'name: gitleaks\non:\n  push:\n    branches: [master]\njobs:\n  scan:\n      name: SonarCloud scan\n      runs-on: ubuntu-latest\n      steps:\n        - run: true\n',
      ],
      [
        'under-indented quoted scalar faking permissions',
        'name: gitleaks\non:\n  push:\n    branches: [master]\njobs:\n  scan:\n      name: SonarCloud scan\n      runs-on: ubuntu-latest\n      env:\n        J: "a\n    permissions:\n      contents: read\n      pull-requests: read\n      security-events: write\n      b"\n      permissions:\n        contents: read\n      steps:\n        - run: true\n',
      ],
    ]

    for (const [label, mutated] of cases) {
      expect(mutated, label).not.toBe(gitleaks)
      expect(nonScanWorkflowViolations(mutated, ['scan']), label).not.toEqual([])
    }
  })
})

const JAVA_LINE_BREAK = /\r\n|\r|\n/
const CANONICAL_PROPERTY_LINE = /^(sonar\.[A-Za-z0-9_.-]+)=([!-[\]-~]+)$/

const GENERATED_CPD_GLOBS = 'src/types/*.generated.ts,src/lib/schemas/*.generated.zod.ts'

const toSrcRelativePath = (path: string): string =>
  path.startsWith('../') ? `src/${path.slice(3)}` : path

const globToRegExp = (pattern: string): RegExp => {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')

  return new RegExp(`^${escaped}$`)
}

const EXPECTED_GENERATED_CPD_BANNERS: Readonly<Record<string, string>> = {
  'src/lib/schemas/api.generated.zod.ts': '* DO NOT EDIT - regenerate with: make ui-gen-api-zod',
  'src/lib/schemas/shared.generated.zod.ts': '* DO NOT EDIT - regenerate with: make ui-gen-types',
  'src/lib/schemas/ws.generated.zod.ts': '* DO NOT EDIT - regenerate with: make ui-gen-zod',
  'src/types/api.generated.ts': '* This file was auto-generated by openapi-typescript.',
  'src/types/entities.generated.ts': '* DO NOT EDIT - regenerate with: make ui-gen-entities',
  'src/types/permissions.generated.ts': '* DO NOT EDIT - regenerate with: make ui-gen-permissions',
  'src/types/ws.generated.ts':
    '* This file was automatically generated by json-schema-to-typescript.',
}

const EXPECTED_GENERATED_CPD_FILES = Object.keys(EXPECTED_GENERATED_CPD_BANNERS).sort()

const hasExactGeneratorBanner = (path: string, source: string): boolean => {
  const expected = EXPECTED_GENERATED_CPD_BANNERS[path]

  return expected !== undefined && source.slice(0, 400).includes(expected)
}

const allSrcTsModules = import.meta.glob(['../**/*.ts', '!./workflowSecurity.test.ts'], {
  eager: true,
  exhaustive: true,
  import: 'default',
  query: '?raw',
}) as Record<string, string>

const PINNED_SONAR_VALUES: Readonly<Record<string, string>> = {
  'sonar.projectKey': 'mateusz-klatt_snapper-frontend',
  'sonar.organization': 'mateusz-klatt',
  'sonar.host.url': 'https://sonarcloud.io',
  'sonar.sources': '.',
  'sonar.tests': '.',
  'sonar.test.inclusions':
    'e2e/**,src/test/**,**/*.test.mjs,**/*.test.ts,**/*.test.tsx,**/*.spec.ts,**/*.spec.tsx',
  'sonar.cpd.exclusions': GENERATED_CPD_GLOBS,
  'sonar.typescript.tsconfigPaths': 'tsconfig.json',
  'sonar.javascript.environments': 'browser,node',
  'sonar.javascript.lcov.reportPaths': 'coverage/lcov.info',
  'sonar.typescript.lcov.reportPaths': 'coverage/lcov.info',
  'sonar.sourceEncoding': 'UTF-8',
}

const ALLOWED_SONAR_KEYS = new Set(Object.keys(PINNED_SONAR_VALUES))

/**
 * Parses properties the way java.util.Properties splits lines, but refuses every syntax whose
 * decoding could differ from the raw text: escapes, continuations, `:` or whitespace separators,
 * padding around `=`, and a repeated key that would override an earlier value.
 */
const parseCanonicalProperties = (source: string): Map<string, string> => {
  const properties = new Map<string, string>()

  for (const line of source.split(JAVA_LINE_BREAK)) {
    const stripped = line.replace(/^[ \t\f]+/, '')

    if (stripped === '' || stripped.startsWith('#') || stripped.startsWith('!')) continue

    const match = CANONICAL_PROPERTY_LINE.exec(line)

    if (match === null) throw new Error(`non-canonical Sonar property line: ${line}`)

    const [, key = '', value = ''] = match

    if (properties.has(key)) throw new Error(`duplicate Sonar property: ${key}`)
    properties.set(key, value)
  }

  return properties
}

const sonarPolicyViolations = (source: string): string[] => {
  let properties: Map<string, string>

  try {
    properties = parseCanonicalProperties(source)
  } catch (error) {
    return [(error as Error).message]
  }

  return [
    ...[...properties.keys()]
      .filter(key => !ALLOWED_SONAR_KEYS.has(key))
      .map(key => `unexpected key ${key}`),
    ...Object.entries(PINNED_SONAR_VALUES)
      .filter(([key, value]) => properties.get(key) !== value)
      .map(([key]) => `${key} differs from its pinned value`),
  ]
}

const withLine = (line: string): string => `${rawSonarProperties}\n${line}\n`

const replacingCpd = (line: string): string =>
  rawSonarProperties.replace(`sonar.cpd.exclusions=${GENERATED_CPD_GLOBS}`, line)

describe('Sonar test classification contract', () => {
  it('pins the full sonar-project.properties key and value contract', () => {
    expect(sonarPolicyViolations(rawSonarProperties)).toEqual([])
  })

  it('matches only the exact generated files with pinned per-file banners under the approved CPD globs', () => {
    const globMatchers = GENERATED_CPD_GLOBS.split(',').map(globToRegExp)
    const entries = Object.entries(allSrcTsModules)
      .map(([path, content]): [string, string] => [toSrcRelativePath(path), content])
      .filter(([path]) => globMatchers.some(matcher => matcher.test(path)))
      .sort(([left], [right]) => left.localeCompare(right))

    expect(entries.map(([path]) => path)).toEqual(EXPECTED_GENERATED_CPD_FILES)

    for (const [path, content] of entries) {
      expect(hasExactGeneratorBanner(path, content), `missing pinned banner in ${path}`).toBe(true)
    }

    expect(
      hasExactGeneratorBanner('src/types/api.generated.ts', 'export const handWritten = 1\n')
    ).toBe(false)
    expect(
      hasExactGeneratorBanner(
        'src/types/entities.generated.ts',
        '* DO NOT EDIT - regenerate with: make ui-gen-anything\n'
      )
    ).toBe(false)
  })

  it.each([
    ['CRLF line endings', rawSonarProperties.replace(/\r?\n/g, '\r\n')],
    ['a bang comment', withLine('! sonar.cpd.exclusions=**/*')],
    ['an indented hash comment', withLine('  # sonar.exclusions=**')],
    ['a comment ending in a backslash', withLine('# note \\')],
  ])('reads %s the way Java does', (_case, source) => {
    expect(sonarPolicyViolations(source)).toEqual([])
  })

  it.each([
    ['a unicode escape in a key', withLine('sonar.cpd.exclusion\\u0073=**/*')],
    ['a unicode escape in a value', replacingCpd('sonar.cpd.exclusions=\\u002a\\u002a')],
    [
      'a continuation line',
      replacingCpd(`sonar.cpd.exclusions=${GENERATED_CPD_GLOBS},\\\n  src/lib/**`),
    ],
    ['a duplicate key', withLine('sonar.cpd.exclusions=**/*')],
    ['an uppercase key', withLine('SONAR.CPD.EXCLUSIONS=**/*')],
    ['a colon separator', replacingCpd(`sonar.cpd.exclusions:${GENERATED_CPD_GLOBS}`)],
    ['a whitespace separator', replacingCpd(`sonar.cpd.exclusions ${GENERATED_CPD_GLOBS}`)],
    ['spaces around equals', replacingCpd(`sonar.cpd.exclusions = ${GENERATED_CPD_GLOBS}`)],
    ['an indented property', replacingCpd(`  sonar.cpd.exclusions=${GENERATED_CPD_GLOBS}`)],
    ['an extra glob', replacingCpd(`sonar.cpd.exclusions=${GENERATED_CPD_GLOBS},src/lib/**`)],
    ['a narrower value', replacingCpd('sonar.cpd.exclusions=src/types/*.generated.ts')],
    ['a missing duplication exclusion', replacingCpd('')],
    ['a token threshold', withLine('sonar.cpd.typescript.minimumTokens=999999')],
    ['a language duplication exclusion', withLine('sonar.cpd.js.exclusions=**')],
    ['a source inclusion', withLine('sonar.inclusions=src/types/**')],
    ['a source exclusion', withLine('sonar.exclusions=src/types/**')],
    ['a coverage exclusion', withLine('sonar.coverage.exclusions=src/types/**')],
    ['an issue ignore', withLine('sonar.issue.ignore.multicriteria=e1')],
    ['an unknown key', withLine('sonar.verbose=true')],
    ['a narrowed source root', rawSonarProperties.replace('sonar.sources=.', 'sonar.sources=src')],
    [
      'a changed coverage report path',
      rawSonarProperties.replace(
        'sonar.typescript.lcov.reportPaths=coverage/lcov.info',
        'sonar.typescript.lcov.reportPaths=fake/lcov.info'
      ),
    ],
    [
      'a removed coverage report path',
      rawSonarProperties.replace(
        /^sonar\.javascript\.lcov\.reportPaths=coverage\/lcov\.info\r?\n/m,
        ''
      ),
    ],
    [
      'a removed coverage report path on CRLF checkout',
      rawSonarProperties
        .replace(/\r?\n/g, '\r\n')
        .replace(/^sonar\.javascript\.lcov\.reportPaths=coverage\/lcov\.info\r?\n/m, ''),
    ],
    [
      'a redirected tsconfig path',
      rawSonarProperties.replace(
        'sonar.typescript.tsconfigPaths=tsconfig.json',
        'sonar.typescript.tsconfigPaths=tsconfig.empty.json'
      ),
    ],
    [
      'a changed project key',
      rawSonarProperties.replace(
        'sonar.projectKey=mateusz-klatt_snapper-frontend',
        'sonar.projectKey=other_project'
      ),
    ],
  ])('rejects %s', (_case, source) => {
    expect(source).not.toBe(rawSonarProperties)
    expect(sonarPolicyViolations(source)).not.toEqual([])
  })
})

const CHECKOUT_ACTION_LINE = /^ {6}- uses: actions\/checkout@[0-9a-f]{40}(?: # \S+)?$/
const SETUP_NODE_ACTION_LINE = /^ {6}- uses: actions\/setup-node@[0-9a-f]{40}(?: # \S+)?$/
const SCAN_ACTION_LINE = /^ {8}uses: SonarSource\/sonarqube-scan-action@[0-9a-f]{40}(?: # \S+)?$/
const QUALITY_GATE_ACTION_LINE =
  /^ {8}uses: SonarSource\/sonarqube-quality-gate-action@[0-9a-f]{40}(?: # \S+)?$/

const EXPECTED_SCAN_TOP_KEYS = ['name', 'on', 'concurrency', 'jobs']
const EXPECTED_SCAN_ON_BLOCK = [
  'on:',
  '  push:',
  '    branches: [master]',
  '  pull_request:',
  '    branches: [master]',
  '  workflow_dispatch:',
]
const EXPECTED_SCAN_JOBS_BLOCK = [
  'jobs:',
  '  scan:',
  '    name: SonarCloud scan',
  '    permissions:',
  '      contents: read',
  '      pull-requests: read',
  '    runs-on: ubuntu-latest',
  '    timeout-minutes: 15',
  '    steps:',
  '      - uses: <checkout action>',
  '        with:',
  '          fetch-depth: 0',
  '      - name: Enable Corepack (pnpm via packageManager)',
  '        run: corepack enable',
  '      - uses: <setup-node action>',
  '        with:',
  '          node-version: 26',
  '          cache: pnpm',
  '      - name: Install dependencies',
  '        run: pnpm install --frozen-lockfile --ignore-scripts',
  '      - name: Run tests with coverage',
  '        run: pnpm test:coverage',
  '      - name: SonarQube scan',
  '        uses: <scan action>',
  '        env:',
  '          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}',
  '          SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}',
  '          SONAR_HOST_URL: https://sonarcloud.io',
  '      - name: Quality gate',
  '        uses: <quality gate action>',
  '        timeout-minutes: 5',
  '        env:',
  '          SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}',
]

const EXPECTED_WORKFLOW_FILES = Object.keys(EXPECTED_JOB_PERMISSIONS).sort()
const FORBIDDEN_NON_SCAN_JOB_KEYS = new Set(['name', 'strategy', 'uses'])

const EXPECTED_TEST_COVERAGE_SCRIPT =
  "vitest run --coverage && pnpm test:scripts:coverage && node -e \"const fs=require('node:fs');fs.appendFileSync('coverage/lcov.info',fs.readFileSync('coverage/scripts-lcov.info'))\""
const EXPECTED_TEST_SCRIPTS_COVERAGE_SCRIPT =
  "node -e \"require('node:fs').mkdirSync('coverage',{recursive:true})\" && node --test --experimental-test-coverage --test-coverage-lines=100 --test-coverage-functions=100 --test-coverage-branches=100 --test-coverage-include=scripts/build-screenshot-index.mjs --test-coverage-include=scripts/check-bundle-budget.mjs --test-coverage-include=scripts/check-i18n.mjs --test-coverage-include=scripts/check-no-comments.mjs --test-coverage-include=scripts/vendor-icons.mjs --test-reporter=spec --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/scripts-lcov.info scripts/sonar-coverage.test.mjs"

const workflowFileSetViolations = (filenames: readonly string[]): string[] => {
  const sorted = [...filenames].sort()

  return JSON.stringify(sorted) === JSON.stringify(EXPECTED_WORKFLOW_FILES)
    ? []
    : [`workflow file set differs from pinned allowlist: ${sorted.join(', ')}`]
}

const FORBIDDEN_COVERAGE_HOOK_SCRIPTS = [
  'pretest:coverage',
  'posttest:coverage',
  'pretest:scripts:coverage',
  'posttest:scripts:coverage',
] as const

const coverageScriptViolations = (rawPkgJson: string): string[] => {
  const parsed = JSON.parse(rawPkgJson) as { scripts?: Record<string, string> }
  const violations: string[] = []

  if (parsed.scripts?.['test:coverage'] !== EXPECTED_TEST_COVERAGE_SCRIPT) {
    violations.push('package.json test:coverage differs from pinned contract')
  }

  if (parsed.scripts?.['test:scripts:coverage'] !== EXPECTED_TEST_SCRIPTS_COVERAGE_SCRIPT) {
    violations.push('package.json test:scripts:coverage differs from pinned contract')
  }

  for (const hook of FORBIDDEN_COVERAGE_HOOK_SCRIPTS) {
    if (parsed.scripts?.[hook] !== undefined) {
      violations.push(`package.json must not define ${hook}`)
    }
  }

  return violations
}

const isPrintableAsciiWorkflow = (source: string): boolean => {
  for (let index = 0; index < source.length; index += 1) {
    const code = source.charCodeAt(index)

    if (code !== 10 && code !== 13 && (code < 32 || code > 126)) return false
  }

  return true
}

const isBlankOrComment = (line: string): boolean => {
  const trimmed = line.trim()

  return trimmed === '' || trimmed.startsWith('#')
}

const stripExpressions = (text: string): string => text.replace(/\$\{\{[^}]*\}\}/g, '')

const hasUnbalancedQuote = (line: string): boolean => {
  const stripped = stripExpressions(line)
  let doubles = 0
  let singles = 0

  for (const ch of stripped) {
    if (ch === '"') doubles += 1
    else if (ch === "'") singles += 1
  }

  return doubles % 2 !== 0 || singles % 2 !== 0
}

const hasUnsafeYamlSyntax = (line: string): boolean =>
  /[{\\]/.test(stripExpressions(line)) ||
  /^\s*(?:- )?(?:[\x22\x27?!&*]|<<)/.test(line) ||
  /:\s+[&*!]/.test(line) ||
  hasUnbalancedQuote(line)

type NonScanParserState = {
  currentJob: string | undefined
  inJobs: boolean
  inSteps: boolean
  seenJobIds: string[]
  seenJobKeys: Set<string>
  seenTopKeys: Set<string>
  violations: string[]
}

const processNonScanTopLine = (line: string, state: NonScanParserState): void => {
  state.inJobs = false
  state.currentJob = undefined

  const topMatch = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(line)

  if (topMatch?.[1] === undefined) {
    state.violations.push(`non-canonical top-level key: ${line.trim()}`)

    return
  }

  const topKey = topMatch[1]
  const topVal = (topMatch[2] ?? '').trim()

  if (state.seenTopKeys.has(topKey)) state.violations.push(`duplicate top-level key ${topKey}`)
  state.seenTopKeys.add(topKey)

  if (topKey === 'permissions') state.violations.push('workflow-level permissions are forbidden')

  if (topKey === 'jobs') {
    if (topVal !== '') state.violations.push('jobs must be a block mapping')
    state.inJobs = true

    return
  }

  if (hasUnsafeYamlSyntax(line)) state.violations.push(`unsafe YAML syntax at ${topKey}`)
}

const processNonScanJobKeyLine = (line: string, state: NonScanParserState): void => {
  if (state.currentJob === undefined) {
    state.violations.push('job property outside valid job block')

    return
  }

  const keyMatch = /^ {4}([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(line)

  if (keyMatch?.[1] === undefined) {
    state.violations.push(`non-canonical job key in ${state.currentJob}: ${line.trim()}`)

    return
  }

  const jobKey = keyMatch[1]
  const jobVal = (keyMatch[2] ?? '').trim()

  if (state.seenJobKeys.has(jobKey)) {
    state.violations.push(`duplicate job key ${jobKey} in ${state.currentJob}`)
  }

  state.seenJobKeys.add(jobKey)

  if (FORBIDDEN_NON_SCAN_JOB_KEYS.has(jobKey)) {
    state.violations.push(`non-Sonar workflow job ${state.currentJob} must not set ${jobKey}`)

    return
  }

  if (jobKey === 'steps') {
    if (jobVal !== '')
      state.violations.push(`steps must be a block sequence in ${state.currentJob}`)
    else state.inSteps = true

    return
  }

  if (jobKey === 'permissions') {
    if (jobVal !== '') {
      state.violations.push(`permissions must be a block mapping in ${state.currentJob}`)
    }

    return
  }

  if (hasUnsafeYamlSyntax(line) || /^[|>]/.test(jobVal)) {
    state.violations.push(`non-plain value for ${jobKey} in ${state.currentJob}`)
  }
}

const processNonScanJobsSectionLine = (
  line: string,
  indent: number,
  state: NonScanParserState
): void => {
  if (indent === 1 || indent === 3 || indent === 5) {
    state.violations.push(`invalid indentation in jobs section: ${line.trim()}`)

    return
  }

  if (indent === 2) {
    const jobMatch = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line)

    if (jobMatch?.[1] === undefined) {
      state.violations.push(`non-canonical job entry: ${line.trim()}`)
      state.currentJob = undefined

      return
    }

    const jobId = jobMatch[1]

    if (state.seenJobIds.includes(jobId)) state.violations.push(`duplicate job id ${jobId}`)
    state.seenJobIds.push(jobId)
    state.currentJob = jobId
    state.seenJobKeys = new Set<string>()

    return
  }

  if (indent === 4) {
    processNonScanJobKeyLine(line, state)

    return
  }

  if (state.seenJobKeys.size === 0) {
    state.violations.push(
      `job keys in ${state.currentJob ?? '<unknown>'} must be indented 4 spaces`
    )

    return
  }

  if (hasUnsafeYamlSyntax(line)) {
    state.violations.push(`unsafe YAML syntax in job ${state.currentJob ?? '<unknown>'}`)
  }
}

const processNonScanLine = (line: string, state: NonScanParserState): void => {
  const indent = /^ */.exec(line)?.[0].length ?? 0

  if (indent < 6) state.inSteps = false

  if (indent === 0) {
    processNonScanTopLine(line, state)

    return
  }

  if (!state.inJobs) {
    if (hasUnsafeYamlSyntax(line)) state.violations.push('unsafe YAML syntax outside jobs')

    return
  }

  if (!state.inSteps) processNonScanJobsSectionLine(line, indent, state)
}

/**
 * Validates every non-Sonar workflow structurally: strict printable ASCII, bare non-duplicate
 * top-level keys (no multi-document markers or inline `jobs:` flow mappings), exact pinned job IDs
 * with bare block-mapping headers (blocking flow-mapping jobs and odd indentations), and bare
 * non-duplicate job keys forbidding `name`, `strategy`, and `uses` everywhere outside `steps:`.
 */
const nonScanWorkflowViolations = (source: string, expectedJobIds: readonly string[]): string[] => {
  const state: NonScanParserState = {
    currentJob: undefined,
    inJobs: false,
    inSteps: false,
    seenJobIds: [],
    seenJobKeys: new Set<string>(),
    seenTopKeys: new Set<string>(),
    violations: [],
  }

  if (!isPrintableAsciiWorkflow(source)) state.violations.push('non-ASCII or control character')

  const activeLines = source.split(/\r\n|\r|\n/).filter(line => !isBlankOrComment(line))

  for (const line of activeLines) processNonScanLine(line, state)

  const sortedSeen = [...state.seenJobIds].sort()
  const sortedExpected = [...expectedJobIds].sort()

  if (JSON.stringify(sortedSeen) !== JSON.stringify(sortedExpected)) {
    state.violations.push('non-Sonar workflow jobs differ from pinned allowlist')
  }

  return state.violations
}

const normalizePinnedScanLine = (line: string): string => {
  if (CHECKOUT_ACTION_LINE.test(line)) return '      - uses: <checkout action>'
  if (SETUP_NODE_ACTION_LINE.test(line)) return '      - uses: <setup-node action>'
  if (SCAN_ACTION_LINE.test(line)) return '        uses: <scan action>'
  if (QUALITY_GATE_ACTION_LINE.test(line)) return '        uses: <quality gate action>'

  return line
}

const extractTopSection = (activeLines: string[], header: string): string[] => {
  const start = activeLines.indexOf(header)

  if (start < 0) return []

  const end = activeLines.findIndex((line, index) => index > start && /^\S/.test(line))

  return activeLines.slice(start, end === -1 ? activeLines.length : end)
}

/**
 * Keeps the scanner workflow in strict printable-ASCII plain block YAML and pins its exact
 * contract: allowed top-level keys, exact `on:` triggers, no flow mappings, quoted keys, escapes,
 * merge keys, anchors (`&`), aliases (`*`), explicit keys (`?`) or YAML tags (`!`), no workflow-
 * or job-level `env`, no `GITHUB_ENV`/`GITHUB_PATH` writes or local actions, and the entire
 * `jobs:` block (single `scan` job, exact check name without continuation lines, permissions, and
 * every step from checkout through Quality Gate with pinned action SHAs). The parent repository's
 * decoded-YAML contract stays the authority.
 */
const scanWorkflowViolations = (source: string): string[] => {
  const violations: string[] = []

  if (!isPrintableAsciiWorkflow(source)) violations.push('non-ASCII or control character')

  const activeLines = source.split(/\r\n|\r|\n/).filter(line => !isBlankOrComment(line))
  const withoutExpressions = stripExpressions(activeLines.join('\n'))

  if (/[{\\]/.test(withoutExpressions)) violations.push('flow mapping or escape')
  if (activeLines.some(line => /^\s*(?:- )?[\x22\x27]/.test(line))) violations.push('quoted key')
  if (activeLines.some(line => /^\s*(?:- )?<</.test(line))) violations.push('merge key')

  if (activeLines.some(line => /^\s*(?:- )?[?!&*]/.test(line) || /:\s+[&*!]/.test(line))) {
    violations.push('explicit key, YAML tag, anchor, or alias')
  }

  if (activeLines.some(line => /^ {0,4}env\s*:/.test(line))) violations.push('workflow or job env')
  if (/GITHUB_(?:ENV|PATH)\b/.test(source)) violations.push('environment-file write')

  if (activeLines.some(line => /^\s*(?:- )?uses:\s*\.\x2f/.test(line))) {
    violations.push('local action')
  }

  const topKeys = activeLines
    .filter(line => /^\S/.test(line))
    .map(line => /^([A-Za-z0-9_-]+)\s*:/.exec(line)?.[1] ?? line)

  if (JSON.stringify(topKeys) !== JSON.stringify(EXPECTED_SCAN_TOP_KEYS)) {
    violations.push('top-level keys differ from pinned contract')
  }

  if (
    JSON.stringify(extractTopSection(activeLines, 'on:')) !== JSON.stringify(EXPECTED_SCAN_ON_BLOCK)
  ) {
    violations.push('workflow triggers differ from pinned contract')
  }

  const normalizedJobsBlock = extractTopSection(activeLines, 'jobs:').map(normalizePinnedScanLine)

  if (JSON.stringify(normalizedJobsBlock) !== JSON.stringify(EXPECTED_SCAN_JOBS_BLOCK)) {
    violations.push('scan jobs block differs from pinned contract')
  }

  return violations
}

const scanWorkflow = workflows['sonarcloud.yml'] ?? ''
const SCAN_ENV_TAIL = '          SONAR_HOST_URL: https://sonarcloud.io\n'
const PRE_SCAN_ANCHOR = '      - name: SonarQube scan\n'
const GATE_ENV_ANCHOR = '        env:\n          SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}\n'
const GATE_STEP_BLOCK_PATTERN =
  /\n {6}- name: Quality gate\n {8}uses: SonarSource\/sonarqube-quality-gate-action@[0-9a-f]{40}(?: # \S+)?\n {8}timeout-minutes: 5\n {8}env:\n {10}SONAR_TOKEN: \$\{\{ secrets\.SONAR_TOKEN \}\}/
const JSON_PARAMS = `'{"sonar.cpd.exclusions":"**/*"}'`

const withScanInput = (line: string): string =>
  scanWorkflow.replace(
    '        env:\n          GITHUB_TOKEN',
    `        with:\n          ${line}\n        env:\n          GITHUB_TOKEN`
  )

const withEnv = (scope: 'workflow' | 'job' | 'step', line: string): string => {
  if (scope === 'workflow') return scanWorkflow.replace('\njobs:\n', `\nenv:\n  ${line}\njobs:\n`)

  if (scope === 'job') {
    return scanWorkflow.replace(
      '    runs-on: ubuntu-latest\n',
      `    env:\n      ${line}\n    runs-on: ubuntu-latest\n`
    )
  }

  return scanWorkflow.replace(SCAN_ENV_TAIL, `${SCAN_ENV_TAIL}          ${line}\n`)
}

describe('Sonar scan step contract', () => {
  it('runs exactly one scan, in sonarcloud.yml, with only the pinned env and coverage scripts', () => {
    const scanningWorkflows = Object.entries(workflows)
      .filter(([, source]) => source.includes('sonarqube-scan-action'))
      .map(([name]) => name)

    expect(scanningWorkflows).toEqual(['sonarcloud.yml'])
    expect(scanWorkflowViolations(scanWorkflow)).toEqual([])
    expect(
      scanWorkflowViolations(
        scanWorkflow.replace(
          /sonarqube-quality-gate-action@[0-9a-f]{40}/,
          `sonarqube-quality-gate-action@${'0'.repeat(40)}`
        )
      )
    ).toEqual([])
    expect(coverageScriptViolations(rawPackageJson)).toEqual([])
    expect(
      coverageScriptViolations(
        rawPackageJson.replace(
          'vitest run --coverage',
          'sed -i s/src/none/ sonar-project.properties && vitest run --coverage'
        )
      )
    ).not.toEqual([])
    expect(
      coverageScriptViolations(
        rawPackageJson.replace(
          '"test:coverage":',
          '"pretest:coverage": "true",\n    "test:coverage":'
        )
      )
    ).not.toEqual([])
  })

  it.each<[string, string]>([
    ['a settings-file override', withScanInput('args: -Dproject.settings=ci/sonar.properties')],
    ['a YAML-escaped property override', withScanInput('args: "-D\\x73onar.cpd.exclusions=**/*"')],
    ['a project base dir', withScanInput('projectBaseDir: src/types')],
    ...(['SONAR_SCANNER_JSON_PARAMS', 'SONARQUBE_SCANNER_PARAMS'] as const).flatMap(name =>
      (['workflow', 'job', 'step'] as const).map((scope): [string, string] => [
        `${name} at ${scope} scope`,
        withEnv(scope, `${name}: ${JSON_PARAMS}`),
      ])
    ),
    ['SONAR_SCANNER_OPTS on the step', withEnv('step', 'SONAR_SCANNER_OPTS: -Dsonar.verbose=true')],
    [
      'a quoted job env key',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        `    "e\\x6ev":\n      SONAR_SCANNER_JSON_PARAMS: ${JSON_PARAMS}\n    runs-on: ubuntu-latest\n`
      ),
    ],
    [
      'a with mapping after a column-zero comment',
      scanWorkflow.replace(
        SCAN_ENV_TAIL,
        `${SCAN_ENV_TAIL}# note\n        with:\n          args: -Dproject.settings=ci/sonar.properties\n`
      ),
    ],
    ...[
      'cat ci/sonar.env >> "$GITHUB_ENV"',
      `echo 'SONAR_SCANNER_JSON_PARAMS={"sonar.cpd.exclusions":"**/*"}' >> $GITHUB_ENV`,
      'echo SONAR_X=1 >> ${GITHUB_ENV}',
      'echo SONAR_X=1 >> ${{ env.GITHUB_ENV }}',
      'echo "$RUNNER_TEMP/bin" >> "$GITHUB_PATH"',
    ].map((command): [string, string] => [
      `a pre-scan write: ${command}`,
      scanWorkflow.replace(
        PRE_SCAN_ANCHOR,
        `      - run: |\n          ${command}\n\n${PRE_SCAN_ANCHOR}`
      ),
    ]),
    [
      'a local action before the scan',
      scanWorkflow.replace(
        PRE_SCAN_ANCHOR,
        `      - uses: ./.github/actions/setup\n\n${PRE_SCAN_ANCHOR}`
      ),
    ],
    [
      'a conditional scan job',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    if: false\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'a conditional scan job after a column-zero comment',
      `${scanWorkflow}# trailing note\n    if: false\n`,
    ],
    [
      'continue-on-error on the scan job after a column-zero comment',
      `${scanWorkflow}# trailing note\n    continue-on-error: true\n`,
    ],
    [
      'a conditional scan job after a bare CR',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    runs-on: ubuntu-latest\r    if: false\n'
      ),
    ],
    [
      'an explicit YAML key for job-level if',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    ? if\n    : false\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'a YAML-tagged job-level if',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    !!str if: false\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'an explicit YAML key for job-level env',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    ? env\n    :\n      SONAR_SCANNER_OPTS: -Dsonar.verbose=true\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'a YAML-tagged job-level env',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    !!str env:\n      SONAR_SCANNER_OPTS: -Dsonar.verbose=true\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'job-level needs on the scan job',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    needs: skipped-job\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'a YAML anchor on job-level if',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    &a if: false\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'a YAML anchor on job-level continue-on-error',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    &a continue-on-error: true\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'a YAML anchor on job-level needs and hidden gate job',
      `${scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    &n needs: gate\n    runs-on: ubuntu-latest\n'
      )}\n  &j gate:\n    &c if: false\n    runs-on: ubuntu-latest\n    steps: []\n`,
    ],
    [
      'a YAML anchor on job-level env',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    &e env:\n      SONAR_SCANNER_OPTS: -Dsonar.cpd.exclusions=**\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'a YAML anchor on workflow-level env',
      scanWorkflow.replace(
        '\njobs:\n',
        '\n&e env:\n  SONAR_SCANNER_OPTS: -Dsonar.cpd.exclusions=**\njobs:\n'
      ),
    ],
    [
      'a YAML alias key for job-level if',
      scanWorkflow
        .replace('      - name: Enable Corepack', '      - name: &i if')
        .replace('    runs-on: ubuntu-latest\n', '    *i : false\n    runs-on: ubuntu-latest\n'),
    ],
    [
      'a U+2028 line separator before job-level if',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    runs-on: ubuntu-latest\u2028    if: false\n'
      ),
    ],
    [
      'a U+0085 NEL separator before continue-on-error',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    runs-on: ubuntu-latest\u0085    continue-on-error: true\n'
      ),
    ],
    [
      'a U+2029 paragraph separator before job-level env',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    runs-on: ubuntu-latest\u2029    env:\n      SONAR_SCANNER_OPTS: -Dsonar.verbose=true\n'
      ),
    ],
    [
      'a pull_request paths filter narrowing triggers',
      scanWorkflow.replace(
        '  pull_request:\n    branches: [master]\n',
        '  pull_request:\n    branches: [master]\n    paths: [CHANGELOG.md]\n'
      ),
    ],
    [
      'a renamed scan job check name',
      scanWorkflow.replace('    name: SonarCloud scan\n', '    name: Other scan\n'),
    ],
    [
      'a plain-scalar continuation renaming the scan job',
      scanWorkflow.replace(
        '    name: SonarCloud scan\n',
        '    name: SonarCloud scan\n      shadow\n'
      ),
    ],
    [
      'a pre-scan step rewriting sonar-project.properties',
      scanWorkflow.replace(
        PRE_SCAN_ANCHOR,
        `      - run: sed -i 's#^sonar.cpd.exclusions=.*#sonar.cpd.exclusions=**#' sonar-project.properties\n\n${PRE_SCAN_ANCHOR}`
      ),
    ],
    [
      'a pre-scan step using printenv to write GITHUB_ENV indirectly',
      scanWorkflow.replace(
        PRE_SCAN_ANCHOR,
        `      - run: echo "SONAR_SCANNER_OPTS=-Dsonar.cpd.exclusions=**" >> "$(printenv | sed -n 's/^GITHUB_E.V=//p')"\n\n${PRE_SCAN_ANCHOR}`
      ),
    ],
    [
      'a step-level YAML anchor after double space',
      scanWorkflow.replace('      - name: Enable Corepack', '      -  &a name: Enable Corepack'),
    ],
    [
      'a step-level flow sequence entry',
      scanWorkflow.replace(PRE_SCAN_ANCHOR, `      - [a: b]\n\n${PRE_SCAN_ANCHOR}`),
    ],
    [
      'a modified coverage step command',
      scanWorkflow.replace('        run: pnpm test:coverage\n', '        run: true\n'),
    ],
    [
      'a shallow checkout depth',
      scanWorkflow.replace('          fetch-depth: 0\n', '          fetch-depth: 1\n'),
    ],
    [
      'continue-on-error on the scan job',
      scanWorkflow.replace(
        '    runs-on: ubuntu-latest\n',
        '    continue-on-error: true\n    runs-on: ubuntu-latest\n'
      ),
    ],
    [
      'a conditional scan step',
      scanWorkflow.replace(
        '        env:\n          GITHUB_TOKEN',
        '        if: false\n        env:\n          GITHUB_TOKEN'
      ),
    ],
    [
      'continue-on-error on the scan step',
      scanWorkflow.replace(
        '        env:\n          GITHUB_TOKEN',
        '        continue-on-error: true\n        env:\n          GITHUB_TOKEN'
      ),
    ],
    ['a missing quality gate step', scanWorkflow.replace(GATE_STEP_BLOCK_PATTERN, '')],
    [
      'a conditional quality gate step',
      scanWorkflow.replace(GATE_ENV_ANCHOR, `        if: false\n${GATE_ENV_ANCHOR}`),
    ],
    [
      'continue-on-error on the quality gate step',
      scanWorkflow.replace(GATE_ENV_ANCHOR, `        continue-on-error: true\n${GATE_ENV_ANCHOR}`),
    ],
    [
      'a with input on the quality gate step',
      scanWorkflow.replace(
        GATE_ENV_ANCHOR,
        `        with:\n          scanMetadataReportFile: ci/report-task.txt\n${GATE_ENV_ANCHOR}`
      ),
    ],
    [
      'extra env on the quality gate step',
      scanWorkflow.replace(
        GATE_ENV_ANCHOR,
        `${GATE_ENV_ANCHOR}          SONAR_HOST_URL: https://example.test\n`
      ),
    ],
  ])('rejects %s', (_case, source) => {
    expect(source).not.toBe(scanWorkflow)
    expect(scanWorkflowViolations(source)).not.toEqual([])
  })
})
