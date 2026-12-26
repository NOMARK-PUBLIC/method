# Phase 8: GitHub Actions Workflow Generation

When `--ci-generate` flag is passed, generate `.github/workflows/uat.yml`.

### Workflow template

```yaml
name: UAT — Autonomous Testing

on:
  pull_request:
    branches: [main]
  schedule:
    - cron: '57 1 * * *'  # Nightly regression (offset from :00)
  workflow_dispatch:
    inputs:
      scope:
        description: 'Test scope'
        required: true
        default: 'full'
        type: choice
        options: [smoke, regression, negative, visual, full]

env:
  UAT_USERNAME: ${{ secrets.UAT_USERNAME }}
  UAT_PASSWORD: ${{ secrets.UAT_PASSWORD }}

jobs:
  uat:
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        shard: [1, 2, 3, 4]  # From config.sharding.default
    steps:
      - uses: actions/checkout@v4

      # Detect package manager from manifest
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      # Package manager install (detected from manifest)
      - name: Install dependencies
        run: <detected-install-command>

      # Playwright browser install (if UI tests exist)
      - name: Install Playwright browsers
        run: npx playwright install --with-deps chromium
        if: ${{ matrix.shard == 1 || '<scope>' != 'smoke' }}

      # Schemathesis install (if API tests with OpenAPI exist)
      - name: Install Schemathesis
        run: pip install schemathesis
        if: ${{ matrix.shard == 1 }}

      # Start application (if local env)
      - name: Start application
        run: <detected-start-command>
        if: ${{ matrix.shard == 1 }}

      # Determine scope
      - name: Set scope
        id: scope
        run: |
          if [ "${{ github.event_name }}" = "pull_request" ]; then
            echo "scope=smoke" >> "$GITHUB_OUTPUT"
          elif [ "${{ github.event_name }}" = "schedule" ]; then
            echo "scope=regression" >> "$GITHUB_OUTPUT"
          else
            echo "scope=${{ github.event.inputs.scope }}" >> "$GITHUB_OUTPUT"
          fi

      # Run API tests (shard 1 only for Schemathesis)
      - name: Run Schemathesis
        if: ${{ matrix.shard == 1 }}
        run: bash tests/uat/api/schemathesis-run.sh
        continue-on-error: true

      # Run sharded tests
      - name: Run UAT tests (shard ${{ matrix.shard }})
        run: |
          npx vitest run tests/uat/api/ tests/uat/adversarial/ \
            --shard=${{ matrix.shard }}/${{ strategy.job-total }} \
            --reporter=json --outputFile=.uat/results/api-shard-${{ matrix.shard }}.json || true
          npx playwright test tests/uat/ui/ tests/uat/visual/ \
            --shard=${{ matrix.shard }}/${{ strategy.job-total }} \
            --reporter=json || true

      # Upload results
      - name: Upload test results
        uses: actions/upload-artifact@v4
        if: always()
        with:
          name: uat-results-shard-${{ matrix.shard }}
          path: |
            .uat/results/
            test-results/

  uat-report:
    needs: uat
    runs-on: ubuntu-latest
    if: always()
    steps:
      - uses: actions/checkout@v4

      - name: Download all shard results
        uses: actions/download-artifact@v4
        with:
          pattern: uat-results-shard-*
          merge-multiple: true

      - name: Aggregate results
        run: |
          # Merge shard results into single report
          node -e "
            const fs = require('fs');
            const glob = require('glob');
            // Aggregate logic here
          "

      - name: Post PR comment
        if: github.event_name == 'pull_request'
        uses: actions/github-script@v7
        with:
          script: |
            const results = JSON.parse(fs.readFileSync('.uat/results/latest.json', 'utf8'));
            const body = [
              '## UAT Results',
              '',
              '| Layer | Pass | Fail | Rate |',
              '|-------|------|------|------|',
              ...Object.entries(results.byLayer).map(([k, v]) =>
                '| ' + k + ' | ' + v.passed + ' | ' + v.failed + ' | ' + (v.passed / v.total * 100).toFixed(1) + '% |'
              ),
              '',
              results.diff?.regression ? '**REGRESSION DETECTED** — new failures found' : 'No regressions',
            ].join('\n');
            github.rest.issues.createComment({
              owner: context.repo.owner,
              repo: context.repo.repo,
              issue_number: context.issue.number,
              body
            });
```

### Customization

After generation, the workflow template is customized based on manifest:
- Package manager: `pnpm install --frozen-lockfile` vs `npm ci` vs `yarn --frozen-lockfile`
- Start command: from manifest (e.g., `pnpm start`, `func start`, `python manage.py runserver`)
- Shard count: from `.uat/config.json`
- Browser install: only if UI/visual tests exist
- Schemathesis: only if OpenAPI spec exists
- Python setup: only if Schemathesis or pytest tests exist

---

---

Reference for the `uat-run` skill.
