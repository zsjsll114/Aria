# Aria 零服务器社区模组市场建站模板（GitHub Pages + Actions，\$0 成本）

无需购买服务器或域名，只需创建一个公开 GitHub 仓库，将本模板文件推上去并开启 **GitHub Pages**，即可运行一个全自动审核、支持中国大陆多镜像回退的 Aria 社区模组市场。

## 仓库目录结构建议

```text
aria-mods-registry/
├── .github/workflows/build-registry.yml   # 复制自本目录
├── scripts/validate-mod-package.mjs       # 复制自仓库 scripts/validate-mod-package.mjs
├── submissions/                           # 社区作者通过 PR 提交的单条 JSON
│   ├── cyber-neon-shell.json
│   └── vinyl-lyrics.json
└── registry.json                          # Actions 自动聚合发布到 GitHub Pages
```

## 单条投稿文件格式（`submissions/<mod-id>.json`）

```json
{
  "id": "cyber-neon-shell",
  "name": "赛博霓虹窗口壳",
  "version": "1.0.0",
  "author": "AuthorName",
  "kind": "appearance",
  "tier": "L2",
  "description": "42px 极窄顶栏 + 霓虹描边玻璃卡片",
  "tags": ["窗口样式", "外观"],
  "previewGradient": "linear-gradient(135deg, #0b1020, #38bdf8)",
  "downloadUrl": "https://github.com/AuthorName/cyber-neon-shell/releases/download/v1.0.0/cyber-neon-shell.aria-mod.zip",
  "mirrors": [
    "https://ghfast.top/https://github.com/AuthorName/cyber-neon-shell/releases/download/v1.0.0/cyber-neon-shell.aria-mod.zip"
  ],
  "sha256": "<64位小写SHA256>",
  "homepage": "https://github.com/AuthorName/cyber-neon-shell"
}
```

## 用户如何在 Aria 订阅你的社区源

1. 在 Aria 左侧导轨进入 **发现 → 模组市场 → 导入与社区源**。
2. 填入你仓库的静态 `registry.json` 地址（二选一，推荐同时配置 jsDelivr 镜像提升大陆可达性）：
   - GitHub Pages：`https://<your-name>.github.io/aria-mods-registry/registry.json`
   - jsDelivr CDN：`https://fastly.jsdelivr.net/gh/<your-name>/aria-mods-registry@gh-pages/registry.json`
3. 点击 **添加订阅源** 即可在「发现模组」实时浏览、校验 SHA-256 并一键安装。
