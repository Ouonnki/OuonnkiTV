# Tasks: 发版自动创建 GitHub Release

## 1. Release notes 生成脚本

- [x] 1.1 编写 `scripts/generate-release-notes.mjs`：读 changelog.json 最新条目，校验 version（剥离 `v` 前缀）与入参 tag 一致，stdout 输出 `{"title","body"}` JSON；body 含 `docker pull <镜像>:<version>` 引用行（镜像地址由 `--image` 参数或环境变量传入，不硬编码 owner）；title/date 缺失或版本不符时 exit 1。验证：`node scripts/generate-release-notes.mjs v2.1.0 --image ghcr.io/ouonnki/ouonnkitv` 输出含 pull 引用的正确 JSON，`node scripts/generate-release-notes.mjs v9.9.9` exit 1。
- [x] 1.2 `pnpm lint` 通过（脚本纳入 lint 范围或确认被既有配置忽略，以实际配置为准）。

## 2. CI 接线

- [x] 2.1 `ci-cd.yml` 新增 `github-release` job：`needs: build-and-push`，`if: startsWith(github.ref, 'refs/tags/v')`，job 级 `permissions: contents: write`；步骤为 checkout → 用 `github.repository_owner` 小写拼镜像地址并调 node 脚本生成 JSON → `gh release view` 幂等探测（存在则跳过）→ `gh release create "$GITHUB_REF_NAME" --title <title> --notes-file <body.md> --verify-tag`，`GH_TOKEN: secrets.GITHUB_TOKEN`。验证：actionlint（若有）或 YAML 语法检查通过。
- [x] 2.2 推送 main 后观察流水线：分支 push 的 run 中 github-release job 显示 skipped（条件不满足），不报错。

## 3. 规范与文档同步

- [x] 3.1 `.claude/hooks/spec-sync-guard.mjs` 的 CODE_SPEC_MAP 在 update-module patterns 增补 `scripts/generate-release-notes.mjs`。验证：守卫脚本对「只改该脚本不改 spec」的模拟输入 exit 2。
- [x] 3.2 `docs/design/update-module.md` CI 小节补一行 Release 自动化说明（与 validate-release.yml 并列）。验证：文档 grep 可见。
- [x] 3.3 `openspec validate update-module`（或归档时整体 validate）通过。
