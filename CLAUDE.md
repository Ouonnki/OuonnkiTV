# OuonnkiTV 工作规范

## OpenSpec

本仓库用 OpenSpec 管理规范（`openspec/`，schema: spec-driven，zh-CN）。

- 设计规范：`openspec/specs/design-language/spec.md`
- 新能力或需求变更先 `/openspec-propose` 建 change proposal，实施后 `/openspec-archive-change` 归档
- 查看/校验规范：`openspec list --specs`、`openspec validate design-language`

## 设计先行

- 编写新页面或新的界面形态前，先用 open-design MCP 出跨平台设计（线框/原型），用户确认后再写代码；纯样式微调可跳过。
- 界面/布局改动完成后，用 design-review subagent 按设计语言规范做三态截图审查（桌面、暗色、移动 430px），不能只跑测试。

## 设计语言

- 遵循 `openspec/specs/design-language/spec.md`：布局级卡片一律用 `Surface` 组件（src/shared/components/common/Surface.tsx），禁止手写 `rounded-lg + border + bg-sidebar` 组合；禁止全出血直角条；导航栏下方左侧横带是 sticky 侧栏悬浮区，禁止放置全宽元素。

## e2e

- 新增用户可见功能要自觉补 e2e（e2e/，覆盖桌面/平板/移动三端，正向路径），不等提醒。
- 测试执行委派给 mistral（T3 `delegate_task`，role=test，纯执行不动代码），不亲自跑测试。

## 工具链

- 包管理器是 pnpm（corepack 管理，`packageManager` 字段）；bun 只可当脚本运行器，不能 `bun install`。
- 验证命令：`pnpm lint` / `pnpm test` / `pnpm build`；e2e 走 `pnpm exec playwright test`（经 mistral）。

## Git

- 仅在用户明确要求时 commit；push 需单独授权。提交身份：Ouonnki <ouonnki@gmail.com>。
- Conventional Commits 前缀（feat/fix/docs/style/refactor/perf/test/chore），不加 AI 署名。
