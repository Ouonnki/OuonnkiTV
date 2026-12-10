# Design: 发版自动创建 GitHub Release

## Context

- `ci-cd.yml` 已有链路：lint → test-e2e → build-and-push（tag push 时发布多架构镜像）→ security-scan（仅 main 分支）。
- `validate-release.yml` 在 tag push 时校验三方一致（tag = package.json = changelog.json 最新条目），与 CI/CD 流水线并行运行。
- changelog.json 条目结构：`version`/`date`/`title`/`highlights`（必填），`fixes`/`breaking`/`links`（可选）。
- v2.1.0 已人工创建 Release，其格式即本设计的输出契约：标题 `v<version> – <title>`，正文 `## <title>（<date>）` + `### Highlights` / `### Fixes` / `### Breaking Changes` 分节。

## Goals / Non-Goals

**Goals:**

- tag 流水线全绿后自动创建 GitHub Release，内容与 changelog.json 单一真值源一致。
- 幂等：重跑流水线不覆盖、不报错。
- 版本防呆：changelog 与 tag 不一致时拒绝生成。

**Non-Goals:**

- 不迁移历史版本为 Release（v2.1.0 前无 tag，无对象可建）。
- 不上传构建产物到 Release（镜像走 GHCR/Docker Hub）。
- 不改动 validate-release.yml 的职责边界。

## Decisions

1. **挂在 ci-cd.yml 的 `github-release` job，`needs: build-and-push`**，而非 validate-release.yml。
   理由：Release 应代表「镜像已发布」的状态；validate-release 秒级完成，若由它建 Release，镜像构建失败时 Release 已存在，产生 Release ≠ 已发布镜像的错位。build-and-push 是镜像发布完成点，且经 needs 传递保证 lint/test-e2e 也已通过。security-scan 仅 main 分支跑，与 tag 无关，不作为依赖。
2. **独立脚本 `scripts/generate-release-notes.mjs` 输出 JSON `{title, body}` 到 stdout**，而非在 workflow 里内联 jq。
   理由：标题/正文组装与「changelog 顶条目版本 = tag 版本」校验需要逻辑分支（可选小节省略、版本剥离 `v` 前缀），shell 内联不可测试；脚本纯 Node 零依赖，可在本地与 CI 用同一命令验证（`node scripts/generate-release-notes.mjs <tag>`）。校验与 validate-release.mjs 各自独立执行（并行 workflow 无法互相依赖），双保险成本可忽略。
3. **幂等实现：`gh release view` 探测，已存在则跳过（exit 0）**，而非 `gh release edit` 覆盖。
   理由：已发布的 Release 可能被人工编辑（补链接、置 latest），覆盖会破坏人工状态；「跳过」语义与 re-run 场景匹配。
4. **权限：job 级 `permissions: contents: write`**，workflow 级保持 `contents: read`。
   理由：创建 Release 需要 write，最小权限原则，只放开单个 job。
5. **job 条件 `if: startsWith(github.ref, 'refs/tags/v')`**，与 build-and-push 的 push 门槛叠加。
6. **正文固定追加镜像引用，不上传镜像 tar**。
   理由：镜像已在 GHCR/Docker Hub，Release 附件传 tar 是重复分发且单文件近 2 GiB 上限、用户无法直接 pull；一行 `docker pull ghcr.io/<owner>/ouonnkitv:<version>` 即可复现。镜像地址由 workflow 传入脚本（owner 取 `github.repository_owner` 小写，与 build-and-push 的 ghcr-owner 清洗逻辑一致），脚本不硬编码 owner，fork 下同样正确。

## Risks / Trade-offs

- [gh CLI 版本变动] → ubuntu-latest 预装 gh，GitHub 托管；`--verify-tag` 失败即 fail，不会建错对象。
- [changelog 条目缺 `highlights` 等字段] → 脚本对缺字段输出空节或省略节，不抛异常；`version`/`title`/`date` 缺失则 exit 1（数据坏不如失败）。
- [人工预建 Release 与流水线竞争] → `gh release view` 探测兜底，谁先存在谁生效。
