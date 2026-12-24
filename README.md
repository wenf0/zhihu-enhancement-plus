# 知乎增强优化（Zhihu Enhancement Plus）

Chrome 扩展（Manifest V3），用来降低知乎信息流的噪音，并收一收阅读页。

商店：[知乎增强优化](https://chromewebstore.google.com/detail/hbdicbmlaoccmagflnadkemleobkfgko)

来源：基于 [XIU2/UserScript](https://github.com/XIU2/UserScript) 的「知乎增强」2.2.15。许可证 GPL-3.0。

## 功能

**噪音**

- 结巴分词，按整词打分。内置一份新词补充，切错的词可在设置页「过滤 → 高级 → 分词」里自己补
- 首次安装先选不想看的话题，之后可在设置页逐个开关
- 过滤三档：只打分、仅降权（默认）、隐藏
- 「喜欢 / 不感兴趣」按卡片标题回写词权重，不感兴趣会藏掉这一条，可当场撤销。开着降权或隐藏时，同类内容点几次就会变淡或隐藏
- 点分数或「已过滤 N 条」能看原因，也能逐条恢复
- 「标题实词」单独列在卡片上。点一个词只记这个词，再点一次撤销。不藏卡片，也不改分类
- 首页、热榜、问题页会在本地检查关键结构。连续两次对不上时，页底提示可能改版了，可复制诊断信息或去反馈。诊断信息不含网址、标题、正文和账号

**阅读**

- 默认收起回答，短内容自动展开
- 区分问题 / 文章，标题旁可直达问题页
- 时间提到标题附近
- 原图、站外链接直接打开

**页面**

- 低饱和配色
- 隐藏右侧栏
- 清空标签页标题和图标
- 去掉登录弹窗

**屏蔽**

- 按用户名单屏蔽
- 视频、盐选、热榜里的非问题条目

## 文档

- 论文精读（DOI / 开放 PDF）：[docs/content-noise-readings.md](docs/content-noise-readings.md)
- 隐私政策：[docs/privacy.md](docs/privacy.md)
- 商店上架素材：[store/README.md](store/README.md)
- 发版流水线：[GitHub CI](#github-ci)

## 工作流

```mermaid
flowchart TD
  A[打开知乎页面] --> B[Content Script<br/>document_start]
  B --> C[loadSettings<br/>storage → 内存缓存]
  C --> D[boot]
  D --> E[页面壳层<br/>侧栏 / 低饱和 / 标题 / 登录]
  D --> F[DOM 就绪 → start 按路由]
  F --> G[阅读增强<br/>收起 · 标签 · 直达 · 展开题干]
  F --> H[屏蔽<br/>用户 · 类型 · 盐选 · 热榜]
  F --> I[噪音管道<br/>分词 → 打分 → 过滤 / 徽章]
  I --> J[口味反馈<br/>喜欢 / 不感兴趣 → 回写整卡权重]
  I --> M[标题实词<br/>点一个词记不喜欢，再点撤销]
  B --> K[watchSettings]
  K --> L[syncUi + invalidateNoise]
  L -.-> G
  L -.-> I
```

打开页面后，内容脚本先读 `storage.local`，再 `boot()`。DOM 就绪后按首页、热榜、问题等路由挂功能。

三条线同时在跑：

- 阅读：收起、标签、直达
- 屏蔽：用户、类型
- 噪音：分词打分，再加上整卡口味和标题实词

选项页只写 storage。页面上的 `watchSettings` 收到变更后热更新，图里的虚线就是这条回灌。

主路径：`src/entrypoints/content.ts` → `src/lib/content/boot.ts`。

## 安装

### 从源码（开发）

1. `npm install && npm run build`
2. Chrome 打开 `chrome://extensions`
3. 打开「开发者模式」
4. 「加载已解压的扩展程序」，选仓库里的 `.output/chrome-mv3`

设置页：工具栏图标 →「打开完整设置」，或扩展详情里的「扩展程序选项」。

### 从 GitHub Release

打 `v*` tag 后，[Release](#release) 会把 zip 挂到 [Releases](../../releases)。下载 `zhihu-enhancement-plus-*-chrome.zip`，解压后用「加载已解压的扩展程序」选解压目录。

```bash
# 把 vX.Y.Z 换成 src/lib/version.ts 里的版本，且高于商店当前版本
# 源码当前是 2.3.12
git tag vX.Y.Z
git push origin vX.Y.Z
```

## 开发

栈：WXT、TypeScript、React 19、Tailwind CSS v4、shadcn/ui。

| 位置 | 内容 |
|------|------|
| `src/entrypoints/content.ts` | 内容脚本入口 |
| `src/lib/content/` | 页面逻辑 |
| `src/lib/noise/` | 打分、词库、结巴 |
| `src/entrypoints/options/` | 设置页（React + shadcn） |
| `src/entrypoints/popup/` | 工具栏弹层 |
| `chrome.storage.local` | 设置存储 |
| `public/jieba_rs_wasm_bg.wasm` | 结巴 WASM，打进扩展包 |

```bash
npm install
npm run dev      # 开发模式，自动装进浏览器
npm run build    # 产出 .output/chrome-mv3
npm run zip      # 产出 .output/*-chrome.zip
npm run typecheck
```

版本号只改 `src/lib/version.ts`，并同步 `package.json`。

## GitHub CI

`.github/` 里只有这两份文件，没有 issue / PR 模板。

| 路径 | 作用 |
|------|------|
| [`.github/workflows/release.yml`](.github/workflows/release.yml) | 唯一 workflow。打 `v*` tag 后打包、发 GitHub Release、上传 Chrome 网上应用店 |
| [`.github/dependabot.yml`](.github/dependabot.yml) | 每周扫一次根目录 npm 依赖，最多同时开 10 个升级 PR |

运行记录：[Actions](https://github.com/wenf0/zhihu-enhancement-plus/actions)。商店凭证和手动上传见 [docs/chrome-web-store-publish.md](docs/chrome-web-store-publish.md)。

### main 分支

`main` 有规则 [Protect main](https://github.com/wenf0/zhihu-enhancement-plus/rules/24154936)：

- 不能强推
- 不能删除这个分支
- 普通 `git push` 和 `v*` tag 照常

流水线只在 tag 上跑，所以没有要求先开 Pull Request，也不等 Actions 检查。

### Release

推送匹配 `v*` 的 tag 就会跑（例如当前源码 `v2.3.12`）。运行环境 Node 22。

```mermaid
flowchart LR
  T["push tag v*"] --> B[build]
  B --> R[github-release]
  B --> S[chrome-webstore]
```

| Job | 做什么 |
|-----|--------|
| `build` | `npm ci`，再 `npm run typecheck`，再 `npm run zip`，把 `.output/zhihu-enhancement-plus-*-chrome.zip` 存成 artifact |
| `github-release` | 等 `build` 完成后，把 zip 挂到该 tag 的 GitHub Release，并自动生成 notes |
| `chrome-webstore` | 仅当仓库变量 `CHROME_WEBSTORE_UPLOAD=true`：用下面的 Secrets 上传同一份 zip 并送审 |

`chrome-webstore` 用到的 Secrets：

- `CHROME_EXTENSION_ID`
- `CHROME_CLIENT_ID`
- `CHROME_CLIENT_SECRET`
- `CHROME_REFRESH_TOKEN`
- `CHROME_PUBLISHER_ID`

审核由 Google 处理。同一个版本号不能重复上传。

`package.json` 里显式写了 optional `@rolldown/binding-linux-x64-gnu`。lockfile 在 macOS 上生成时不会记下 Linux 原生绑定，少了这一项，`npm ci` 在 ubuntu runner 上会缺 rolldown。
