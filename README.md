# 《轮盘·命运筹码》（Roulette: Fate Chips）

多人在线实时互动网页博弈游戏（全支付暗拍 + 信息差 + 7 大角色技能），支持手机端竖屏与桌面端浏览器流畅游玩。

## 目录结构

```text
├── package.json                 # 根目录一键启动脚本 (concurrently)
├── server/                      # Node.js + Express + Socket.io 后端
│   ├── constants.ts             # 15轮卡池工厂、7大角色技能元数据
│   ├── types.ts                 # 全局类型定义
│   ├── gameEngine.ts            # 纯函数状态机与原子化结算引擎
│   ├── gameEngine.test.ts       # 核心规则与结算单元测试
│   ├── botAI.ts                 # AI 机器人自动决策逻辑
│   ├── roomManager.ts           # 房间管理、计时器、严格权限隔离视图构造
│   └── index.ts                 # Express + Socket.io 服务入口
└── client/                      # React + Vite + TypeScript + Tailwind CSS 前端
    └── src/
        ├── App.tsx              # 主应用与响应式布局（桌面右侧栏 + 手机底部抽屉）
        ├── socket.ts            # Socket.io 客户端封装
        ├── types.ts             # 客户端视图类型
        └── components/
            ├── LobbyScreen.tsx  # 大厅（创建/加入房间、玩家/房主/观战模式）
            ├── TopBar.tsx       # 顶部状态栏（轮次、倒计时、可展开剩余卡池）
            ├── PlayerTable.tsx  # 7人牌桌座位卡与本轮馈赠横幅
            ├── ActionConsole.tsx# 大厅配置、前置技能台、暗拍出价台
            ├── HostConsole.tsx  # 房主控制台（节奏控制、上帝视角表、兜底微调）
            ├── ChatPanel.tsx    # 公屏大厅 / 1v1私聊密谈(带传话提示) / 系统战报
            └── Modals.tsx       # 特殊卡决策弹窗、终局结算弹窗、角色图鉴
```

## 一键启动说明

1. **安装依赖**（首次运行执行，或分别在根目录、`server/`、`client/` 下执行 `npm install`）：
   ```bash
   npm run install:all
   ```
   *(注：Windows PowerShell 若提示 `npm.ps1` 受策略限制，请改用 `npm.cmd run install:all` 或在 CMD / Git Bash 中执行)*

2. **一键启动前后端开发服务**：
   ```bash
   npm run dev
   ```
   - 前端地址：`http://localhost:5173`（支持局域网手机扫码/IP 访问测试）
   - 后端地址：`http://localhost:3001`（Vite 已配置 `/socket.io` 自动代理）

3. **单人完整测试 15 轮流程**：
   - 打开 `http://localhost:5173`，输入昵称，选择 **「主持人」** 并输入密码（默认 `888888`，可通过环境变量 `HOST_PASSWORD` 自定义），点击 **「进入游戏大厅」**。
   - 在大厅点击 **「一键填充 AI 机器人至 7 人」**，再点击 **「开始游戏」** 即可体验完整 15 轮博弈与自动结算（也可在开局前勾选“房主下场玩”亲自参战）。
   - 其他玩家或观战者打开同一地址输入昵称即可直接进入同一个主大厅，无需输入房间号。

4. **运行后端结算引擎单元测试**：
   ```bash
   npm test
   ```
