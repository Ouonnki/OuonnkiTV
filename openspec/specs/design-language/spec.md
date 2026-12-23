# UI 设计语言 Specification

## Purpose

统一全 app 界面的视觉与布局语言（浮动卡片体系），防止样式漂移。适用于所有界面改动；动工前先读本规范，新页面/新界面形态另需经 OpenDesign 出设计确认（见 CLAUDE.md 工作规范）。

## Requirements

### Requirement: 布局级卡片统一使用 Surface 组件

所有布局级卡片（导航栏、内容区主卡、横幅等）SHALL 使用 `Surface` 组件（`src/shared/components/common/Surface.tsx`）作为配方唯一真值源，配方为 `border-border bg-sidebar rounded-lg border shadow-sm`。

#### Scenario: 新增布局级卡片

- **WHEN** 新增导航栏、内容区、横幅等布局级卡片
- **THEN** 使用 `Surface` 组件，布局与内边距通过 `className` 附加
- **ELSE** 禁止手写 `rounded-lg + border + bg-sidebar` 类组合

#### Scenario: 全局调整卡片配方

- **WHEN** 圆角、卡片底色或阴影需要调整
- **THEN** 仅修改 `Surface.tsx` 一处，全局生效

#### Scenario: 设置页等内容面板

- **WHEN** 使用 shadcn `ui/card.tsx`（`rounded-xl bg-card`）
- **THEN** 仅作为内容面板，不作为布局容器

### Requirement: 禁止全出血直角元素

界面 SHALL NOT 出现贴视口边、直角、无出血距的全出血元素；页面出血距为 8px（`px-2 pt-2` / `p-2 md:pl-1` / `gap-2`），布局级卡片之间 8px；海报/缩略图网格等媒体卡片网格间距为 12px（`gap-3`）。

#### Scenario: 新增提示条或工具条

- **WHEN** 新增横幅、提示条等条状元素
- **THEN** 作为圆角卡片放入内容列，与内容卡同左右缘，遵守 8px 间距节奏

#### Scenario: 海报或缩略图网格间距

- **WHEN** 新增海报、剧照等媒体卡片网格
- **THEN** 网格间距用 12px（`gap-3`），与收藏、历史、搜索结果的既有网格一致；8px 节奏只约束布局级卡片与页面出血距

### Requirement: 导航栏下方左侧横带禁止全宽元素

导航栏正下方横带（viewport 顶 64px 以下、左侧 x 8..58px）是 sticky 浮动侧栏（`variant="floating"`）的悬浮区，SHALL NOT 放置全宽元素——侧栏 rail 会遮挡其左半段，且文案按整宽居中会偏离内容列中心。

#### Scenario: 在导航栏下方新增内容

- **WHEN** 需要在导航栏下方添加横幅或信息条
- **THEN** 放入内容列顶部，不跨侧栏带

### Requirement: 颜色一律使用主题 token

界面颜色 SHALL 使用主题 token（`main.css` 亮/暗双套 oklch 变量），禁止硬编码色值。层级：卡片底 `bg-sidebar`、页面背景 `bg-background`、主文字 `text-foreground`、次要文字 `text-muted-foreground`、链接/强调 `text-primary`、描边 `border-border`。文字强调用 token + `font-medium`，不用彩色字制造层级。

业务色 token 同样只从 `main.css` 选取，完整清单见下方场景。

#### Scenario: 新增或选用业务色 token

- **WHEN** 需要历史分组徽标、来源徽标、观看状态、播放强调、评分/进度、浅底弱化文字、柔化底色/描边、渐变淡出或危险柔底
- **THEN** 从既有 token 选取：`--badge-today/yesterday/earlier-{bg,fg}`、`--badge-source-{bg,fg}`、`--status-not-watched/watching/pending/completed`、`--accent-play(-foreground/-glow)`、`--rating`、`--progress-bar`、`--muted-foreground-strong`、`--background-soft`、`--border-soft`、`--background-fade-strong/soft`、`--destructive-soft`
- **ELSE** 新增 token 时同时提供 `.dark` 值与 `@supports not (color: oklch(1 0 0))` 回退；半透明柔底用 `color-mix` 预混变量（Tailwind v4 下 token 的 `/NN` 透明度修饰符失效）

#### Scenario: 新增文本元素

- **WHEN** 新增文字或需要强调层级
- **THEN** 从上述 token 选取，不写十六进制/oklch 字面量

#### Scenario: 媒体遮罩上的文字与控件

- **WHEN** 元素叠加在海报、视频或播放器画面上（背景由媒体内容决定）
- **THEN** 允许使用固定的黑/白高对比色（如 `bg-black/68`、`text-white`、`border-white/70`）及深色媒体覆层状态色（如 `DetailHeroSection` 的无图深灰渐变、半透明深绿/红评级胶囊），不强制套主题 token——主题 token 无法保证在任意画面上达到对比度

### Requirement: 圆角与动效层级

布局级卡片与功能内小卡 SHALL 用 `rounded-lg`（8px），内部小元素递减（`rounded-md`，胶囊 `rounded-full`）。动效：chrome 滚动隐藏 `duration-220 ease-out` 且带 `motion-reduce:transition-none` 降级；选中态 framer-motion 弹簧（spring stiffness 300~400 damping 30）；交互反馈提供 `focus-visible:ring-2`。

#### Scenario: 新增交互动效

- **WHEN** 新增过渡或选中动效
- **THEN** 遵循上述参数，并保留 motion-reduce 降级

### Requirement: 界面改动三态截图自查

界面/布局改动完成后 SHALL 用浏览器截图自查三态：桌面（≥1280）、暗色、移动（430px），检查对齐与出血距，不得只跑测试。

#### Scenario: 布局或样式改动收尾

- **WHEN** 界面/布局改动完成
- **THEN** 截图核对三态后收尾，并保留截图证据
