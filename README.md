<p align="center">
  <img src="docs/earcard-banner.png" width="460" alt="EarCard" />
</p>

<p align="center">
  <strong>写耳机听感卡片的小工具</strong> · 纯本地离线 · 一键出 1080px 分享长图
</p>

给听过的耳机记一下价格、单元配置、五维听感雷达、评分和短评，排成一张干净的卡片，直接导成 1080px 宽的高清 PNG 图片发朋友圈、群聊或者贴吧论坛。

所有卡片、图片和档案都存在你自己的手机或浏览器本地（IndexedDB），**不用注册，不连服务器，纯离线就能用**。

---

## 它能帮你干嘛

- **点哪改哪，不用来回切页面**：画布上看到哪里想改，直接点标题、价格、封面图、听感雷达或短评，底部会弹出对应的修改面板，改完立刻在卡面上看到效果，支持随时自动保存草稿。
- **三种画幅 + 一键出图分享**：支持 `3:4`、`4:5` 固定比例和自适应长度的长图三种版式，文字太多或太少会自动帮你微调排版；点导出就能直接生成 1080px 宽的 PNG 长图并保存或调起系统分享。
- **整套配色随你换，桌面图标也会跟着变**：内置 6 套浅色/暗黑配色方案，也支持自己拉色相/深浅滑条或填 `#HEX` 色值自定义底色、强调色、卡片表面和文字色；卡片库、编辑区和导出长图同步变色，在 Android 手机上切换配色后连桌面应用图标也会跟着换色。
- **按评测人和品牌自动整理，不怕写多了找不到**：支持建多个评测人档案和头像（适合做双人对比或不同账号），写卡时填了耳机品牌会自动按中英文名归入品牌库，之后可以按卡片视图、品牌目录或者直接搜型号/品牌别名翻找，删掉的卡片也会先待在回收站里防止手滑误删。
- **纯本地离线，数据只留在你的设备上**：没有账号体系、没有云端同步、没有广告，也没有乱七八糟的联网权限；首次打开会有一段 20 秒的新手引导带你建好第一个评测人并摸一遍基本操作。

---

## 备份与换机

在卡片库的设置中导出 `.earcard.zip`，换机后可选择合并导入或覆盖恢复。备份包含图片、评测人、草稿和回收站内容，请妥善保管。覆盖恢复会替换本机数据，建议先另存当前备份。缺图时只能合并，受影响的卡片和草稿会跳过。

## 怎么直接用

- **Android 手机（推荐）**：直接去本仓库右侧的 **Releases** 页面下载最新的 `.apk` 安装包（支持 Android 7.0 及以上系统），装好打开就能直接写卡。
- **电脑浏览器**：如果你不想装 APK，按下面「本地运行」的步骤起个开发服务，在 Chrome / Edge 里打开就能当网页版用（一样有本地存储，也能直接导出 PNG 图片）。

---

## 本地运行与自己打包

### 1. 准备环境

- **网页版开发 / 运行**：[Node.js](https://nodejs.org/) 20+、`pnpm`
- **打包 Android APK**：额外需要 **JDK 21** 和 **Android SDK**（工程配置 `minSdk 24` / `targetSdk 36`）

### 2. 在浏览器里跑起来

```bash
pnpm install
pnpm dev
```

终端里会输出本地访问地址（默认 `http://localhost:5173`），用浏览器打开即可。日常想直接编译网页静态产物可以运行：

```bash
pnpm build
```

### 3. 自己打一个 Android 安装包

```bash
# 先构建网页部分并同步进 Android 工程
pnpm build
pnpm exec cap sync android

# 打测试版 Debug APK（无需配置正式密钥）
cd android
./gradlew :app:assembleDebug
```

Windows PowerShell 下把最后一行换成 `.\gradlew.bat :app:assembleDebug`。打出来的安装包位于 `android/app/build/outputs/apk/debug/app-debug.apk`。

如果你想打**正式签名版 Release APK**，先把仓库里的模板复制一份成你自己的配置文件：

```bash
cp android/keystore.properties.example android/keystore.properties
```

按注释把 `android/keystore.properties` 里的 `.jks` 密钥路径、密码和别名填好（`keystore.properties` 与 `*.jks` 均已在 `.gitignore` 中忽略，不会被提交），然后执行：

```bash
cd android
./gradlew :app:assembleRelease
```

---

## 技术栈与目录

核心用 **React 19 + TypeScript + Vite 8 + Capacitor 8** 实现，数据存放在浏览器的 **IndexedDB**，分享长图直接通过 **Canvas 2D** 在本地绘制。

```text
.
├── src/
│   ├── app/        # 卡片库、编辑器界面、配色面板、品牌库与本地存储
│   └── render/     # 1080px 分享长图布局计算与 Canvas 2D 绘制引擎
├── android/        # Capacitor Android 原生壳、图片导出插件与动态桌面图标
└── public/         # 应用图标 SVG
```

---

## 开源协议

本项目采用 [MIT-0（MIT No Attribution）](LICENSE) 协议——你可以自由使用、修改或重新打包分发，**无需保留原著作权声明和许可声明**。
