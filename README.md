# GuGu AI 3.3.2 产品官网

GuGu ai 是 Windows 上的本地量化研究工作台。官网用桌面端实拍展示一次研究怎样从提问走到策略、因子或模拟委托。[访问官网](https://jensen-yao.github.io/gugu-site/)

![GuGu AI 的 Windows 量化研究工作台](site/assets/social.png)

| 入口 | 可以看到什么 |
| --- | --- |
| [量化操作台](https://jensen-yao.github.io/gugu-site/#preview-market) | 同屏四图、时价分布和五档盘口 |
| [研究对话](https://jensen-yao.github.io/gugu-site/#preview-strategy) | 从策略请求、工具回执到回测报告 |
| [图旁因子研究](https://jensen-yao.github.io/gugu-site/#preview-factor) | 在图表回放时核对样本范围与因子检验结果 |
| [A2A 办公室](https://jensen-yao.github.io/gugu-site/#preview-agent) | 像素鸽智能体的分工、交接和任务记录 |
| [学堂 · 趣味炒股](https://jensen-yao.github.io/gugu-site/#preview-learn) | 读盘口、练习委托与核对教学账户 |

界面截图可点开放大。网页外观可跟随系统，也可手动切换浅色或深色。图中数值来自截图当时的行情或测试样本。实际数据查询、模型调用与模拟交易在桌面客户端运行。

## 安装与文档

官网公开访问。Windows x64 安装包、Android APK 和完整文档存放在应用仓库，需要登录有该项目访问权限的 GitHub 账号。发布页同时提供 SHA-256 校验文件。[3.3.2 发布页](https://github.com/Jensen-Yao/gugu/releases/tag/v3.3.2) · [应用文档](https://github.com/Jensen-Yao/gugu/tree/main/docs/guides)

## 本地预览

在仓库根目录运行以下命令，然后打开 <http://127.0.0.1:8080/>。

```sh
python -m http.server 8080 --bind 127.0.0.1 --directory site
```

## 发布到 GitHub Pages

`site/` 包含静态页面、桌面截图及本地字体。默认分支的 GitHub Actions 工作流检查发布内容与脚本语法后，将该目录部署到 Pages。旧的 `demo.html` 地址会打开新版研究流程。发布前可在本地运行同样的检查。

```sh
node scripts/check-publication.mjs
node --check site/app.js
```
