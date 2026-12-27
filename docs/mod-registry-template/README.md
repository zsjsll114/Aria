# aria-compound — Aria 零服务器模组仓库模板

参考 [chthollyphile/folium-compound](https://github.com/chthollyphile/folium-compound) 架构设计的 Aria 官方/社区模组注册表、Ed25519 签名中心与纯静态在线市场模板（**零第三方 npm 依赖，Node >= 20 内置模块驱动**）。

## 目录结构

```text
aria-compound/
├── .gitattributes                 # 强制 * -text，防止 CRLF 破坏哈希与 Ed25519 签名
├── .github/
│   ├── ISSUE_TEMPLATE/            # Issue 驱动投稿（mod-submission / mod-update / awesome-entry）
│   └── workflows/                 # 自动校验 / 双 job 签名 / 重签 / 外链登记 / Release 同步 / Pages 部署
├── keys/
│   ├── trusted-keys.json          # 按通道拆分的 Ed25519 公钥（release / beta）
│   └── revoked-mods.json          # 紧急吊销哈希列表
├── mods/
│   ├── official/                  # 官方模组（正式签名通道）
│   ├── community/                 # 经安全 + 视觉/功能审查的社区模组（正式签名通道）
│   └── beta/                      # 先行测试社区模组（仅过安全审查，beta 签名通道）
├── awesome.json                   # 外部索引（第三方音源/洛雪脚本/外部工具，不入库不签名）
├── AWESOME.md                     # 由 tools/build-index.mjs 自动生成
├── awesome-releases.json          # sync-releases.yml 自动同步的上游 GitHub Release 资产信息
├── index.json                     # 轻量模组索引（自动生成）
├── site/                          # 纯静态在线市场网页（浅/深色自适应，16:9 实拍卡片 + 详情弹窗）
├── tools/                         # 校验、签名、确定性打包 ZIP、索引与站点构建脚本
├── test/                          # node:test 回归测试
└── wrangler.jsonc                 # Cloudflare Workers Static Assets 部署配置
```

## 快速新建独立 GitHub 仓库并上线

1. 在 GitHub 新建一个公开仓库（例如 `https://github.com/zsjsll114/aria-compound`）。
2. 将本目录（`docs/mod-registry-template/`）全部内容复制到新仓库根目录并推送：

```bash
cd aria-compound
git init -b main
git add .
git commit -m "chore: bootstrap aria-compound registry"
git remote add origin https://github.com/zsjsll114/aria-compound.git
git push -u origin main
```

3. **本地一键验证与构建**：

```bash
npm run verify   # 运行单测 + 全量 manifest/CSS 安全校验 + 生成 index.json 与 AWESOME.md
npm run site     # 生成 dist/（含 downloads/*.zip、previews/*、catalog.json、index.html）
```

4. **选择托管方式（二选一或同时开启）**：
   - **Cloudflare Workers Static Assets（推荐，全球直连更稳）**：在 Cloudflare 绑定仓库或本地执行 `npm run deploy`（读取 `wrangler.jsonc`，发布 `./dist`）。
   - **GitHub Pages**：在仓库 Settings → Pages → Source 选择 **GitHub Actions**，自带 `.github/workflows/deploy-pages.yml` 会自动发布 `./dist`。

## 启用 Ed25519 双通道签名（可选，建议正式运营前开启）

```bash
# 分别生成正式通道与先行测试通道密钥对（私钥仅放入 GitHub Environment Secrets，严禁提交！）
npm run keygen -- --id aria-release-2026-1 --channel release
npm run keygen -- --id aria-beta-2026-1 --channel beta
```

将输出的 `publicEntry` 填入 `keys/trusted-keys.json`；在 GitHub 仓库 Settings → Environments 新建 `signing` 环境（限制仅 `main` 分支可用），填入两个 Secret：
- `ARIA_SIGNING_KEY_JSON`
- `ARIA_BETA_SIGNING_KEY_JSON`

此后维护者在投稿 Issue 下评论 `/sign <commit>`（正式）或 `/sign <commit> beta`（先行测试），`sign.yml` 会自动拉取代码、校验、签发 `aria.sig.json` 并推回 `main`。

## 如何在 Aria 客户端订阅该仓库

1. 打开 Aria → **发现 → 模组市场 → 导入与社区源**。
2. 填入你部署后的 `catalog.json` 地址：
   - Cloudflare Workers：`https://<your-domain>/catalog.json`
   - GitHub Pages：`https://<user>.github.io/aria-compound/catalog.json`
   - 国内镜像兜底（推荐在 Aria `mods_manager.py` 的 `mirrors` 字段填入）：`https://fastly.jsdelivr.net/gh/<user>/aria-compound@gh-pages/catalog.json`
3. 点击 **添加订阅源** 即可在「发现模组」浏览实拍预览、核验 SHA-256 并一键安装。

## 合规说明

- **第三方音源 / 洛雪自定义源脚本 / 独立插件** 禁止提交进 `mods/`，一律通过 `awesome-entry` Issue 登记至 `awesome.json`（仅展示外链与上游 Release 校验信息，仓库不托管也不签名第三方音源代码）。
